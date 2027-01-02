import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import * as live from './game.mjs';
import { redactWaivers } from './waivers.mjs';
import { redactQueues } from './draft-engine.mjs';
import { draftPlan, lobbyMembers, openingIssue } from './field.mjs';
import { rateSummary } from './score-editor.mjs';
import { openStore } from './store.mjs';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/bracket.mjs', ['bracket.mjs', 'text/javascript']],
  ['/bracket-view.mjs', ['bracket-view.mjs', 'text/javascript']],
  ['/classic-bracket.css', ['../../apps/web/src/bracket.css', 'text/css']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/leagueJump.mjs', ['../../apps/web/src/leagueJump.mjs', 'text/javascript']],
  ['/leagueJump.css', ['../../apps/web/src/leagueJump.css', 'text/css']],
  ['/players.mjs', ['players.mjs', 'text/javascript']],
  ['/players.css', ['players.css', 'text/css']],
  ['/waivers.mjs', ['waivers.mjs', 'text/javascript']],
  ['/packages/domain/src/draft-time.mjs', ['../../packages/domain/src/draft-time.mjs', 'text/javascript']],
  ['/packages/domain/src/acquisition.mjs', ['../../packages/domain/src/acquisition.mjs', 'text/javascript']],
  ['/practice.mjs', ['practice.mjs', 'text/javascript']],
  ['/practice.css', ['practice.css', 'text/css']],
  ['/field.mjs', ['field.mjs', 'text/javascript']],
  ['/roster.mjs', ['roster.mjs', 'text/javascript']],
  ['/setup.mjs', ['setup.mjs', 'text/javascript']],
  ['/draft-room.mjs', ['draft-room.mjs', 'text/javascript']],
  ['/score-editor.mjs', ['score-editor.mjs', 'text/javascript']],
  ['/setup.css', ['setup.css', 'text/css']],
  ['/pitch.svg', ['pitch.svg', 'image/svg+xml']],
  ['/push-inter.woff2', ['../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'font/woff2']],
  ['/style.css', ['style.css', 'text/css']],
]);
const routes = new Set(['/api/create', '/api/invitation', '/api/join', '/api/state', '/api/act']);
const maxBody = 16 * 1024;
const secret = () => randomBytes(32).toString('base64url');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function reply(response, status, value) {
  let bytes = Buffer.from(JSON.stringify(value));
  response.setHeader('Vary', 'Accept-Encoding');
  const encodings = response.req.headers['accept-encoding'] || '';
  if (bytes.length > 4096 && encodings.split(',').some(entry => {
    const match = /^\s*gzip\s*(?:;\s*q=([0-9.]+))?\s*$/i.exec(entry);
    return match && Number(match[1] ?? 1) > 0;
  })) {
    bytes = gzipSync(bytes, { level: 1 });
    response.setHeader('Content-Encoding', 'gzip');
  }
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(bytes);
}

function checkOrigin(request, expected) {
  const { host, origin } = request.headers;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  const target = expected || (local ? 'http://' : 'https://') + host;
  if (!host || !origin || origin !== target || (request.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') {
    throw new Problem(403, 'Open this league in its own browser tab.');
  }
}

async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Problem(415, 'Send a JSON request.');
  }
  const chunks = [];
  let size = 0;
  if (Number(request.headers['content-length']) > maxBody) throw new Problem(413, 'Request too large.');
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBody) throw new Problem(413, 'Request too large.');
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Problem(400, 'Invalid JSON.'); }
  if (!object(data)) throw new Problem(400, 'Send a JSON object.');
  return data;
}

function handle(value) {
  const name = typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ') : '';
  if (!name || name.length > 32 || /\p{Cc}/u.test(name)) throw new Problem(400, 'Use a name of 1 to 32 characters.');
  if (/^bot \d+$/i.test(name)) throw new Problem(400, 'Choose a name different from a bot.');
  return name;
}

