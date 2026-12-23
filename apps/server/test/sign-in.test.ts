import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { WebSocket } from 'ws';
import { createServer } from '../src/server.ts';
import type { LeagueEnvelope } from '../src/store.ts';

const Origin = 'https://preview.example.test';
const html = { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
const appShell = '<title>Private league app</title>';

async function fixture(t: TestContext) {
  const staticDir = await mkdtemp(join(tmpdir(), 'howieszn-sign-in-'));
  t.after(() => rm(staticDir, { recursive: true, force: true }));
  await writeFile(join(staticDir, 'index.html'), appShell);
  const username = 'preview';
  const password = randomBytes(32).toString('base64url') + '+&= /';
  let now = 1_800_000_000_000;
  const app = createServer({
    dbPath: ':memory:', host: '127.0.0.1', port: 0, now: () => now,
    preview: { username, password, allowedOrigins: [Origin], staticDir },
  });
  t.after(() => app.close());
  const { port } = await app.listen();
  const base = `http://127.0.0.1:${port}`;
  const basic = { Authorization: 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64') };
  const get = (path: string, headers: Record<string, string> = {}) => fetch(base + path, { headers });
  const post = (path: string, Cookie: string, body: unknown) => fetch(base + path, {
    method: 'POST', headers: { Cookie, Origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  function submit(origin: string | null, suppliedPassword = password, { action = '/sign-in', contentType = 'application/x-www-form-urlencoded' } = {}) {
    return fetch(base + action, {
      method: 'POST', redirect: 'manual',
      headers: { ...html, 'Content-Type': contentType, ...(origin ? { Origin: origin } : {}) },
      body: new URLSearchParams({ username, password: suppliedPassword }),
    });
  }
  async function signIn() {
    const result = await submit(Origin);
    assert.equal(result.status, 303);
    assert.equal(result.headers.get('location'), '/');
    const cookie = result.headers.get('set-cookie');
    assert.ok(cookie);
    for (const attribute of [/;\s*HttpOnly\b/i, /;\s*Secure\b/i, /;\s*SameSite=Lax\b/i, /;\s*Max-Age=604800\b/i]) {
      assert.match(cookie, attribute);
    }
    assert.ok(!cookie.includes(password));
    return cookie.split(';')[0];
  }
  async function connect(Cookie: string) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/events?since=0`, { headers: { Origin, Cookie } });
    const [data] = await once(socket, 'message', { signal: AbortSignal.timeout(4000) });
    const snapshot = JSON.parse(String(data));
    assert.equal(snapshot.type, 'snapshot');
    assert.equal(snapshot.viewerId, 'alex');
    return socket;
  }
  return { get, post, submit, signIn, connect, basic, password, advance: (ms: number) => { now += ms; } };
}

test('HTML navigation opens the sign-in form without a Basic prompt while APIs and app assets remain private', async t => {
  const { get, password, basic } = await fixture(t);
  for (const path of ['/', '/index.html', '/sign-in']) {
    const response = await get(path, html);
    assert.equal(response.status, 200);
    assert.equal(response.headers.has('www-authenticate'), false);
    assert.match(response.headers.get('content-type')!, /text\/html/);
    assert.match(response.headers.get('cache-control')!, /no-store/);
    const page = await response.text();
    assert.match(page, /<form\b[^>]*action=["']\/sign-in["']/i);
    assert.match(page, /<input\b[^>]*name=["']username["']/i);
    assert.match(page, /<input\b[^>]*name=["']password["']/i);
    assert.ok(!page.includes(password) && !page.includes(appShell) && !page.includes('Fourth & Friends'));
  }
  // The direct link also works when the embedded browser omits an HTML Accept header.
  assert.match(await (await get('/sign-in')).text(), /<form\b/i);
  assert.match(await (await get('/?from=mobile', { 'Sec-Fetch-Dest': 'document' })).text(), /<form\b/i);
  for (const path of ['/', '/index.html', '/api/league', '/api/managers', '/assets/app.js']) {
    const response = await get(path, path.startsWith('/api/') ? html : {});
    assert.equal(response.status, 401);
  }
  assert.equal(await (await get('/', { ...html, ...basic })).text(), appShell);
  assert.equal((await get('/api/league', basic)).status, 200);
});

test('sign-in rejects missing or foreign origins and reports bad credentials without echoing them', async t => {
  const { submit, password } = await fixture(t);
  for (const origin of [null, Origin + '.other.example', 'null']) {
    const denied = await submit(origin);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.has('set-cookie'), false);
  }
  const unsupported = await submit(Origin, password, { contentType: 'text/plain' });
  assert.ok(unsupported.status === 415 || unsupported.status === 400);
  assert.equal(unsupported.headers.has('set-cookie'), false);
  const wrong = randomBytes(32).toString('base64url');
  const response = await submit(Origin, wrong);
  assert.equal(response.status, 401);
  assert.match(response.headers.get('content-type')!, /text\/html/);
  assert.equal(response.headers.has('www-authenticate'), false);
  assert.equal(response.headers.has('set-cookie'), false);
  const body = await response.text();
  assert.match(body, /<form\b/i);
  assert.ok(!body.includes(wrong) && !body.includes(password) && !body.includes(appShell));
});

test('practice links retain their destination through sign-in and serve the protected app without requiring HTML Accept', async t => {
  const { get, post, submit, password, basic } = await fixture(t);
  const action = '/sign-in?next=practice';
  const form = /<form\b[^>]*action="\/sign-in\?next=practice"/i;
  for (const response of [await get('/practice'), await get('/practice?next=https://other.example', html)]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.has('www-authenticate'), false);
    assert.match(response.headers.get('cache-control')!, /no-store/);
    const page = await response.text();
    assert.match(page, form);
    assert.ok(!page.includes(appShell) && !page.includes('other.example'));
  }
  const wrong = randomBytes(16).toString('hex');
  const failed = await submit(Origin, wrong, { action });
  assert.equal(failed.status, 401);
  assert.equal(failed.headers.has('set-cookie'), false);
  const retry = await failed.text();
  assert.match(retry, form);
  assert.ok(!retry.includes(wrong) && !retry.includes(password));
  const signedIn = await submit(Origin, password, { action });
  assert.equal(signedIn.status, 303);
  assert.equal(signedIn.headers.get('location'), '/practice');
  const Cookie = signedIn.headers.get('set-cookie')!.split(';')[0];
  assert.equal(await (await get('/practice', { Cookie })).text(), appShell);
  assert.equal(await (await get('/practice?from=mobile', { ...basic, Accept: '*/*' })).text(), appShell);
  const invite = await post('/api/managers/invite', Cookie, { managerId: 'jordan' });
  const { token } = await invite.json() as { token: string };
  const joined = await post('/api/join', '', { token });
  assert.equal(joined.headers.get('X-Howieszn-Welcome'), '1');
  const manager = { Cookie: joined.headers.get('set-cookie')!.split(';')[0] };
  assert.equal(await (await get('/practice', manager)).text(), appShell);
  assert.equal((await (await get('/api/league', manager)).json() as LeagueEnvelope).viewerId, 'jordan');
});

test('practice sign-in requires the preview origin and accepts only the fixed practice action', async t => {
  const { submit, password } = await fixture(t);
  for (const origin of [null, 'https://other.example']) {
    const denied = await submit(origin, password, { action: '/sign-in?next=practice' });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.has('set-cookie'), false);
    assert.equal(denied.headers.has('location'), false);
  }
  for (const action of ['/sign-in?next=https://other.example', '/sign-in?next=practice&next=//other.example']) {
    const denied = await submit(Origin, password, { action });
    assert.ok(denied.status >= 400);
    assert.equal(denied.headers.has('set-cookie'), false);
    assert.equal(denied.headers.has('location'), false);
  }
});

for (const path of ['/matchups/1/8', '/matchups/4/1', '/matchups/scores/3', '/draft', '/teams', '/matchups', '/matchups/scores', '/matchups/nfl', '/setup/timing', '/setup', '/setup/rosters', '/setup/order', '/setup/scoring', '/updates', '/how-to-play']) {
  test(path + ' is protected and returns to the right page after sign-in', async t => {
    const { get, submit, password } = await fixture(t);
    const action = '/sign-in?next=' + path.slice(1);
    const form = await (await get(path + '?next=https://other.example')).text();
    assert.ok(form.includes('action="' + action + '"'));
    assert.ok(!form.includes(appShell) && !form.includes('other.example'));
    const rejected = await submit(Origin, 'wrong', { action });
    assert.equal(rejected.status, 401);
    assert.ok((await rejected.text()).includes('action="' + action + '"'));
    for (const invalid of [action + '&next=practice', action + '%2Fanything']) {
      const result = await submit(Origin, password, { action: invalid });
      assert.ok(result.status >= 400);
      assert.ok(!result.headers.has('location') && !result.headers.has('set-cookie'));
    }
    const accepted = await submit(Origin, password, { action });
    assert.equal(accepted.status, 303);
    assert.equal(accepted.headers.has('X-Howieszn-Welcome'), false);
    assert.equal(accepted.headers.get('location'), path);
    const Cookie = accepted.headers.get('set-cookie')!.split(';')[0];
    assert.equal(await (await get(path, { Cookie })).text(), appShell);
  });
}

test('a commissioner session opens the app, manages invitations and writes as Alex without switching seats', async t => {
  const { get, post, signIn } = await fixture(t);
  const Cookie = await signIn();
  assert.equal(await (await get('/', { ...html, Cookie })).text(), appShell);
  const league = await (await get('/api/league', { Cookie })).json() as LeagueEnvelope;
  assert.ok('commissionerSession' in league && league.commissionerSession === true);
  assert.equal(league.viewerId, 'alex');
  assert.equal((await get('/api/managers', { Cookie })).status, 200);
  const invite = await post('/api/managers/invite', Cookie, { managerId: 'jordan' });
  assert.ok(invite.ok);
  const { token } = await invite.json() as { token: string };
  assert.equal((await post('/api/join', Cookie, { token })).status, 409);
  const write = await post('/api/commands', Cookie, {
    commandId: randomUUID(), expectedRevision: league.state.revision,
    command: { type: 'league.rename', name: 'Mobile test' },
  });
  assert.equal(write.status, 200);
  const saved = await write.json() as LeagueEnvelope;
  assert.equal(saved.state.name, 'Mobile test');
  assert.equal(saved.state.audit.at(-1)?.actorId, 'alex');
});

test('signing out revokes only the current commissioner browser and closes its socket', async t => {
  const { get, post, signIn, connect } = await fixture(t);
  const first = await signIn(), second = await signIn();
  assert.notEqual(first, second);
  const phone = await connect(first), laptop = await connect(second);
  const closed = once(phone, 'close', { signal: AbortSignal.timeout(4000) });
  const result = await post('/api/sign-out', first, {});
  assert.equal(result.status, 200);
  assert.match(result.headers.get('set-cookie')!, /Max-Age=0/);
  assert.equal((await closed)[0], 4001);
  assert.equal((await get('/api/league', { Cookie: first })).status, 401);
  assert.equal((await get('/api/league', { Cookie: second })).status, 200);
  assert.equal(laptop.readyState, WebSocket.OPEN);
});

test('the server rejects expired commissioner cookies at exactly seven days', async t => {
  const { get, signIn, advance } = await fixture(t);
  const Cookie = await signIn();
  advance(7 * 86_400_000 - 1);
  assert.equal((await get('/api/league', { Cookie })).status, 200);
  advance(1);
  const denied = await get('/api/league', { Cookie });
  assert.equal(denied.status, 401);
  assert.equal(Object.hasOwn(await denied.json() as object, 'state'), false);
});
