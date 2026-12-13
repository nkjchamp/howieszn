import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage, ServerResponse, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import { DomainError } from '@howieszn/domain';
import type { LeagueState } from '@howieszn/domain';
import { browserAccess, type Viewer } from './access.ts';
import { serveJoin } from './join.ts';
import { PRACTICE_SIGN_IN, serveSignIn } from './sign-in.ts';
import { createDraftClock } from './draft-clock.ts';
import { LeagueStore, VIEWER_ID } from './store.ts';
import { RequestError, validateCommandRequest } from './validation.ts';
import { preparePreview, previewPath, PREVIEW_CHALLENGE, wantsHtml } from './preview.ts';
import type { PreviewOptions } from './preview.ts';
import type { LeagueStorage } from './storage.ts';
export type { PreviewOptions } from './preview.ts';
export type { LeagueStorage } from './storage.ts';
export { preparePreview } from './preview.ts';

const MAX_BODY = 256 * 1024;
function loopbackOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try { const url = new URL(origin); return ['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname); }
  catch { return false; }
}
function cursor(value: string | null): number {
  if (value === null) return 0;
  if (value === '-1') return -1;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new RequestError(400, 'INVALID_CURSOR', 'since must be a nonnegative revision.');
  return Number(value);
}
function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(status === 413 || status === 401 ? { Connection: 'close' } : {}) });
  response.end(JSON.stringify(body));
}
async function readBody(request: IncomingMessage, maxBytes: number): Promise<string> {
  const tooLarge = () => new RequestError(413, 'BODY_TOO_LARGE', 'The submitted request is too large.');
  if (Number(request.headers['content-length'] ?? 0) > maxBytes) { request.resume(); throw tooLarge(); }
  return new Promise((resolve, reject) => {
    let length = 0, finished = false;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      if (finished) return;
      length += chunk.length;
      if (length > maxBytes) { finished = true; chunks.length = 0; reject(tooLarge()); return; }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (finished) return;
      finished = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    request.on('error', error => { if (!finished) { finished = true; reject(error); } });
    request.on('aborted', () => { if (!finished) { finished = true; reject(new RequestError(400, 'REQUEST_ABORTED', 'The command was interrupted.')); } });
  });
}
async function readJson(request: IncomingMessage): Promise<unknown> {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new RequestError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/json for commands.');
  const body = await readBody(request, MAX_BODY);
  try { return JSON.parse(body); }
  catch { throw new RequestError(400, 'INVALID_JSON', 'The command body must be valid JSON.'); }
}

async function readSignIn(request: IncomingMessage) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    throw new RequestError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use the sign-in form to continue.');
  }
  const form = new URLSearchParams(await readBody(request, 4096));
  const username = form.get('username'), password = form.get('password');
  if (form.size !== 2 || !username || !password) throw new RequestError(400, 'INVALID_REQUEST', 'Enter your username and password.');
  return { username, password };
}

function browserPage(request: IncomingMessage) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const path = request.url?.split('?')[0];
  if (path === '/sign-in' || path === '/practice') return true;
  return (path === '/' || path === '/index.html') &&
    (wantsHtml(request.headers.accept) || request.headers['sec-fetch-mode'] === 'navigate' || request.headers['sec-fetch-dest'] === 'document');
}

function sessionInfo(viewer: Viewer) {
  return viewer.id === VIEWER_ID && viewer.sessionHash ? { commissionerSession: true } : {};
}

export interface ServerOptions { dbPath?: string; store?: LeagueStorage; port?: number; host?: string; now?: () => number; seed?: LeagueState; preview?: PreviewOptions }
export interface ServerApplication<Storage extends LeagueStorage = LeagueStorage> {
  server: Server;
  store: Storage;
  address(): AddressInfo | null;
  listen(): Promise<AddressInfo>;
  close(): Promise<void>;
}

function rejectUpgrade(socket: Duplex, status: 400 | 401 | 403): void {
  const label = status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Bad Request';
  socket.end(`HTTP/1.1 ${status} ${label}\r\n${status === 401 ? `WWW-Authenticate: ${PREVIEW_CHALLENGE}\r\n` : ''}Connection: close\r\nContent-Length: 0\r\n\r\n`);
}