// Preserve links already shared by a commissioner with a recovery code.
const inviteFor = token => createHmac('sha256', token).update('push-invite-v1').digest('base64url');
const digest = (kind, value) => createHash('sha256').update(kind + ':' + value).digest('hex');
// A client can save a fresh, random receipt BEFORE joining. If the response
// gets lost, it can redeem the receipt without a second room or seat claim.
function receiptToken(authorization) {
  const match = /^Claim ([A-Za-z0-9_-]{43})$/.exec(authorization ?? '');
  if (!match) throw new Problem(400, 'Invalid claim receipt.');
  return createHmac('sha256', match[1]).update('push-receipt-v1').digest('base64url');
}
const roomKey = invite => digest('room', invite);
const seatKey = token => digest('seat', token);
// An account session proves ownership without the raw recovery code. Give
// the commissioner a stable, join-only alias using the server-private hash
// of their random seat credential. Neither credential is in the resulting URL.
const accountInvite = (room, hash) => createHmac('sha256', Buffer.from(hash, 'hex'))
  .update('push-account-invite-v1:' + room).digest('base64url');
async function invitedRoom(store, invite) {
  if (typeof invite !== 'string' || !/^[\w-]{43}$/.test(invite)) throw new Problem(404, 'This invitation is unavailable.');
  // At most 64 pilot rooms. Resolve on preview or join, never on ordinary polling.
  // Both link formats must use the same room for duplicate checks and retries.
  const supplied = Buffer.from(invite);
  for (const { room, hash } of await store.commissionerSeats()) {
    if (timingSafeEqual(supplied, Buffer.from(accountInvite(room, hash)))) return room;
  }
  return roomKey(invite);
}

// Link holders can check the terms before committing a seat. Keep this
// response separate from the authenticated game view, including on retries.
async function invitationSummary(store, invite, now, handlers) {
  const snapshot = await store.invitation(await invitedRoom(store, invite));
  if (!snapshot) throw new Problem(404, 'This invitation is unavailable.');
  const game = await handlers.resolveSchedule?.(snapshot.game) ?? snapshot.game;
  if (game.phase !== 'lobby') throw new Problem(409, 'This league has already started.');
  if (now() >= game.deadline) throw new Problem(409, 'League entry closed at kickoff.');
  const { week, advance, method, maxManagers = game.config.count, format, size, scoring, roster } = game.config;
  const joined = lobbyMembers(game).length;
  if (joined >= maxManagers) throw new Problem(409, 'This league is full.');
  if (roster && openingIssue(roster, game.players, joined + 1)) {
    throw new Problem(409, 'This league is full under its current roster rules. Ask the commissioner about available spots.');
  }
  const { scheduledAt, seconds, style, quietHours, autopick } = draftPlan(game, false);
  return {
    label: game.label, week, advance, method, joined, maxManagers,
    ...(game.schedulePending ? { schedulePending: true, deadline: null } : { deadline: game.deadline }),
    scheduledAt, seconds, style, format, size,
    ...(quietHours ? { quietHours } : {}), ...(autopick ? { autopick } : {}),
    scoringLabel: scoring ? rateSummary(scoring) : 'Half PPR',
  };
}
const unavailable = () => new Problem(404, 'This recovery code is unavailable.');
const stale = () => new Problem(409, 'The room changed. Refresh and try again.');

async function run(operation) {
  let game;
  try { game = await operation(); }
  catch (error) {
    if (error?.public === true) throw new Problem(400, error.message || 'Invalid game request.');
    throw error;
  }
  if (Buffer.byteLength(JSON.stringify(game)) > 4 * 1024 * 1024) throw new Problem(413, 'Room size limit reached.');
  return game;
}

const waiting = phase => phase === 'lobby' || phase === 'cut';
const participant = (game, seat) => !game.schedulePending && game.managers[seat] && !game.managers[seat].bot &&
  (game.phase === 'lobby' || (game.phase === 'cut' && game.finalists.includes(seat)));

