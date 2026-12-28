import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage, ServerResponse, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import { DomainError } from '@howieszn/domain';
import type { LeagueState } from '@howieszn/domain';
import { browserToken, sessionCookie, type Viewer } from './access.ts';
import { memberLogin } from './member-login.ts';
import type { PhoneLogin } from './phone-login.ts';
import { changePushLink, includePush, preparePushClaim, resolveSeat, type PushHome } from './push-accounts.ts';
import { type Result, GUEST_SECONDS, checkGuestSession, platformRequest, type Identity } from './platform.ts';
import { managerLogin } from './manager-login.ts';
import { serveJoin } from './join.ts';
import { APP_PAGES, serveSignIn } from './sign-in.ts';
import { leagueRooms, type Room } from './league-rooms.ts';
import type { NflSource } from './nfl-service.ts';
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
  if (path === '/sign-in' || APP_PAGES.some(page => page.path === path)) return true;
  return (path === '/' || path === '/index.html') &&
    (wantsHtml(request.headers.accept) || request.headers['sec-fetch-mode'] === 'navigate' || request.headers['sec-fetch-dest'] === 'document');
}

function sessionInfo(viewer: Viewer) {
  return viewer.id === VIEWER_ID && viewer.sessionHash ? { commissionerSession: true } : {};
}

