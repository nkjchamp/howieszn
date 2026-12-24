import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { preparePreview } from './preview.ts';
import { DEFAULT_LEAGUE_ID, VIEWER_ID } from './store.ts';
import type { LeagueStorage } from './storage.ts';
import { RequestError } from './validation.ts';

export interface Viewer { id: string; sessionHash?: string }

const DAY = 86_400_000;
const SESSION_SECONDS = 7 * DAY / 1000;
const validToken = /^[A-Za-z0-9_-]{43}$/;
const validGroupToken = /^g\.[A-Za-z0-9_-]{43}$/;
const secret = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

function field(body: unknown, name: string): string {
  if (body && typeof body === 'object' && Object.keys(body).length === 1 && Object.hasOwn(body, name)) {
    const value = (body as Record<string, unknown>)[name];
    if (typeof value === 'string' && value.length <= 64) return value;
  }
  throw new RequestError(400, 'INVALID_REQUEST', 'Expected a single ' + name + ' value.');
}

function privateAccess(body: unknown) {
  if (body && typeof body === 'object' && 'expectedClaimed' in body && typeof body.expectedClaimed === 'boolean') {
    const { expectedClaimed, ...rest } = body;
    return { managerId: field(rest, 'managerId'), expectedClaimed };
  }
  return { managerId: field(body, 'managerId'), expectedClaimed: undefined };
}

function displayName(value: unknown) {
  if (typeof value === 'string' && !/[\p{Cc}\p{Cs}\p{Bidi_Control}\u200b\u2060\ufeff]/u.test(value)) {
    const name = value.normalize().trim().replace(/\s+/gu, ' ');
    if (name.length <= 32 && /[\p{L}\p{N}\p{S}]/u.test(name.replace(/\p{Default_Ignorable_Code_Point}/gu, ''))) return name;
  }
  throw new RequestError(400, 'INVALID_NAME', 'Enter a display name of 1 to 32 characters.');
}

function invalidGroup() {
  return new RequestError(410, 'INVALID_INVITE', 'This group link has expired or been replaced.');
}

export function browserToken(request: IncomingMessage, secure: boolean) {
  const cookieName = secure ? '__Host-howieszn' : 'howieszn_local';
  return request.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
}

export function sessionCookie(secure: boolean, token: string, seconds: number) {
  const name = secure ? '__Host-howieszn' : 'howieszn_local';
  return name + '=' + token + '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '') + '; Max-Age=' + (token ? seconds : 0);
}

// Routing hint only. The selected store must still verify the opaque credential.
export function managerLeague(request: IncomingMessage, secure: boolean) {
  const token = browserToken(request, secure);
  if (!token || token.startsWith('c.')) return null;
  return token.match(/^([a-f0-9-]{36})[.]/)?.[1] ?? DEFAULT_LEAGUE_ID;
}