function checkIn(data) {
  if (data.checkedIn === undefined) return;
  if (typeof data.checkedIn !== 'boolean' || !waiting(data.checkInPhase) ||
      !Number.isSafeInteger(data.revision) || data.revision < 0 ||
      typeof data.checkInId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(data.checkInId)) {
    throw new Problem(400, 'Refresh the draft room to check in.');
  }
  return data;
}

// PostgreSQL serializes all room writes. Private edits must neither reveal
// activity to the league nor invalidate another manager's pending pick.
const boardRevision = ({ game, revision }) => revision - (game.queueWrites ?? 0);

// Readiness belongs to a tab, never to the persisted league. An explicit
// opt-out on any device retires all that seat's heartbeats for this window.
function draftAttendance(now) {
  const rooms = new Map();
  return ({room, game, revision, seat}, update) => {
    const time = now(), until = time + 20_000;
    let entry = rooms.get(room);
    const window = game.phase === 'lobby' ? game.week : null;
    if (!entry) {
      entry = { phase: game.phase, window, revision, seats: new Map() };
      rooms.set(room, entry);
    }
    // An old state request can complete after the draft started or reset.
    const changed = entry.phase !== game.phase || entry.window !== window;
    if (revision < entry.revision && changed) return [];
    const retire = tab => { tab.ready = false; tab.until = until; };
    for (const [id, tabs] of entry.seats) {
      for (const [key, tab] of tabs) {
        if (tab.until <= time) tabs.delete(key);
        else if (changed) retire(tab);
      }
      if (!tabs.size) entry.seats.delete(id);
    }
    entry.revision = Math.max(revision, entry.revision);
    entry.phase = game.phase;
    entry.window = window;
    if (update && update.checkInPhase === game.phase && update.revision === boardRevision({ game, revision }) &&
        revision === entry.revision && participant(game, seat)) {
      const tabs = entry.seats.get(seat) ?? new Map();
      if (!update.checkedIn) tabs.forEach(retire);
      if (tabs.get(update.checkInId)?.ready !== false) tabs.set(update.checkInId, { ready: update.checkedIn, until });
      entry.seats.set(seat, tabs);
    }
    return [...entry.seats].filter(([id, tabs]) => participant(game, id) &&
      [...tabs.values()].some(tab => tab.ready)).map(([id]) => id).sort((a, b) => a - b);
  };
}

