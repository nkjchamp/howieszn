import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createPushHome } from './home.mjs';

test('the combined host serves the bracket, Players and practice modules without league data', async t => {
  const push = createPushHome({}, {});
  const app = createServer(async (req, res) => {
    if (!await push.serve(req, res, req.url)) res.writeHead(404).end();
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const origin = 'http://127.0.0.1:' + app.address().port;
  for (const [path, type, expected] of [
    ['/push', 'text/html', 'href="/classic-bracket.css"'],
    ['/leagueJump.mjs', 'text/javascript', 'function openSwitcher'],
    ['/leagueJump.css', 'text/css', 'dialog.hz-jump'],
    ['/bracket-view.mjs', 'text/javascript', 'function renderBracket'],
    ['/bracket.mjs', 'text/javascript', 'function playoffBracket'],
    ['/classic-bracket.css', 'text/css', '.bt-board'],
    ['/practice.mjs', 'text/javascript', 'function openPractice'],
    ['/practice.css', 'text/css', '.practice'],
    ['/players.mjs', 'text/javascript', 'function createPlayers'],
    ['/players.css', 'text/css', '.market'],
    ['/waivers.mjs', 'text/javascript', 'function market'],
    ['/packages/domain/src/draft-time.mjs', 'text/javascript', 'function clockEnd'],
    ['/packages/domain/src/acquisition.mjs', 'text/javascript', 'function normalizeWaivers'],
  ]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').startsWith(type));
    assert.ok((await response.text()).includes(expected), path);
  }
  assert.equal((await fetch(origin + '/game.mjs')).status, 404);
});

test('account creation uses the verified username with no nickname and ignores a submitted alias on retry', async t => {
  let saved;
  const store = {
    async create(room, hash, game) {
      assert.equal(saved, undefined);
      saved = { room, hash, game, seat: 0, revision: 0 };
      return true;
    },
    async seat(hash) { return saved?.hash === hash ? saved : null; },
  };
  const push = createPushHome(store, {
    createGame: (config, name) => ({ phase: 'lobby', label: config.label, managers: [{ name, bot: false }] }),
    viewGame: game => game,
  });
  const prepareClaim = async viewer => {
    if (viewer === 'expiredDuringSave') return { username: 'coach_23', save: async () => {
      throw Object.assign(new Error(), { status: 403 });
    } };
    if (viewer !== 'creator') throw Object.assign(new Error(), { status: 403 });
    return { username: 'coach_23', save: async () => 'verified-link' };
  };
  const app = createServer((req, res) => push.serve(req, res, req.url, undefined, prepareClaim));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const origin = 'http://127.0.0.1:' + app.address().port;
  const authorization = 'Claim ' + randomBytes(32).toString('base64url');
  const create = (viewer, name) => fetch(origin + '/push/api/create', {
    method: 'POST', body: JSON.stringify({ name, config: { label: 'Sunday' }, accountSession: true }),
    headers: { 'Content-Type': 'application/json', Origin: origin, authorization,
      ...(viewer && { 'X-Howieszn-Viewer': viewer }) },
  });
  assert.equal((await create(undefined, 'Guest')).status, 403);
  assert.equal((await create('expired', 'Wrong user')).status, 403);
  assert.equal(saved, undefined);
  const interrupted = await create('expiredDuringSave');
  assert.equal(interrupted.status, 401);
  assert.deepEqual(Object.keys(await interrupted.json()), ['error']);
  let firstInvite;
  for (const name of [undefined, 'Old alias']) {
    const response = await create('creator', name);
    assert.equal(response.status, 200);
    const { game, linkId, invite, token } = await response.json();
    assert.equal(token, undefined);
    assert.match(invite, /^[\w-]{43}$/);
    firstInvite ??= invite;
    assert.equal(invite, firstInvite);
    assert.equal(game.managers[0].name, 'coach_23');
    assert.equal(game.label, 'Sunday');
    assert.equal(linkId, 'verified-link');
  }
});

test('an open pilot tab keeps its draft across the account rollout and ordinary football joins stay separate', async t => {
  const seats = new Map();
  let current;
  const store = {
    async create(room, hash, game) {
      current = { room, game, revision: 0 };
      seats.set(hash, 0);
      return true;
    },
    async seat(hash) { return seats.has(hash) && { ...current, seat: seats.get(hash) }; },
    async invitation(room) { return current.room === room && current; },
    async commissionerSeats() { return [{ room: current.room, hash: seats.keys().next().value }]; },
    async save(room, revision, game, claim) {
      assert.equal(room, current.room);
      assert.equal(revision, current.revision);
      current = { room, revision: revision + 1, game };
      if (claim) seats.set(claim.hash, claim.seat);
      return true;
    },
  };
  const handlers = {
    createGame: (_, name) => ({ phase: 'lobby', managers: [{ name }, { bot: true }] }),
    joinGame: (g, name) => ({ ...g, managers: [g.managers[0], {name, bot: false}] }),
    applyAction: g => ({ ...g, phase: 'draft' }),
    viewGame: g => g,
  };
  const push = createPushHome(store, handlers);
  const app = createServer(async (req, res) => {
    if (!await push.serve(req, res, req.url.split('?')[0])) res.end('football');
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const origin = 'http://127.0.0.1:' + app.address().port;
  const legacy = await fetch(origin + '/?create=1', { redirect: 'manual' });
  assert.equal(legacy.status, 302);
  assert.equal(legacy.headers.get('location'), '/push?create=1');
  assert.match(await (await fetch(origin + '/push?create=1')).text(), /data-push-home/);
  const editor = await fetch(origin + '/score-editor.mjs');
  assert.match(editor.headers.get('content-type'), /javascript/);
  assert.match(await editor.text(), /Scoring settings/);
  assert.equal(await (await fetch(origin + '/scoring.mjs')).text(), 'football');
  assert.equal(await (await fetch(origin + '/')).text(), 'football');
  assert.equal(await (await fetch(origin + '/?league=other')).text(), 'football');
  const send = async (path, body, auth) => {
    const response = await fetch(origin + path, { method:'POST', body:JSON.stringify(body),
      headers: { 'Content-Type':'application/json', Origin:origin, Authorization:auth } });
    assert.equal(response.status, 200);
    return response.json();
  };
  const claim = () => 'Claim ' + randomBytes(32).toString('base64url');
  const host = await send('/api/create', { name: 'Host', config: {} }, claim());
  const visitor = await send('/api/join', { name: 'Guest', invite: host.invite }, claim());
  assert.equal(visitor.seat, 1);
  await send('/api/act', { revision: 1, action: {type:'start'} }, 'Bearer ' + host.token);
  for (const endpoint of ['/api/state', '/push/api/state']) {
    const result = await send(endpoint, {}, 'Bearer ' + visitor.token);
    assert.equal(result.game.phase, 'draft');
    assert.equal(result.seat, 1);
  }
  assert.equal(await (await fetch(origin + '/api/join')).text(), 'football');
});
