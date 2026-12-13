import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { preparePreview } from './preview.ts';
import { VIEWER_ID } from './store.ts';
import type { LeagueStorage } from './storage.ts';
import { RequestError } from './validation.ts';

export interface Viewer { id: string; sessionHash?: string }

const DAY = 86_400_000;
const SESSION_SECONDS = 7 * DAY / 1000;
const validToken = /^[A-Za-z0-9_-]{43}$/;
const secret = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

function field(body: unknown, name: string): string {
  if (body && typeof body === 'object' && Object.keys(body).length === 1 && Object.hasOwn(body, name)) {
    const value = (body as Record<string, unknown>)[name];
    if (typeof value === 'string' && value.length <= 64) return value;
  }
  throw new RequestError(400, 'INVALID_REQUEST', 'Expected a single ' + name + ' value.');
}

export function browserAccess(store: LeagueStorage, preview: ReturnType<typeof preparePreview> | null, secure: boolean, now: () => number) {
  const cookieName = secure ? '__Host-howieszn' : 'howieszn_local';
  const attributes = '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
  const cookie = (token: string) => cookieName + '=' + token + attributes + '; Max-Age=' + (token ? SESSION_SECONDS : 0);
  function session(request: IncomingMessage) {
    return request.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  }
  async function activeSession(token: string): Promise<Viewer | null> {
    if (preview && token.startsWith('c.') && validToken.test(token.slice(2))) {
      const sessionHash = preview.commissionerHash(token);
      const expires = await store.commissionerSessionExpiry?.(sessionHash);
      return expires && expires > now() ? { id: VIEWER_ID, sessionHash } : null;
    }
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
    async join(request: IncomingMessage, body: unknown) {
      const existing = session(request);
      if (existing && await activeSession(existing)) {
        throw new RequestError(409, 'ACTIVE_MANAGER', 'This browser is already signed in. Open the original link in a separate private window.');
      }
      const token = field(body, 'token');
      if (!validToken.test(token) || !store.redeemInvite) throw new RequestError(400, 'INVALID_INVITE', 'Invalid invitation.');
      const credential = secret();
      const managerId = await store.redeemInvite(hash(token), hash(credential), now() + 7 * DAY);
      return { managerId, cookie: cookie(credential) };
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
      const token = secret();
      const expiresAt = now() + DAY;
      await store.issueInvite(field(body, 'managerId'), hash(token), expiresAt);
      return { token, expiresAt };
    },
    async revoke(body: unknown) {
      if (!store.revokeAccess) throw new RequestError(503, 'UNAVAILABLE', 'Manager access is unavailable.');
      const id = field(body, 'managerId');
      await store.revokeAccess(id);
      return id;
    }
  };
}