export function dispatcher(store, handlers, probe = false, now = Date.now) {
  const attendance = draftAttendance(now);
  async function state(session, token, claim, poolVersion) {
    const { game, seat } = session;
    let view;
    try { view = await handlers.viewGame(game, seat, { persisted: true }); }
    catch {
      // Don't lose a newly issued code if an external feed fails after commit.
      view = { ...structuredClone(game), now: now(), live: null, providerUnavailable: true };
      redactWaivers(view, seat);
      if (game.managers) view.managers = game.managers.map((member, i) => {
        if (i === seat) return member;
        const { excludeEliminated, ...publicMember } = member;
        return publicMember;
      });
    }
    // Guard recovery, provider outages and alternate handlers as well as
    // the ordinary game projection. Never mutate the stored snapshot.
    view = redactQueues({ ...view }, seat, game);
    if (typeof poolVersion === 'string' && poolVersion && poolVersion === view.poolVersion) {
      const { players, ...rest } = view;
      view = rest;
    }
    if (waiting(game.phase)) view = { ...view, readySeats: attendance(session) };
    return { game: view, revision: boardRevision(session), seat, ...(seat === 0 && token && { invite: inviteFor(token) }), ...(claim && { token }) };
  }

  // A linked seat can only come from the server's authenticated account
  // resolver. Its digest never travels in an HTTP header or request body.
  return async (path, data, authorization, linkedSeat, preparedRoom) => {
    if (path === '/api/invitation') return invitationSummary(store, data.invite, now, handlers);
    const joinRoom = path === '/api/join' ? preparedRoom ?? await invitedRoom(store, data.invite) : undefined;
    let reserved, existing;
    if (authorization?.startsWith('Claim ') && ['/api/create', '/api/join', '/api/state'].includes(path)) {
      reserved = receiptToken(authorization);
      existing = await store.seat(seatKey(reserved));
      if (existing) {
        const { game, seat, room } = existing;
        if (path !== '/api/state' && (game.managers[seat].name !== handle(data.name)
          || (path === '/api/create' ? seat !== 0 : seat === 0 || joinRoom !== room))) {
          throw stale();
        }
      } else if (path === '/api/state') throw new Problem(404, 'No seat found yet. Check again before rejoining.');
    }
    if (!existing && path === '/api/create') {
      if (!object(data.config)) throw new Problem(400, 'Choose game settings.');
      const name = handle(data.name);
      const game = await run(() => handlers.createGame(data.config, name));
      const token = reserved ?? secret();
      const room = roomKey(inviteFor(token));
      if (!await store.create(room, seatKey(token), game, probe)) {
        throw new Problem(503, 'All pilot rooms are in use.');
      }
      return state({ room, game, revision: 0, seat: 0 }, token, true);
    }
    if (!existing && path === '/api/join') {
      const room = joinRoom;
      const name = handle(data.name);
      const token = reserved ?? secret();
      // Two simultaneous joins can claim different seats. Re-read winners
      // before assigning the next seat or reporting a full or closed room.
      for (let attempt = 0; attempt < 32; attempt++) {
        const snapshot = await store.invitation(room);
        if (!snapshot) throw new Problem(404, 'This invitation is unavailable.');
        const { game, revision } = snapshot;
        if (game.phase !== 'lobby') throw new Problem(409, 'This game has already started.');
        const seat = game.managers.findIndex(m => m.bot);
        if (seat < 0) throw new Problem(409, 'This room is full.');
        if (game.managers.some(m => !m.bot && handle(m.name).toLowerCase() === name.toLowerCase())) {
          throw new Problem(409, 'That name is taken. Choose a different name.');
        }
        const joined = await run(() => handlers.joinGame(game, name));
        if (joined.managers[seat]?.bot !== false || joined.managers[seat].name !== name) {
          throw Error('Unexpected seat allocation.');
        }
        if (await store.save(room, revision, joined, { hash: seatKey(token), seat })) {
          return state({ room, game: joined, revision: revision + 1, seat }, token, true);
        }
      }
      throw stale();
    }
    const token = reserved ?? /^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
    const hash = linkedSeat ? await linkedSeat() : token && seatKey(token);
    const read = async () => {
      const session = hash && await store.seat(hash);
      if (!session) throw linkedSeat ? denied() : unavailable();
      return session;
    };
    const authorize = async () => {
      if (linkedSeat && await linkedSeat() !== hash) throw denied();
    };
    let session = existing ?? await read();
    // Only save the canonical game, never a seat-specific view. If another
    // request won this clock tick, a read reloads the winner and an act is stale.
    async function expire() {
      let changed = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        const next = handlers.expireDraft?.(session.game) ?? await handlers.settleWaivers?.(session.game)
          ?? await handlers.resolveSchedule?.(session.game);
        if (!next) return changed;
        await authorize();
        if (await store.save(session.room, session.revision, await run(() => next))) {
          session = { ...session, game: next, revision: session.revision + 1 };
          return true;
        }
        // A concurrent action or the waiver worker may already have resolved the turn.
        changed = true;
        session = await read();
      }
      throw stale();
    }
    if (path === '/api/act') {
      for (let attempt = 0; ; attempt++) {
        const { game, room, seat, revision } = session;
        if (await expire()) throw stale();
        if (!Number.isSafeInteger(data.revision) || !object(data.action)) throw new Problem(400, 'Choose a valid action and revision.');
        if (data.revision !== boardRevision(session)) throw stale();
        const requireReady = () => {
          const { type, readyOnly, confirmMissing } = data.action;
          if (readyOnly !== true || confirmMissing === true ||
              !(game.phase === 'lobby' && type === 'start' || game.phase === 'cut' && type === 'advance')) return;
          const ready = attendance(session);
          if (game.managers.some((_, id) => participant(game, id) && !ready.includes(id))) {
            throw new Problem(409, 'Some managers are not ready. Review attendance before starting.');
          }
        };
        requireReady();
        let next;
        try { next = await run(() => handlers.applyAction(game, seat, data.action)); }
        finally {
          // A slow feed may cross the pick deadline even on a rejected action.
          await authorize();
          if (await expire()) throw stale();
        }
        requireReady();
        if (data.action.type === 'queue') next.queueWrites = (game.queueWrites ?? 0) + 1;
        if (await store.save(room, revision, next)) {
          session = { room, game: next, seat, revision: revision + 1 };
          if (game.phase !== next.phase) attendance(session);
          break;
        }
        // An intervening private edit is invisible to the board. Re-evaluate
        // permissions, queue priority, eligibility and deadlines on the winner.
        if (attempt >= 4) throw stale();
        session = await read();
        if (session.revision <= revision || boardRevision(session) !== data.revision) throw stale();
      }
    } else if (path !== '/api/state' && !existing) throw new Problem(404, 'Not found.');

    const update = path === '/api/state' && checkIn(data);
    await expire();
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await state(session, token, !!reserved, path === '/api/state' ? data.poolVersion : undefined);
      if (await expire()) continue;
      // A session can end while the NFL feed is loading.
      await authorize();
      if (linkedSeat && session.seat === 0 && session.game.phase === 'lobby') {
        result.invite = accountInvite(session.room, hash);
      }
      if (update && waiting(session.game.phase)) {
        result.game.readySeats = attendance(session, update);
      }
      return result;
    }
    throw stale();
  };
}