export interface ServerOptions { phone?: PhoneLogin; push?: PushHome; nfl?: NflSource; dbPath?: string; store?: LeagueStorage; port?: number; host?: string; now?: () => number; seed?: LeagueState; preview?: PreviewOptions }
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
  const secure = Boolean(options.preview?.allowedOrigins.some(origin => origin.startsWith('https://')));
  const accounts = managerLogin(store, now);
  const rooms = leagueRooms(store, preview, secure, now, options.nfl, broadcast);
  const transact = store.platformTransaction?.bind(store);
  async function platformIdentity(request: IncomingMessage, anonymousEntry: boolean): Promise<Identity> {
    const token = browserToken(request, secure);
    if (token?.startsWith('p.')) return { role: 'guest', token: token.slice(2) };
    // A cookieless development browser normally acts as commissioner. An
    // invitation or recovery must instead start with an unclaimed identity.
    if (!token && !preview && anonymousEntry) return { role: 'signed-out' };
    const current = rooms.sessionRoom(request);
    try {
      const viewer = await current.access.viewer(request);
      if (viewer.id === VIEWER_ID) return { role: 'commissioner', sessionHash: viewer.sessionHash };
      if (viewer.sessionHash && current !== rooms.home) {
        return { role: 'manager', managerId: viewer.id, sessionHash: viewer.sessionHash, room: current.id };
      }
      throw new RequestError(403, 'DEMO_ACCOUNT', 'Use a real league account or sign out of the demo.');
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) return { role: 'signed-out' };
      throw error;
    }
  }
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  let closing = false;
  let closePromise: Promise<void> | undefined;
  const socketViews = new WeakMap<WebSocket, { room: Room; viewer: Viewer; ready: boolean; latestRevision: number; watchDraft: boolean }>();
  const pendingSnapshots = new Set<Promise<void>>();
  function endSessions(room: Room, managerId: string, sessionHash?: string) {
    for (const client of sockets.clients) {
      const view = socketViews.get(client);
      if (view && (managerId === VIEWER_ID || view.room === room) && view.viewer.id === managerId && (!sessionHash || sessionHash === view.viewer.sessionHash)) {
        view.room.checkIns.leave(client);
        client.close(4001, 'Session ended');
      }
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
  function broadcast(id: string, revision: number, reset = false) {
    for (const socket of sockets.clients) {
      const view = socketViews.get(socket);
      if (view?.room.id !== id) continue;
      notifyChanged(socket, revision);
      // Check-in subscriptions are tied to a lobby. Re-establish them with
      // a personalized snapshot so connected managers needn't reload.
      if (reset && view.watchDraft && view.ready) sendSnapshot(socket, revision);
    }
  }
  // Private invitations, session changes and link rotation don't advance the
  // draft revision. Refresh only the commissioner's view of the guest list.
  function refreshAccess(room: Room) {
    if (room === rooms.home) return;
    for (const socket of sockets.clients) {
      const view = socketViews.get(socket);
      if (view?.room === room && view.viewer.id === VIEWER_ID) notifyChanged(socket, 0);
    }
  }
  function sendSnapshot(client: WebSocket, since: number) {
    const pending = initializeSocket(client, since);
    pendingSnapshots.add(pending);
    void pending.finally(() => pendingSnapshots.delete(pending));
  }
  async function initializeSocket(client: WebSocket, since: number): Promise<void> {
    const view = socketViews.get(client)!;
    const { room, viewer, watchDraft } = view;
    const { store, access } = room;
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
        let expiry: NodeJS.Timeout;
        const deadline = expires;
        function expire() {
          const remaining = deadline - now();
          if (remaining <= 0) {
            room.checkIns.leave(client);
            client.close(4001, 'Session ended');
          }
          else expiry = setTimeout(expire, Math.min(remaining, 2_000_000_000)).unref();
        }
        if (!view.ready) {
          expire();
          client.once('close', () => clearTimeout(expiry));
        }
      }
      if (closing || client.readyState !== WebSocket.OPEN) return;
      if (since < envelope.state.revision) client.send(JSON.stringify({ type: 'events', ...events }));
      const draftReady = watchDraft && envelope.state.phase === 'setup' ? room.checkIns.watch(client, viewer.id) : undefined;
      client.send(JSON.stringify({ type: 'snapshot', ...envelope, ...rooms.feed(room), ...sessionInfo(viewer), draftReady }));
      view.ready = true;
      if (view.latestRevision > envelope.state.revision) {
        notifyChanged(client, view.latestRevision);
        if (watchDraft && envelope.state.phase !== 'setup') sendSnapshot(client, view.latestRevision);
      }
    } catch {
      // Database errors are deliberately not serialized into transport frames.
      if (client.readyState === WebSocket.OPEN) client.close(1011, 'The league snapshot is temporarily unavailable.');
    }
  }
  const server = createHttpServer(async (request, response) => {
    let viewer: Viewer | undefined;
    let room = rooms.home;
    const target = request.url ?? '/';
    const leagueSuffix = target.match(/[?&]league=([0-9a-f-]{36})$/);
    const destination = leagueSuffix ? '?league=' + leagueSuffix[1] : '';
    const formAction = leagueSuffix ? target.slice(0, -leagueSuffix[0].length) : target;
    const action = APP_PAGES.find(page => page.action === formAction);
    const page = action ?? APP_PAGES.find(item => item.path === target.split('?')[0]);
    const signingIn = preview && request.method === 'POST' && (formAction === '/sign-in' || !!action);
    try {
      const path = target.split('?')[0];
      // Only the combined host serves the account directory at the root.
      // Football pages with explicit league IDs still use their original access checks.
      if (options.push && preview) {
        if (await options.push.serve(request, response, path, async (id, viewer) => {
          if (!transact) throw new RequestError(503, 'UNAVAILABLE', 'Sign in again.');
          return transact(resolveSeat(await platformIdentity(request, true), viewer, now(), id));
        }, async (viewer, hash, room) => {
          if (!transact) throw new RequestError(503, 'UNAVAILABLE', 'Account unavailable.');
          return preparePushClaim(transact, await platformIdentity(request, true), viewer, now, hash, room);
        })) return;
        if (path === '/' && !destination && preview.directoryAsset('/leagues.html')
          && await preview.serve(request, response, '/leagues.html')) return;
      }
      if (preview && preview.directoryAsset(path) && await preview.serve(request, response, path)) return;
      if (path === '/api/platform') {
        const origin = request.headers.origin;
        const post = request.method === 'POST';
        if (!post && request.method !== 'GET') throw new RequestError(405, 'METHOD', 'Use GET or POST.');
        if ((post && !origin) || !(preview ? preview.allowsOrigin(origin) : loopbackOrigin(origin))) {
          throw new RequestError(403, 'ORIGIN_NOT_ALLOWED', 'Open My leagues in your browser.');
        }
        if (!transact) throw new RequestError(503, 'UNAVAILABLE', 'League membership is unavailable.');
        const input = post ? await readJson(request) : undefined;
        const entry = input && typeof input === 'object' && 'action' in input ? input.action : undefined;
        const credentials = entry === 'login' || entry === 'register';
        const phone = entry === 'phone-send' || entry === 'phone-check' || entry === 'phone-create';
        const anonymous = post ? phone || credentials || entry === 'join' || entry === 'preview' || entry === 'recover' : target === '/api/platform?joining=1';
        const identity = await platformIdentity(request, anonymous);
        const expectedViewer = request.headers['x-howieszn-viewer'];
        const tag = expectedViewer?.toString();
        const result: Result = phone && options.phone
          ? await options.phone.handle(identity, input, now, tag)
          : credentials
          ? await memberLogin(identity, input, now, tag, transact)
          : entry === 'link-push' || entry === 'unlink-push'
            ? await changePushLink(options.push, transact, identity, tag, now, input)
            : await transact(platformRequest(identity, input, now, tag));
        if (!post && options.push) await includePush(result, options.push, transact, identity, now());
        if (!post && options.phone) Object.assign(result.data, await options.phone.flags(identity, now(), result.viewerTag));
        if (result.viewerTag) response.setHeader('X-Howieszn-Viewer', result.viewerTag);
        if (result.guestCookie !== undefined) {
          const guest = result.guestCookie;
          response.setHeader('Set-Cookie', sessionCookie(secure, guest ? 'p.' + guest : '', GUEST_SECONDS));
        }
        json(response, 200, result.data);
        return;
      }
      if (preview && target.split('?')[0] === '/healthz' && (request.method === 'GET' || request.method === 'HEAD')) {
        const release = process.env.HOWIESZN_RELEASE;
        const commit = process.env.RENDER_GIT_COMMIT;
        json(response, 200, {
          ok: true,
          ...(target === '/healthz?nfl=1' && { nfl: rooms.nfl?.health() }),
          release: release && /^\d{4}-\d{2}-\d{2}\.\d+$/.test(release) ? release : undefined,
          commit: commit && /^[0-9a-f]{40}$/.test(commit) ? commit.slice(0, 12) : undefined,
        });
        return;
      }
      const joinRoute = target === '/api/join' || /^\/api\/join\?league=[a-f0-9-]{36}$/.test(target);
      if (joinRoute && request.method === 'GET') {
        serveJoin(response);
        return;
      }
      const previewingGroup = /^\/api\/join\/preview\?league=[a-f0-9-]{36}$/.test(target);
      const returning = request.method === 'POST' && formAction === '/api/return';
      const joining = (joinRoute || previewingGroup || returning) && request.method === 'POST';
      const token = browserToken(request, secure);
      if ((joining || signingIn) && token?.startsWith('p.') && transact) {
        await transact(checkGuestSession(token.slice(2), now));
      }
      // An expired manager cookie from A must not prevent opening a link to B.
      // Keep an active browser pinned to A, including during commissioner login.
      if (preview && destination && (browserPage(request) || signingIn)) {
        const prior = rooms.sessionRoom(request);
        if (signingIn) await prior.access.checkJoinSession(request);
        else if (prior !== rooms.home && prior.id !== leagueSuffix?.[1]) await prior.access.viewer(request);
      }
      room = rooms.route(request, joining || !!(signingIn && destination));
      const { store, access, clock } = room;
      if (preview) response.setHeader('Vary', 'Authorization, Cookie, Origin, Accept');
      if (!joining && !signingIn) viewer = await access.viewer(request);
      const url = new URL(target, 'http://localhost');
      const pathname = preview ? previewPath(target) : url.pathname;
      const origin = request.headers.origin;
      if (signingIn) {
        if (!origin || !preview.allowsOrigin(origin)) throw new RequestError(403, 'ORIGIN_NOT_ALLOWED', 'Open the preview in your browser and sign in again.');
        const { username, password } = await readSignIn(request);
        const cookie = await access.signIn(request, username, password);
        response.writeHead(303, { 'Set-Cookie': cookie, 'Cache-Control': 'no-store', Location: (page?.path ?? '/') + destination });
        response.end();
        return;
      }
      if (!(preview ? preview.allowsOrigin(origin) : loopbackOrigin(origin))) throw new RequestError(403, 'ORIGIN_NOT_ALLOWED', preview ? 'This origin is not allowed for the protected preview.' : 'The local preview API accepts only loopback browser origins.');
      if (origin) { response.setHeader('Access-Control-Allow-Origin', origin); response.setHeader('Vary', preview ? 'Authorization, Cookie, Origin' : 'Cookie, Origin'); }
      if (joining) {
        if (!origin) throw new RequestError(403, 'ORIGIN_REQUIRED', 'Open the invitation in your browser.');
        if (preview?.authenticated(request)) throw new RequestError(409, 'COMMISSIONER_BROWSER', 'Open this link in a separate browser or private window.');
        // A link for another league must not silently replace a valid session.
        const current = rooms.sessionRoom(request);
        if (current !== room && request.headers.cookie) {
          const active = await current.access.viewer(request).catch((error: unknown) => {
            if (error instanceof RequestError && error.status === 401) return null;
            throw error;
          });
          if (active?.sessionHash) throw new RequestError(409, 'ACTIVE_MANAGER', 'Open the link in a separate browser or sign out of the other league.');
        }
        await access.checkJoinSession(request);
        const body = await readJson(request);
        if (returning) {
          const result = await accounts.returning(origin, body, leagueSuffix?.[1]);
          if (result.prompt) { json(response, 200, result.prompt); return; }
          const { league_id, manager_id } = result.row;
          const selected = rooms.byId(league_id);
          if (!selected || selected === rooms.home) throw new RequestError(401, 'ACCOUNT_UNAVAILABLE', 'Sign in again.');
          const cookie = await selected.access.returnManager(manager_id, result.proof);
          endSessions(selected, manager_id);
          refreshAccess(selected);
          response.setHeader('Set-Cookie', cookie);
          json(response, 200, { leagueId: selected.id });
          return;
        }
        if (previewingGroup) {
          const details = await access.previewGroup(body);
          json(response, 200, { ...details, ...(room.rehearsal && { rehearsal: true }), ...(room.liveWeek && { liveWeek: room.liveWeek }) });
          return;
        }
        const { managerId, cookie, revision, firstJoin } = await access.join(body);
        endSessions(room, managerId);
        if (revision !== undefined) broadcast(room.id, revision);
        else refreshAccess(room);
        response.setHeader('Set-Cookie', cookie);
        if (firstJoin) response.setHeader('X-Howieszn-Welcome', '1');
        json(response, 200, { ok: true });
        return;
      }
      if (!viewer) throw new RequestError(401, 'INVALID_SESSION', 'Sign in to access this league.');
      if (preview && pathname === '/sign-in' && browserPage(request)) {
        response.writeHead(303, { 'Cache-Control': 'no-store', Location: (page?.path ?? '/') + destination });
        response.end();
        return;
      }
      if (request.method === 'POST' && pathname === '/api/account') {
        if (!origin || room === rooms.home) throw new RequestError(403, 'MANAGER_ONLY', 'Open your league to manage sign-in.');
        const result = await accounts.account(room, viewer, origin, await readJson(request));
        if ('changed' in result && result.changed) refreshAccess(room);
        json(response, 200, result);
        return;
      }
      if (request.method === 'POST' && pathname === '/api/sign-out') {
        if (!origin) throw new RequestError(403, 'ORIGIN_REQUIRED', 'Sign out from the league page.');
        response.setHeader('Set-Cookie', await access.signOut(viewer));
        endSessions(room, viewer.id, viewer.sessionHash);
        if (viewer.id !== VIEWER_ID) refreshAccess(room);
        json(response, 200, { ok: true });
        return;
      }
      if (pathname === '/api/leagues') {
        if (viewer.id !== VIEWER_ID) throw new RequestError(403, 'FORBIDDEN', 'Only the commissioner can manage leagues.');
        if (request.method === 'GET') { json(response, 200, await rooms.list()); return; }
        if (request.method === 'POST') { json(response, 201, await rooms.create(await readJson(request))); return; }
      }
      if (pathname === '/api/nfl/week' && request.method === 'GET' && rooms.nfl && room !== rooms.home && !room.rehearsal) {
        json(response, 200, room.liveWeek ? rooms.nfl.liveWeek() : rooms.nfl.week());
        return;
      }
      if (pathname === '/api/managers' || pathname.startsWith('/api/managers/')) {
        if (viewer.id !== VIEWER_ID) throw new RequestError(403, 'FORBIDDEN', 'Only the commissioner can manage access.');
        if (request.method === 'GET' && pathname === '/api/managers') {
          // Read counts and individual reservations from the same locked snapshot.
          const status = room !== rooms.home && store.groupMembership
            ? await store.groupMembership() : { access: await store.accessList?.() ?? [] };
          json(response, 200, status);
          return;
        }
        if (request.method === 'POST' && (pathname === '/api/managers/group' ||
            pathname === '/api/managers/group/show' || pathname === '/api/managers/group/revoke')) {
          const action = pathname.endsWith('/show') ? 'show' : pathname.endsWith('/revoke') ? 'revoke' : 'create';
          json(response, 200, await access.manageGroup(action, await readJson(request)));
          if (action !== 'show') refreshAccess(room);
          return;
        }
        if (request.method === 'POST' && pathname === '/api/managers/invite') {
          json(response, 200, await access.invite(await readJson(request)));
          refreshAccess(room);
          return;
        }
        if (request.method === 'POST' && pathname === '/api/managers/revoke') {
          endSessions(room, await access.revoke(await readJson(request)));
          refreshAccess(room);
          json(response, 200, { ok: true });
          return;
        }
      }
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS', 'Access-Control-Allow-Headers': preview ? 'Content-Type, Authorization' : 'Content-Type', 'Access-Control-Max-Age': '600' }); response.end(); return;
      }
      if (request.method === 'GET' && pathname === '/api/health') {
        const authentication = viewer.id !== VIEWER_ID ? 'manager-session' : viewer.sessionHash ? 'commissioner-session' : preview ? 'commissioner-preview-gate' : 'fixed-local-preview-identity';
        const mode = room.liveWeek ? 'live-week' : room.rehearsal ? 'rehearsal' : room !== rooms.home ? 'nfl' : preview ? 'protected-fixture-preview' : 'local-fixture';
        json(response, 200, { ok: true, mode, viewerId: viewer.id, authentication, liveProvider: (mode === 'nfl' || mode === 'live-week') && !!rooms.nfl });
        return;
      }
      if (request.method === 'GET' && pathname === '/api/league') { json(response, 200, { ...await store.envelope(undefined, viewer.id), ...rooms.feed(room), ...sessionInfo(viewer) }); return; }
      if (request.method === 'GET' && pathname === '/api/events') { json(response, 200, await store.events(cursor(url.searchParams.get('since')))); return; }
      if (request.method === 'POST' && pathname === '/api/commands') {
        const input = validateCommandRequest(await readJson(request));
        const managing = input.command.type === 'draft.reset' || input.command.type === 'bracket.set' || input.command.type === 'nfl.refresh';
        if (managing && viewer.id !== VIEWER_ID) throw new RequestError(403, 'FORBIDDEN', 'Only the commissioner can manage the draft and matchups.');
        if (managing && viewer.sessionHash && !origin) throw new RequestError(403, 'ORIGIN_REQUIRED', 'Open your league in the browser to make this change.');
        if (input.command.type === 'nfl.refresh') await rooms.prepareRefresh(room, input);
        // Preserve retries of confirmed saves even if kickoff happens before the reply arrives.
        const beforeKickoff = managing || input.command.type === 'draft.start' || input.command.type === 'draft.assign' ||
          input.command.type === 'draft.undo' || (room.liveWeek && input.command.type === 'rehearsal.draft');
        const checkSchedule = beforeKickoff && room !== rooms.home && !room.rehearsal
          ? () => rooms.checkSchedule(managing ? 409 : 503, room.liveWeek) : undefined;
        // A manager can opt out while the request is waiting for the league lock.
        const readDraftReady = input.command.type === 'draft.start' && input.command.requireReady
          ? room.checkIns.readyManagers : undefined;
        const result = await store.command(input, viewer.id, viewer.sessionHash, checkSchedule, readDraftReady);
        if (result.changed) {
          const reset = input.command.type === 'draft.reset';
          if (reset || input.command.type === 'draft.start') room.checkIns.transition(result.envelope.state.revision, reset);
          clock.schedule(result.envelope.state);
          broadcast(room.id, result.envelope.state.revision, reset);
        }
        json(response, 200, { ...result.envelope, ...rooms.feed(room), ...sessionInfo(viewer) });
        return;
      }
      if (preview && await preview.serve(request, response, APP_PAGES.some(item => item.path === pathname) ? '/' : pathname)) return;
      throw new RequestError(404, 'NOT_FOUND', 'Unknown local API route.');
    } catch (error) {
      if (response.destroyed || response.writableEnded) return;
      const known = error instanceof RequestError || error instanceof DomainError;
      const code = known ? error.code : 'INTERNAL_ERROR';
      const status = error instanceof RequestError ? error.status : !(error instanceof DomainError) ? 500
        : code === 'DRAFT_NOT_READY' ? 409 : /FORBIDDEN|UNAUTHORIZED|NOT_OWNER|PERMISSION/.test(code) ? 403 : 400;
      const message = known ? error.message : 'The local server could not complete the action.';
      let envelope: Record<string, unknown> = {};
      if (signingIn) {
        request.resume();
        serveSignIn(response, { username: preview.username, page, destination, status, error: known ? message : 'Sign-in is temporarily unavailable. Try again shortly.' });
        return;
      }
      if (preview && browserPage(request) && (code === 'PREVIEW_AUTH_REQUIRED' || code === 'INVALID_SESSION')) {
        serveSignIn(response, { username: preview.username, page, destination,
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
      if (viewer && request.method === 'POST' && target.split('?')[0] === '/api/commands' && status !== 413 && code !== 'ORIGIN_NOT_ALLOWED' && status !== 401) {
        try { envelope = { ...await room.store.envelope(undefined, viewer.id), ...rooms.feed(room), ...sessionInfo(viewer) }; } catch { /* Preserve the original safe error. */ }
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
      const room = rooms.route(request);
      const viewer = await room.access.viewer(request);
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
        socketViews.set(client, { room, viewer, ready: false, latestRevision: 0, watchDraft: url.searchParams.get('draftReady') === '1' });
        sendSnapshot(client, since);
        sockets.emit('connection', client, request);
      });
    } catch (error) { rejectUpgrade(socket, error instanceof RequestError && (error.status === 401 || error.status === 403) ? error.status : 400); }
  });
  return {
    server, store,
    address(): AddressInfo | null { return server.address() as AddressInfo | null; },
    async listen(): Promise<AddressInfo> {
      if (closing) throw new Error('The server is closing.');
      // A hosted listener must not advertise readiness while storage is down.
      const start = await rooms.restore();
      if (closing) throw new Error('The server is closing.');
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(options.port ?? 4000, options.host ?? '127.0.0.1', () => { server.off('error', reject); resolve(); });
      });
      start();
      return server.address() as AddressInfo;
    },
    async close(): Promise<void> {
      closePromise ??= (async () => {
        closing = true;
        await rooms.close();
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
