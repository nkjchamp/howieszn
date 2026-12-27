import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { createGame, joinGame, applyAction } from './game.mjs';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/field.mjs', ['field.mjs', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
]);
const routes = new Set(['/api/create', '/api/join', '/api/state', '/api/act']);
const maxBody = 16 * 1024;
const maxRooms = 64;
const lifetime = 24 * 60 * 60 * 1000;
const secret = () => randomBytes(32).toString('base64url');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function reply(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function checkOrigin(request, expected) {
  const { host, origin } = request.headers;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  const target = expected || (local ? 'http://' : 'https://') + host;
  if (!host || !origin || origin !== target || (request.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') {
    throw new Problem(403, 'Open this rehearsal in its own browser tab.');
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

function run(operation) {
  let game;
  try { game = operation(); }
  catch (error) { throw new Problem(400, error.message || 'Invalid game request.'); }
  if (Buffer.byteLength(JSON.stringify(game)) > 1024 * 1024) throw new Problem(413, 'Room size limit reached.');
  return game;
}

// Only game data is public within a room. Keep credentials out of the game,
// expiry out of the revision, and the whole write synchronous after body parsing.
function rooms(now) {
  const invitations = new Map();
  const sessions = new Map();
  function expire(time) {
    for (const [invite, room] of invitations) {
      if (room.expires > time) continue;
      invitations.delete(invite);
      for (const token of room.tokens) sessions.delete(token);
    }
  }

  function state(room, seat, time) {
    room.expires = time + lifetime;
    return { game: room.game, revision: room.revision, seat, ...(seat === 0 && { invite: room.invite }) };
  }

  function claim(room, time) {
    const token = secret();
    const seat = room.tokens.length;
    room.tokens.push(token);
    sessions.set(token, { room, seat });
    return { ...state(room, seat, time), token };
  }

  return (path, data, authorization) => {
    const time = now();
    expire(time);
    if (path === '/api/create') {
      if (invitations.size >= maxRooms) throw new Problem(503, 'All rehearsal rooms are in use. Try again later.');
      if (!object(data.config)) throw new Problem(400, 'Choose game settings.');
      const name = handle(data.name);
      const game = run(() => createGame(data.config, name));
      const room = { invite: secret(), game, revision: 0, tokens: [], expires: 0 };
      invitations.set(room.invite, room);
      return claim(room, time);
    }
    if (path === '/api/join') {
      const room = invitations.get(data.invite);
      if (!room) throw new Problem(404, 'This invitation has expired or is unavailable.');
      const { game, tokens } = room;
      if (game.phase !== 'lobby') throw new Problem(409, 'This game has already started.');
      if (tokens.length >= game.managers.length) throw new Problem(409, 'This room is full.');
      const name = handle(data.name);
      if (game.managers.slice(0, tokens.length).some(m => handle(m.name).toLowerCase() === name.toLowerCase())) {
        throw new Problem(409, 'That name is taken. Choose a different name.');
      }
      room.game = run(() => joinGame(game, name));
      room.revision++;
      return claim(room, time);
    }
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
    const session = sessions.get(token);
    if (!session) throw new Problem(404, 'This session has expired or is unavailable.');
    const { room, seat } = session;
    if (path === '/api/act') {
      if (!Number.isSafeInteger(data.revision) || !object(data.action)) throw new Problem(400, 'Choose a valid action and revision.');
      if (data.revision !== room.revision) throw new Problem(409, 'The room changed. Refresh and try again.');
      room.game = run(() => applyAction(room.game, seat, data.action));
      room.revision++;
    }
    return state(room, seat, time);
  };
}

export function createServer({
  origin = process.env.PUSH_ORIGIN || process.env.RENDER_EXTERNAL_URL,
  now = Date.now,
} = {}) {
  const expected = origin && new URL(origin).origin;
  const dispatch = rooms(now);
  // A small, temporary, single-process rehearsal. Bound total work without
  // retaining client addresses or trusting proxy-supplied identity headers.
  let windowEnds = 0, calls = 0, creates = 0, joins = 0;
  function limit(path) {
    const time = now();
    if (time >= windowEnds) {
      windowEnds = time + 60_000;
      calls = creates = joins = 0;
    }
    if (++calls > 6000 || (path === '/api/create' && ++creates > 24) || (path === '/api/join' && ++joins > 300)) {
      throw new Problem(429, 'Too many requests. Try again in a minute.');
    }
  }

  return httpServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (request, response) => {
    response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const path = request.url.split('?')[0];
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (path === '/healthz') {
          return reply(response, 200, { ok: true, commit: process.env.RENDER_GIT_COMMIT || 'local' });
        }
        const file = files.get(path);
        if (file) {
          const bytes = await readFile(new URL(file[0], import.meta.url));
          response.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' });
          response.end(bytes);
          return;
        }
      }
      if (!routes.has(request.url)) throw new Problem(404, 'Not found.');
      if (request.method !== 'POST') throw new Problem(405, 'Use POST.');
      checkOrigin(request, expected);
      limit(path);
      const data = await readBody(request);
      reply(response, 200, dispatch(path, data, request.headers.authorization));
    } catch (error) {
      request.resume();
      if (error instanceof Problem) reply(response, error.status, { error: error.message });
      else if (error.code === 'ENOENT') reply(response, 404, { error: 'Not found.' });
      else reply(response, 500, { error: 'Rehearsal unavailable. Try again.' });
    }
  });
}

if (import.meta.main) createServer().listen(Number(process.env.PORT || 3000), '0.0.0.0');