// A private, disposable startup probe exercises the actual persistence adapter
// without contacting a sports provider or reading any user room.
export async function verifyStore(store, reopen = async () => store) {
  const fake = {
    createGame: (_, name) => ({ phase: 'lobby', managers: [{ name, bot: false }, { bot: true }] }),
    joinGame: (game, name) => ({ ...game, managers: [game.managers[0], { name, bot: false }] }),
    applyAction: (game, seat) => ({ ...game, accepted: seat }),
    viewGame: game => game,
  };
  const send = dispatcher(store, fake, true);
  const host = await send('/api/create', { config: {}, name: 'Probe' });
  try {
    const guest = await send('/api/join', { invite: host.invite, name: 'Reader' });
    const action = { revision: 1, action: { type: 'test' } };
    const race = await Promise.allSettled([host, guest].map(m => send('/api/act', action, 'Bearer ' + m.token)));
    const won = race.filter(r => r.status === 'fulfilled');
    const lost = race.filter(r => r.status === 'rejected' && r.reason?.status === 409);
    if (won.length !== 1 || lost.length !== 1) throw Error('Push write conflict check failed.');
    const read = dispatcher(await reopen(), fake, true);
    const first = await read('/api/state', {}, 'Bearer ' + host.token);
    const second = await read('/api/state', {}, 'Bearer ' + guest.token);
    if (first.invite !== host.invite || second.invite || first.seat !== 0 || second.seat !== 1 ||
      first.revision !== 2 || second.revision !== 2 || first.game.accepted !== won[0].value.seat ||
      second.game.accepted !== first.game.accepted || second.game.managers[1].name !== 'Reader') {
      throw Error('Push persistence check failed.');
    }
  } finally {
    await store.discardProbe(roomKey(host.invite));
  }
}

function providerStatus(handlers, now) {
  let expires = 0, pending, value = { ready: false };
  // Only explicit status requests can trigger a fetch. Coalesce concurrent
  // calls, and let health probes report the last recent observation.
  return async refresh => {
    if (now() < expires) return value;
    if (!refresh) return { ready: false, stale: true };
    if (!pending) {
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(() => resolve({ ready: false }), 8000); });
      const request = Promise.resolve().then(() => handlers.status()).catch(() => ({ ready: false }));
      pending = Promise.race([request, timeout]).then(result => {
        value = result ?? { ready: false };
        expires = now() + 30_000;
        return value;
      }).finally(() => {
        clearTimeout(timer);
        pending = undefined;
      });
    }
    return pending;
  };
}

