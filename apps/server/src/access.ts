import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { LeagueStorage } from './storage.ts';
import { RequestError } from './validation.ts';

export interface Viewer { id: string; sessionHash?: string }

const DAY = 86_400_000;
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

export function managerAccess(store: LeagueStorage, secure: boolean, now: () => number) {
  const cookieName = secure ? '__Host-howieszn' : 'howieszn_local';
  const attributes = '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
  function session(request: IncomingMessage) {
    return request.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  }
  return {
    async viewer(request: IncomingMessage, commissioner: boolean): Promise<Viewer> {
      const token = session(request);
      if (token !== undefined) {
        const sessionHash = hash(token);
        const id = validToken.test(token) && await store.resolveSession?.(sessionHash);
        if (id) return { id, sessionHash };
        throw new RequestError(401, 'INVALID_SESSION', 'Manager access has ended. Ask the commissioner for a new link.');
      }
      if (commissioner) return { id: 'alex' };
      throw new RequestError(401, 'PREVIEW_AUTH_REQUIRED', 'Preview access requires valid credentials.');
    },
    async join(request: IncomingMessage, body: unknown) {
      const existing = session(request);
      if (existing && await store.resolveSession?.(hash(existing))) {
        throw new RequestError(409, 'ACTIVE_MANAGER', 'This browser is already signed in. Open the original link in a separate private window.');
      }
      const token = field(body, 'token');
      if (!validToken.test(token) || !store.redeemInvite) throw new RequestError(400, 'INVALID_INVITE', 'Invalid invitation.');
      const credential = secret();
      const managerId = await store.redeemInvite(hash(token), hash(credential), now() + 7 * DAY);
      const cookie = cookieName + '=' + credential + attributes + '; Max-Age=604800';
      return { managerId, cookie };
    },
    async signOut(viewer: Viewer) {
      if (!viewer.sessionHash) throw new RequestError(403, 'FORBIDDEN', 'Only invited managers use this sign-out.');
      if (!await store.endSession?.(viewer.sessionHash)) throw new RequestError(401, 'INVALID_SESSION', 'Manager access ended.');
      return cookieName + '=' + attributes + '; Max-Age=0';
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