export function browserAccess(store: LeagueStorage, preview: ReturnType<typeof preparePreview> | null, secure: boolean, now: () => number, leagueId = DEFAULT_LEAGUE_ID) {
  const cookie = (token: string, seconds = SESSION_SECONDS) => sessionCookie(secure, token, seconds);
  const session = (request: IncomingMessage) => browserToken(request, secure);
  const prefix = leagueId === DEFAULT_LEAGUE_ID ? '' : leagueId + '.';
  function groupToken(nonce: string) {
    // Only unauthenticated local development has no preview signing key.
    const signature = preview ? preview.groupSignature(leagueId, nonce)
      : createHash('sha256').update('local-group:' + leagueId + ':' + nonce).digest('base64url');
    return 'g.' + signature;
  }
  async function verifyGroup(token: string) {
    if (!prefix || !validGroupToken.test(token)) throw invalidGroup();
    const nonce = await store.groupInviteHash?.();
    if (!nonce || !timingSafeEqual(Buffer.from(token), Buffer.from(groupToken(nonce)))) throw invalidGroup();
    // The store rechecks this same nonce under the league lock at signup.
    return nonce;
  }
  async function activeSession(token: string): Promise<Viewer | null> {
    if (preview && token.startsWith('c.') && validToken.test(token.slice(2))) {
      const sessionHash = preview.commissionerHash(token);
      const expires = await store.commissionerSessionExpiry?.(sessionHash);
      return expires && expires > now() ? { id: VIEWER_ID, sessionHash } : null;
    }
    if (!token.startsWith(prefix)) return null;
    token = token.slice(prefix.length);
    if (!validToken.test(token)) return null;
    const sessionHash = hash(token);
    const id = await store.resolveSession?.(sessionHash);
    return id ? { id, sessionHash } : null;
  }
  return {
    async viewer(request: IncomingMessage): Promise<Viewer> {
      const token = session(request);
      if (token !== undefined) {
        const active = await activeSession(token);
        if (active) return active;
        throw new RequestError(401, 'INVALID_SESSION', 'This session has ended. Sign in again or use a fresh invitation.');
      }
      if (!preview || preview.authenticated(request)) return { id: VIEWER_ID };
      throw new RequestError(401, 'PREVIEW_AUTH_REQUIRED', 'Preview access requires valid credentials.');
    },
    async signIn(request: IncomingMessage, username: string, password: string) {
      if (!preview || !preview.acceptsCredentials(username, password)) {
        throw new RequestError(401, 'SIGN_IN_FAILED', 'Check your preview username and password and try again.');
      }
      if (!store.createCommissionerSession) throw new RequestError(503, 'UNAVAILABLE', 'Sign-in is temporarily unavailable.');
      const existing = session(request);
      if (existing && await activeSession(existing)) {
        throw new RequestError(409, 'ACTIVE_SESSION', 'This browser is already signed in. Use a separate browser or private tab.');
      }
      const token = 'c.' + secret();
      await store.createCommissionerSession(preview.commissionerHash(token), now() + 7 * DAY);
      return cookie(token);
    },
    async expiresAt(viewer: Viewer) {
      if (!viewer.sessionHash) return null;
      if (viewer.id === VIEWER_ID) return store.commissionerSessionExpiry?.(viewer.sessionHash);
      const sessions = await store.accessList?.();
      if (await store.resolveSession?.(viewer.sessionHash) !== viewer.id) return null;
      return sessions?.find(entry => entry.managerId === viewer.id)?.sessionExpiresAt;
    },
    async checkJoinSession(request: IncomingMessage) {
      const existing = session(request);
      if (existing && await activeSession(existing)) {
        throw new RequestError(409, 'ACTIVE_MANAGER', 'This browser is already signed in. Open the original link in a separate private window.');
      }
    },
    async previewGroup(body: unknown) {
      if (!store.groupMembership) throw invalidGroup();
      const nonce = await verifyGroup(field(body, 'token'));
      const { name, managerCount, openCount, draftAt } = (await store.groupMembership(nonce)).group;
      return { name, managerCount, openCount, draftAt };
    },
    async join(body: unknown): Promise<{ managerId: string; cookie: string; revision?: number; firstJoin: boolean }> {
      const credential = secret();
      const days = prefix ? 90 : 7;
      const expiresAt = now() + days * DAY;
      if (body && typeof body === 'object' && 'token' in body && typeof body.token === 'string' && body.token.startsWith('g.')) {
        if (!store.redeemGroupInvite) throw invalidGroup();
        const { token, ...rest } = body;
        const nonce = await verifyGroup(token);
        if (!('name' in rest) || Object.keys(rest).length !== 1) {
          throw new RequestError(400, 'INVALID_NAME', 'Enter only your display name to join.');
        }
        const joined = await store.redeemGroupInvite(nonce, displayName(rest.name), hash(credential), expiresAt);
        return { ...joined, firstJoin: true, cookie: cookie(prefix + credential, days * DAY / 1000) };
      }
      const token = field(body, 'token');
      if (!validToken.test(token) || !store.redeemInviteWithStatus) throw new RequestError(400, 'INVALID_INVITE', 'Invalid invitation.');
      const joined = await store.redeemInviteWithStatus(hash(token), hash(credential), expiresAt);
      return { ...joined, cookie: cookie(prefix + credential, days * DAY / 1000) };
    },
    async returnManager(managerId: string, proof: import('./manager-account.ts').AccountLogin) {
      if (!prefix || !store.resumeAccount) throw new RequestError(403, 'MANAGER_ONLY', 'Open your NFL league.');
      const credential = secret();
      await store.resumeAccount(managerId, proof, hash(credential), now() + 90 * DAY);
      return cookie(prefix + credential, 90 * DAY / 1000);
    },
    async signOut(viewer: Viewer) {
      if (!viewer.sessionHash) throw new RequestError(403, 'FORBIDDEN', 'Sign-out requires a browser session.');
      if (viewer.id === VIEWER_ID) {
        if (!store.endCommissionerSession) throw new RequestError(503, 'UNAVAILABLE', 'Sign-out is temporarily unavailable.');
        await store.endCommissionerSession(viewer.sessionHash);
      } else if (!await store.endSession?.(viewer.sessionHash)) {
        throw new RequestError(401, 'INVALID_SESSION', 'Manager access ended.');
      }
      return cookie('');
    },
    async invite(body: unknown) {
      if (!store.issueInvite) throw new RequestError(503, 'UNAVAILABLE', 'Manager access is unavailable.');
      const { managerId, expectedClaimed } = privateAccess(body);
      const token = secret();
      const expiresAt = now() + DAY;
      await store.issueInvite(managerId, hash(token), expiresAt, expectedClaimed);
      return { token, expiresAt };
    },
    async revoke(body: unknown) {
      if (!store.revokeAccess) throw new RequestError(503, 'UNAVAILABLE', 'Manager access is unavailable.');
      const { managerId, expectedClaimed } = privateAccess(body);
      await store.revokeAccess(managerId, expectedClaimed);
      return managerId;
    },
    async manageGroup(action: 'create' | 'show' | 'revoke', body: unknown) {
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) {
        throw new RequestError(400, 'INVALID_REQUEST', 'Group links apply to the entire league.');
      }
      if (!prefix || !store.issueGroupInvite || !store.revokeGroupInvite || !store.groupMembership) {
        throw new RequestError(409, 'GROUP_CLOSED', 'Create an NFL league to invite a group.');
      }
      if (action === 'revoke') {
        await store.revokeGroupInvite();
        return { ok: true };
      }
      if (action === 'show') {
        const nonce = await store.groupInviteHash?.();
        if (!nonce) throw invalidGroup();
        const { expiresAt } = (await store.groupMembership(nonce)).group;
        return { token: groupToken(nonce), expiresAt };
      }
      const nonce = hash(secret());
      const expiresAt = now() + 7 * DAY;
      await store.issueGroupInvite(nonce, expiresAt);
      return { token: groupToken(nonce), expiresAt };
    }
  };
}