export function createServer(options: ServerOptions & { dbPath: string; store?: undefined }): ServerApplication<LeagueStore>;
export function createServer<Storage extends LeagueStorage>(options: ServerOptions & { store: Storage }): ServerApplication<Storage>;
export function createServer(options: ServerOptions): ServerApplication {
  const preview = options.preview === undefined ? null : preparePreview(options.preview);
  if (!options.store && !options.dbPath) throw new Error('A database path or initialized league store is required.');
  const store: LeagueStorage = options.store ?? new LeagueStore(options.dbPath!, { now: options.now, seed: options.seed });
  const now = options.now ?? Date.now;
  const access = browserAccess(store, preview, Boolean(options.preview?.allowedOrigins.some(origin => origin.startsWith('https://'))), now);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  let closing = false;
  let closePromise: Promise<void> | undefined;
  const socketViews = new WeakMap<WebSocket, { viewer: Viewer; ready: boolean; latestRevision: number }>();
  const pendingSnapshots = new Set<Promise<void>>();
  function endSessions(managerId: string, sessionHash?: string) {
    for (const client of sockets.clients) {
      const viewer = socketViews.get(client)?.viewer;
      if (viewer?.id === managerId && (!sessionHash || sessionHash === viewer.sessionHash)) client.close(4001, 'Session ended');
    }
  }
  function notifyChanged(client: WebSocket, revision: number): void {
    if (client.readyState !== WebSocket.OPEN) return;
    const view = socketViews.get(client);
    if (!view?.ready) {
      if (view) view.latestRevision = Math.max(view.latestRevision, revision);
      return;
    }
    client.send(JSON.stringify({ type: 'changed', revision }), error => { if (error) client.terminate(); });
  }
  function broadcast(revision: number) {
    for (const socket of sockets.clients) notifyChanged(socket, revision);
  }
  const clock = createDraftClock(store, now, broadcast);
  async function initializeSocket(client: WebSocket, since: number, viewer: Viewer): Promise<void> {
    try {
      // A change committed while these reads are pending is retained separately
      // and sent after the initial snapshot, so a slow read cannot hide it.
      const events = await store.events(since);
      const envelope = await store.envelope(undefined, viewer.id);
      if (viewer.sessionHash) {
        const expires = await access.expiresAt(viewer);
        if (!expires || expires <= now()) {
          client.close(4001, 'Session ended');
          return;
        }
        if (client.readyState !== WebSocket.OPEN) return;
        const expiry = setTimeout(() => client.close(4001, 'Session ended'), expires - now());
        client.once('close', () => clearTimeout(expiry));
      }
      if (closing || client.readyState !== WebSocket.OPEN) return;
      if (since < envelope.state.revision) client.send(JSON.stringify({ type: 'events', ...events }));
      client.send(JSON.stringify({ type: 'snapshot', ...envelope, ...sessionInfo(viewer) }));
      const view = socketViews.get(client)!;
      view.ready = true;
      if (view.latestRevision > envelope.state.revision) notifyChanged(client, view.latestRevision);
    } catch {
      // Database errors are deliberately not serialized into transport frames.
      if (client.readyState === WebSocket.OPEN) client.close(1011, 'The league snapshot is temporarily unavailable.');
    }
  }
  const server = createHttpServer(async (request, response) => {
    let viewer: Viewer | undefined;
    const target = request.url ?? '/';
    // Only these two form actions can create sessions. Never redirect to a supplied URL.
    const signingIn = preview && request.method === 'POST' && (target === '/sign-in' || target === PRACTICE_SIGN_IN);
    const practice = target.split('?')[0] === '/practice' || target === PRACTICE_SIGN_IN;
    try {
      if (preview && target.split('?')[0] === '/healthz' && (request.method === 'GET' || request.method === 'HEAD')) {
        const release = process.env.HOWIESZN_RELEASE;
        const commit = process.env.RENDER_GIT_COMMIT;
        json(response, 200, {
          ok: true,
          release: release && /^\d{4}-\d{2}-\d{2}\.\d+$/.test(release) ? release : undefined,
          commit: commit && /^[0-9a-f]{40}$/.test(commit) ? commit.slice(0, 12) : undefined,
        });
        return;
      }
      if (target === '/api/join' && request.method === 'GET') {
        serveJoin(response);
        return;
      }
      const joining = target === '/api/join' && request.method === 'POST';
      if (preview) response.setHeader('Vary', 'Authorization, Cookie, Origin, Accept');
      if (!joining && !signingIn) viewer = await access.viewer(request);
      const url = new URL(target, 'http://localhost');
      const pathname = preview ? previewPath(target) : url.pathname;
      const origin = request.headers.origin;
      if (signingIn) {
        if (!origin || !preview.allowsOrigin(origin)) throw new RequestError(403, 'ORIGIN_NOT_ALLOWED', 'Open the preview in your browser and sign in again.');
        const { username, password } = await readSignIn(request);
        const cookie = await access.signIn(request, username, password);
        response.writeHead(303, { 'Set-Cookie': cookie, 'Cache-Control': 'no-store', Location: practice ? '/practice' : '/' });
        response.end();
        return;
      }
      if (!(preview ? preview.allowsOrigin(origin) : loopbackOrigin(origin))) throw new RequestError(403, 'ORIGIN_NOT_ALLOWED', preview ? 'This origin is not allowed for the protected preview.' : 'The local preview API accepts only loopback browser origins.');
      if (origin) { response.setHeader('Access-Control-Allow-Origin', origin); response.setHeader('Vary', preview ? 'Authorization, Cookie, Origin' : 'Cookie, Origin'); }
      if (joining) {
        if (!origin) throw new RequestError(403, 'ORIGIN_REQUIRED', 'Open the invitation in your browser.');
        if (preview?.authenticated(request)) throw new RequestError(409, 'COMMISSIONER_BROWSER', 'Open this link in a separate browser or private window.');
        const { managerId, cookie } = await access.join(request, await readJson(request));
        endSessions(managerId);
        response.setHeader('Set-Cookie', cookie);
        json(response, 200, { ok: true });
        return;
      }
      if (!viewer) throw new RequestError(401, 'INVALID_SESSION', 'Sign in to access this league.');
      if (preview && pathname === '/sign-in' && browserPage(request)) {
        response.writeHead(303, { 'Cache-Control': 'no-store', Location: practice ? '/practice' : '/' });
        response.end();
        return;
      }
      if (request.method === 'POST' && pathname === '/api/sign-out') {
        if (!origin) throw new RequestError(403, 'ORIGIN_REQUIRED', 'Sign out from the league page.');
        response.setHeader('Set-Cookie', await access.signOut(viewer));
        endSessions(viewer.id, viewer.sessionHash);
        json(response, 200, { ok: true });
        return;
      }
      if (pathname === '/api/managers' || pathname.startsWith('/api/managers/')) {
        if (viewer.id !== VIEWER_ID) throw new RequestError(403, 'FORBIDDEN', 'Only the commissioner can manage access.');
        if (request.method === 'GET' && pathname === '/api/managers') {
          json(response, 200, { access: await store.accessList?.() ?? [] });
          return;
        }
        if (request.method === 'POST' && pathname === '/api/managers/invite') {
          json(response, 200, await access.invite(await readJson(request)));
          return;
        }
        if (request.method === 'POST' && pathname === '/api/managers/revoke') {
          endSessions(await access.revoke(await readJson(request)));
          json(response, 200, { ok: true });
          return;
        }
      }
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS', 'Access-Control-Allow-Headers': preview ? 'Content-Type, Authorization' : 'Content-Type', 'Access-Control-Max-Age': '600' }); response.end(); return;
      }
      if (request.method === 'GET' && pathname === '/api/health') {
        const authentication = viewer.id !== VIEWER_ID ? 'manager-session' : viewer.sessionHash ? 'commissioner-session' : preview ? 'commissioner-preview-gate' : 'fixed-local-preview-identity';
        json(response, 200, { ok: true, mode: preview ? 'protected-fixture-preview' : 'local-fixture', viewerId: viewer.id, authentication, liveProvider: false });
        return;
      }
      if (request.method === 'GET' && pathname === '/api/league') { json(response, 200, { ...await store.envelope(undefined, viewer.id), ...sessionInfo(viewer) }); return; }
      if (request.method === 'GET' && pathname === '/api/events') { json(response, 200, await store.events(cursor(url.searchParams.get('since')))); return; }
      if (request.method === 'POST' && pathname === '/api/commands') {
        const input = validateCommandRequest(await readJson(request));
        const result = await store.command(input, viewer.id, viewer.sessionHash);
        if (result.changed) {
          clock.schedule(result.envelope.state);
          broadcast(result.envelope.state.revision);
        }
        json(response, 200, { ...result.envelope, ...sessionInfo(viewer) });
        return;
      }
      if (preview && await preview.serve(request, response, pathname === '/practice' ? '/' : pathname)) return;
      throw new RequestError(404, 'NOT_FOUND', 'Unknown local API route.');
    } catch (error) {
      if (response.destroyed || response.writableEnded) return;
      const known = error instanceof RequestError || error instanceof DomainError;
      const code = known ? error.code : 'INTERNAL_ERROR';
      const status = error instanceof RequestError ? error.status : error instanceof DomainError ? (/FORBIDDEN|UNAUTHORIZED|NOT_OWNER|PERMISSION/.test(code) ? 403 : 400) : 500;
      const message = known ? error.message : 'The local server could not complete the action.';
      let envelope: Record<string, unknown> = {};
      if (signingIn) {
        request.resume();
        serveSignIn(response, { username: preview.username, practice, status, error: known ? message : 'Sign-in is temporarily unavailable. Try again shortly.' });
        return;
      }
      if (preview && browserPage(request) && (code === 'PREVIEW_AUTH_REQUIRED' || code === 'INVALID_SESSION')) {
        serveSignIn(response, { username: preview.username, practice,
          error: code === 'INVALID_SESSION' ? 'Your session ended. Sign in again or use a new manager invitation.' : undefined });
        return;
      }
      if (code === 'PREVIEW_AUTH_REQUIRED') {
        request.resume();
        response.setHeader('WWW-Authenticate', PREVIEW_CHALLENGE);
      }
      if (code === 'INVALID_SESSION' && request.method === 'GET' && request.headers.accept?.includes('text/html')) {
        response.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end('Howieszn · Manager access ended. Ask your commissioner for a new private link.');
        return;
      }
      if (viewer && request.method === 'POST' && request.url === '/api/commands' && status !== 413 && code !== 'ORIGIN_NOT_ALLOWED' && status !== 401) {
        try { envelope = { ...await store.envelope(undefined, viewer.id), ...sessionInfo(viewer) }; } catch { /* Preserve the original safe error. */ }
      }
      json(response, status, { ...envelope, error: { code, message, details: known ? error.details : {} } });
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.on('upgrade', async (request, socket, head) => {
    socket.on('error', () => { /* Rejected/incomplete preview handshakes must not crash the service. */ });
    try {
      if (closing) { socket.destroy(); return; }
      const viewer = await access.viewer(request);
      if (closing || socket.destroyed) { socket.destroy(); return; }
      const target = request.url ?? '/';
      const url = new URL(target, 'http://localhost');
      const pathname = preview ? previewPath(target) : url.pathname;
      if (pathname !== '/events' || !(preview ? preview.allowsOrigin(request.headers.origin) : loopbackOrigin(request.headers.origin))) {
        rejectUpgrade(socket, 403); return;
      }
      const since = cursor(url.searchParams.get('since'));
      sockets.handleUpgrade(request, socket, head, client => {
        client.on('error', () => { /* Transport errors trigger client snapshot recovery. */ });
        socketViews.set(client, { viewer, ready: false, latestRevision: 0 });
        const pending = initializeSocket(client, since, viewer);
        pendingSnapshots.add(pending);
        void pending.finally(() => pendingSnapshots.delete(pending));
        sockets.emit('connection', client, request);
      });
    } catch (error) { rejectUpgrade(socket, error instanceof RequestError && error.status === 401 ? 401 : 400); }
  });
  return {
    server, store,
    address(): AddressInfo | null { return server.address() as AddressInfo | null; },
    async listen(): Promise<AddressInfo> {
      if (closing) throw new Error('The server is closing.');
      // A hosted listener must not advertise readiness while storage is down.
      const initial = await store.load();
      if (closing) throw new Error('The server is closing.');
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(options.port ?? 4000, options.host ?? '127.0.0.1', () => { server.off('error', reject); resolve(); });
      });
      clock.schedule(initial);
      return server.address() as AddressInfo;
    },
    async close(): Promise<void> {
      closePromise ??= (async () => {
        closing = true;
        await clock.close();
        for (const socket of sockets.clients) socket.terminate();
        await new Promise<void>(resolve => sockets.close(() => resolve()));
        if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        await Promise.allSettled(pendingSnapshots);
        await store.close();
      })();
      await closePromise;
    },
  };
}