const denied = () => new Problem(403, 'Sign in to My leagues and open this league again.');
function accountSeat(request, path, resolveSeat) {
  const link = request.headers['x-push-link'];
  const viewer = request.headers['x-howieszn-viewer'];
  if (link === undefined && viewer === undefined) return;
  if (typeof resolveSeat !== 'function' || !['/api/state', '/api/act'].includes(path) ||
      request.headers.authorization !== undefined ||
      typeof link !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(link) ||
      typeof viewer !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(viewer)) throw denied();
  return async () => {
    let hash;
    try { hash = await resolveSeat(link, viewer); }
    catch { throw denied(); }
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw denied();
    return hash;
  };
}

export function createServer(options) {
  const handle = createPushHandler(options);
  return httpServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (req, res) => handle(req, res));
}

// Shared by the standalone pilot and the optional same-origin account host.
export function createPushHandler({
  store, handlers = live,
  origin = process.env.PUSH_ORIGIN || process.env.RENDER_EXTERNAL_URL,
  now = Date.now, probe = false, combined = false,
} = {}) {
  const expected = origin && new URL(origin).origin;
  const dispatch = dispatcher(store, handlers, probe, now);
  const provider = providerStatus(handlers, now);
  // Bound work without trusting forwarded identity headers or retaining addresses.
  let windowEnds = 0, calls = 0, creates = 0, joins = 0, previews = 0;
  function limit(path) {
    const time = now();
    if (time >= windowEnds) {
      windowEnds = time + 60_000;
      calls = creates = joins = previews = 0;
    }
    if (++calls > 6000 || (path === '/api/create' && ++creates > 24) || (path === '/api/join' && ++joins > 300)
        || (path === '/api/invitation' && ++previews > 300)) {
      throw new Problem(429, 'Too many requests. Try again in a minute.');
    }
  }

  return async (request, response, target = request.url, resolveSeat, prepareClaim) => {
    response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const path = target.split('?')[0];
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (path === '/healthz' || path === '/api/status') {
          const refresh = path === '/api/status';
          if (refresh) limit(path);
          const [ok, info] = await Promise.all([store.ping().then(() => true, () => false), provider(refresh)]);
          return reply(response, ok ? 200 : 503, {
            ok, commit: process.env.RENDER_GIT_COMMIT || 'local', database: ok ? 'ready' : 'unavailable', provider: info,
          });
        }
        const file = files.get(path);
        if (file) {
          let bytes = await readFile(new URL(file[0], import.meta.url));
          if (combined && file[0] === 'index.html') {
            bytes = bytes.toString('utf8').replace('<html ', '<html data-push-home ');
          }
          response.writeHead(200, { 'Content-Type': file[1] === 'font/woff2' ? file[1] : file[1] + '; charset=utf-8' });
          response.end(bytes);
          return;
        }
      }
      if (!routes.has(target)) throw new Problem(404, 'Not found.');
      if (request.method !== 'POST') throw new Problem(405, 'Use POST.');
      checkOrigin(request, expected);
      limit(path);
      const data = await readBody(request);
      const auth = request.headers.authorization;
      const viewer = request.headers['x-howieszn-viewer'];
      const creating = path === '/api/create';
      // The combined creator comes from My leagues. Legacy standalone tabs
      // still use /api/create, and invitees can continue joining as guests.
      if (combined && creating && request.url.startsWith('/push/api/') && viewer === undefined) throw denied();
      if (combined && (creating || path === '/api/join') && viewer !== undefined) {
        if (request.headers['x-push-link'] !== undefined || typeof prepareClaim !== 'function'
            || typeof viewer !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(viewer) || !auth?.startsWith('Claim ')) throw denied();
        const token = receiptToken(auth);
        const room = creating ? roomKey(inviteFor(token)) : await invitedRoom(store, data.invite);
        let claim;
        try { claim = await prepareClaim(viewer, seatKey(token), room); }
        catch (error) {
          if (error?.status === 409) throw new Problem(409, 'You already joined. Open this league in My leagues.');
          if ([401, 403].includes(error?.status)) throw denied();
          throw error;
        }
        const result = await dispatch(path, creating ? { ...data, name: claim.username } : data, auth, undefined, room);
        // Finish the account write even when the browser closes during setup.
        // If it fails, preserve the committed seat so the client can retry.
        try {
          result.linkId = await claim.save();
          // Only older tabs still require a bearer after successful linking.
          if (data.accountSession === true) delete result.token;
          if (creating && result.game.phase === 'lobby') result.invite = accountInvite(room, seatKey(token));
        } catch (error) {
          // The Push seat was already committed. Retain its pending receipt
          // for a retry, but do not send private data after sign-out.
          if ([401, 403].includes(error?.status)) throw new Problem(401, 'Sign in again to finish saving your league.');
          result.linkPending = true;
        }
        return reply(response, 200, result);
      }
      const linkedSeat = combined ? accountSeat(request, path, resolveSeat) : undefined;
      reply(response, 200, await dispatch(path, data, auth, linkedSeat));
    } catch (error) {
      request.resume();
      if (error instanceof Problem) reply(response, error.status, { error: error.message });
      else if (error?.code === 'ENOENT') reply(response, 404, { error: 'Not found.' });
      else reply(response, 503, { error: 'League unavailable. Refresh to check the latest changes.' });
    }
  };
}

