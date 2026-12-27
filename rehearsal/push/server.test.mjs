import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createServer } from './server.mjs';

const config = { count: 7, advance: 4, week: 17 };
const origin = 'https://push.example';
const start = revision => ({ revision, action: { type: 'start' } });

async function setup(t) {
  let now = Date.UTC(2026, 11, 29);
  const server = createServer({ origin, now: () => now });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(base + path);
  async function post(path, body = {}, token, status = 200, extra = {}) {
    const response = await fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }), ...extra },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    if (status !== 200) {
      assert.deepEqual(Object.keys(data), ['error']);
      assert.equal(typeof data.error, 'string');
    }
    return data;
  }
  return { get, post, advance: ms => { now += ms; } };
}

test('lobby membership, separate credentials, host control and stale action retries', async t => {
  const { post } = await setup(t);
  const host = await post('create', { config, name: ' Coach   One ' });
  assert.equal(host.seat, 0);
  assert.equal(host.revision, 0);
  assert.equal(host.game.managers[0].name, 'Coach One');
  assert.equal(host.game.managers.length, 7);
  assert.equal(host.game.phase, 'lobby');
  assert.match(host.invite, /^[\w-]{43}$/);
  assert.match(host.token, /^[\w-]{43}$/);
  assert.notEqual(host.token, host.invite);
  const join = name => ({ invite: host.invite, name });
  await post('join', join('coach one'), null, 409);
  await post('join', join(' '), null, 400);
  await post('join', join('BOT 7'), null, 400);
  await post('join', join('X'.repeat(33)), null, 400);
  const guest = await post('join', join('Visitor One'));
  assert.equal(guest.seat, 1);
  assert.equal(guest.revision, 1);
  assert.equal(guest.game.managers[1].name, 'Visitor One');
  assert.notEqual(guest.token, host.token);
  assert.ok(!JSON.stringify(guest).includes(host.token));
  assert.ok(!JSON.stringify(guest).includes(host.invite));
  assert.ok(!('invite' in guest));
  await post('join', join('visitor  ONE'), null, 409);
  await post('act', start(host.revision), host.token, 409);
  await post('act', { ...start(1), seat: 0 }, guest.token, 400);
  const latest = await post('state', {}, host.token);
  assert.equal(latest.invite, host.invite);
  assert.equal(latest.revision, 1);
  assert.ok(!('token' in latest));
  assert.ok(!JSON.stringify(latest).includes(guest.token));
  const running = await post('act', start(1), host.token);
  assert.equal(running.revision, 2);
  assert.notEqual(running.game.phase, 'lobby');
  assert.ok(!('token' in running));
  await post('act', start(1), host.token, 409);
  await post('join', join('Too Late'), null, 409);
  const seen = await post('state', {}, guest.token);
  assert.deepEqual(seen, { game: running.game, revision: 2, seat: 1 });
  const pick = revision => ({ revision, action: { type: 'auto' } });
  await post('act', pick(2), guest.token, 400);
  const next = await post('act', pick(2), host.token);
  assert.equal(next.game.picks[0].seat, 0);
  await post('act', pick(2), guest.token, 409);
  const picked = await post('act', pick(3), guest.token);
  assert.equal(picked.game.picks[1].seat, 1);
  assert.equal(picked.revision, 4);
  assert.deepEqual((await post('state', {}, host.token)).game, picked.game);
});

test('invitations never authorize reads, tokens cannot join, rooms are isolated and expire independently', async t => {
  const { post, advance } = await setup(t);
  const first = await post('create', { config, name: 'Host One' });
  const second = await post('create', { config, name: 'Host Two' });
  assert.notEqual(first.invite, second.invite);
  await post('state', { token: first.token }, null, 404);
  await post('state', {}, first.invite, 404);
  await post('join', { invite: first.token, name: 'Guest' }, null, 404);
  await post('act', start(0), 'x'.repeat(43), 404);
  await post('act', { ...start(0), invite: first.invite }, second.token);
  const hour = 3600_000;
  advance(23 * hour);
  assert.equal((await post('state', { invite: second.invite }, first.token)).game.phase, 'lobby');
  advance(2 * hour);
  await post('state', {}, second.token, 404);
  await post('join', { invite: second.invite, name: 'Guest' }, null, 404);
  assert.equal((await post('state', {}, first.token)).revision, 0);
});

test('the final seat can be claimed only once', async t => {
  const { post } = await setup(t);
  const host = await post('create', { config, name: 'Coach' });
  for (let seat = 1; seat < config.count; seat++) {
    const entry = await post('join', { invite: host.invite, name: 'Guest ' + seat });
    assert.equal(entry.seat, seat);
  }
  await post('join', { invite: host.invite, name: 'Extra' }, null, 409);
  assert.equal((await post('state', {}, host.token)).revision, config.count - 1);
});

test('restricts public routes, origin, JSON, body size and creation rate', async t => {
  const { get, post, advance } = await setup(t);
  const health = await get('/healthz');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, commit: process.env.RENDER_GIT_COMMIT || 'local' });
  for (const path of ['/', '/index.html', '/app.mjs', '/style.css', '/field.mjs']) {
    const page = await get(path);
    assert.equal(page.status, 200, path);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.doesNotMatch(page.headers.get('content-security-policy'), /unsafe-inline/);
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
    await page.arrayBuffer();
  }
  for (const path of ['/games', '/server.mjs', '/game.mjs', '/.env', '/package.json']) {
    assert.equal((await get(path)).status, 404, path);
  }
  assert.equal((await get('/api/state')).status, 405);
  const body = { config, name: 'Coach' };
  await post('create', body, null, 403, { origin: 'https://unrelated.example' });
  await post('create', body, null, 403, { origin: '' });
  await post('create', body, null, 415, { 'content-type': 'text/plain' });
  await post('create', '{', null, 400);
  await post('create', { ...body, padding: 'X'.repeat(17000) }, null, 413);
  advance(60_000);
  for (let i = 0; i < 24; i++) await post('create', {}, null, 400);
  await post('create', body, null, 429);
  advance(60_000);
  await post('create', body);
});
