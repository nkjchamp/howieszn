import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createPushHome } from './home.mjs';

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