// The periodic pass processes claims even if nobody has the league open.
// The dispatcher also catches up after a restart, sleep, or provider outage.
// A losing writer never retries a payout against an obsolete snapshot.
export async function settleDueRooms(store, handlers = live, now = Date.now) {
  let saved = 0;
  for (const { room, game, revision } of await store.waiverRooms(now())) {
    try {
      const next = await handlers.settleWaivers(game);
      if (next && await store.save(room, revision, next)) saved++;
    } catch {
      console.error('A waiver run will retry on the next pass.');
    }
  }
  return saved;
}

export function startWaiverWorker(store, handlers = live) {
  let running;
  const tick = () => {
    running ??= settleDueRooms(store, handlers)
      .catch(() => console.error('Could not check for due waiver claims. Retrying shortly.'))
      .finally(() => { running = undefined; });
  };
  const timer = setInterval(tick, 30_000);
  timer.unref();
  tick();
  return async () => { clearInterval(timer); await running; };
}

if (import.meta.main) {
  let store;
  try {
    store = await openStore(process.env.DATABASE_URL);
    await verifyStore(store);
    const server = createServer({ store });
    server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
    console.log('Push database check passed. Private league service starting.');
    // Run privately while Week 17 entries are possible. Provider latency must
    // never keep returning managers from accessing their saved league.
    if (process.env.RENDER_SERVICE_ID && Date.now() < Date.UTC(2027, 0, 1, 1, 15)) {
      import('./verify-draft.mjs')
        .then(({verifyDraft})=>verifyDraft({createServer, roomKey, cleanup:store, url:process.env.DATABASE_URL}))
        .then(()=>console.log('Push readiness passed. Two seats, NFL draft, lineup, HTTP restart, PostgreSQL reconnection, seat recovery and cleanup.'))
        .catch(error=>console.warn(/^Pilot readiness check failed at [a-z]+$/.test(error?.message)
          ? error.message : 'Push readiness check unavailable.'));
    }
    const stopWaivers = startWaiverWorker(store);
    const shutdown = () => server.close(async () => { await stopWaivers(); await store.close(); });
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch {
    console.error('Push startup failed. Verify the dedicated pilot database and server settings.');
    await store?.close();
    process.exitCode = 1;
  }
}
