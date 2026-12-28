import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(import.meta.dirname, '..');
const entry = resolve(root, 'scripts/preview.mjs');
const { Pool } = createRequire(resolve(root, 'apps/server/package.json'))('pg');
async function fixture() {
  const dir = await mkdtemp(resolve(tmpdir(), 'howieszn-preview-entry-'));
  const web = resolve(dir, 'web');
  await mkdir(web);
  await writeFile(resolve(web, 'index.html'), '<!doctype html><title>Protected fixture</title>');
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('PREVIEW_') || key.startsWith('RENDER_') || key.startsWith('PUSH_')) delete env[key];
  return { dir, env: { ...env, NODE_ENV: 'production', HOST: '127.0.0.1', DATABASE_URL: 'postgresql://fixture:unused@127.0.0.1:1/fixture', HOWIESZN_DB_SCHEMA: `preview_entry_${randomBytes(8).toString('hex')}`, HOWIESZN_DB_PATH: resolve(dir, 'legacy/league.sqlite'), PREVIEW_WEB_DIR: web, PREVIEW_USERNAME: 'preview' } };
}
async function freePort() {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
  child.kill('SIGTERM');
  try { await exited; } finally { clearTimeout(timer); }
}
async function launch(env, origin) {
  const child = spawn(process.execPath, [entry], { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = '';
  child.stderr.on('data', data => { errors += String(data); });
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error(`Preview exited before listening: ${errors}`);
      try { const response = await fetch(`${origin}/healthz`, { signal: AbortSignal.timeout(300) }); if (response.ok) return child; } catch { /* Startup is not ready yet. */ }
      await delay(25);
    }
    throw new Error('Protected preview did not become ready.');
  } catch (error) { await stop(child); throw error; }
}

test('the release log includes this preview, a device walkthrough and linked evidence', async () => {
  const log = await readFile(resolve(root, 'docs/product/CHANGELOG.md'), 'utf8');
  const recipe = await readFile(resolve(root, 'render.yaml'), 'utf8');
  const current = /key: HOWIESZN_RELEASE\s+value: "([^"]+)"/.exec(recipe)?.[1];
  const entries = log.split(/^## /m).slice(1);
  assert.ok(current && entries[0]?.startsWith(current + ' · '));
  const versions = new Set();
  for (const entry of entries) {
    const [heading, description, example, note] = entry.trim().split(/\r?\n\r?\n/);
    assert.match(heading, /^\d{4}-\d{2}-\d{2}\.\d+ · .+/);
    const version = heading.split(' · ')[0];
    assert.ok(!versions.has(version));
    versions.add(version);
    assert.ok(description);
    assert.match(example, /^\*\*Try it\*\* .+/);
    assert.match(note, /^\*\*Good to know\*\* .+/);
    for (const [, path] of entry.matchAll(/\]\((\.\.\/validation\/[^)]+)\)/g)) {
      assert.ok(existsSync(resolve(root, 'docs/product', path)), path);
    }
  }
});

test('hosted launcher rejects invalid configuration before connecting and never falls back to SQLite', async () => {
  const { dir, env } = await fixture();
  const password = randomBytes(32).toString('base64url');
  try {
    const cases = [
      [{ DATABASE_URL: '' }, /DATABASE_URL/],
      [{ PREVIEW_ORIGIN: 'https://preview.example' }, /PREVIEW_PASSWORD/],
      [{ PREVIEW_ORIGIN: 'https://preview.example', PREVIEW_PASSWORD: 'too-short' }, /PREVIEW_PASSWORD/],
      [{ PREVIEW_PASSWORD: password }, /PREVIEW_ORIGIN/],
      [{ PREVIEW_ORIGIN: 'http://preview.example', PREVIEW_PASSWORD: password }, /require HTTPS/],
      [{ PREVIEW_ORIGIN: 'https://preview.example', PREVIEW_PASSWORD: password, PREVIEW_WEB_DIR: resolve(dir, 'missing') }, /built application/],
      [{ DATABASE_URL: 'postgresql://fixture:do-not-log-this-value@[invalid/fixture', PREVIEW_ORIGIN: 'https://preview.example', PREVIEW_PASSWORD: password }, /valid PostgreSQL/],
    ];
    for (const [extra, message] of cases) {
      const result = spawnSync(process.execPath, [entry], { cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 5000 });
      assert.equal(result.error, undefined);
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
      assert.equal(result.stderr.includes('do-not-log-this-value'), false);
      assert.equal(existsSync(env.HOWIESZN_DB_PATH), false);
      assert.equal(existsSync(resolve(dir, 'legacy')), false);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('database initialization errors never print connection credentials', async () => {
  const { dir, env } = await fixture();
  const sensitive = randomBytes(24).toString('base64url');
  try {
    const result = spawnSync(process.execPath, [entry], { cwd: root, env: { ...env, DATABASE_URL: `postgresql://fixture:${sensitive}@127.0.0.1:1/fixture`, PREVIEW_ORIGIN: 'https://preview.example', PREVIEW_PASSWORD: randomBytes(32).toString('base64url') }, encoding: 'utf8', timeout: 5000 });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Protected preview initialization failed/);
    assert.equal(result.stderr.includes(sensitive), false);
    assert.equal(result.stdout.includes(sensitive), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('actual PostgreSQL hosted launcher uses the host URL, protects the site, and retains accepted state across restart', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const { dir, env } = await fixture();
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const password = randomBytes(32).toString('base64url');
  const configured = { ...env, DATABASE_URL: process.env.TEST_DATABASE_URL, PORT: String(port), RENDER_EXTERNAL_URL: origin, PREVIEW_PASSWORD: password, HOWIESZN_RELEASE: '2026-12-13.1', RENDER_GIT_COMMIT: 'a'.repeat(40) };
  const headers = { Authorization: `Basic ${Buffer.from(`preview:${password}`).toString('base64')}`, Origin: origin };
  let child;
  try {
    child = await launch(configured, origin);
    assert.deepEqual(await (await fetch(`${origin}/healthz`)).json(), { ok: true, release: '2026-12-13.1', commit: 'aaaaaaaaaaaa' });
    const unauthorized = await fetch(origin);
    assert.equal(unauthorized.status, 401);
    assert.match(unauthorized.headers.get('www-authenticate'), /^Basic /);
    assert.equal(Object.hasOwn(await unauthorized.json(), 'state'), false);
    assert.match(await (await fetch(origin, { headers })).text(), /Protected fixture/);
    const signIn = await fetch(origin, { headers: { Accept: 'text/html' } });
    assert.equal(signIn.status, 200);
    assert.match(await signIn.text(), /action="\/sign-in"/);
    const submitted = await fetch(origin + '/sign-in', {
      method: 'POST', redirect: 'manual', headers: { Origin: origin },
      body: new URLSearchParams({ username: 'preview', password }),
    });
    assert.equal(submitted.status, 303);
    const Cookie = submitted.headers.get('set-cookie').split(';')[0];
    const before = await (await fetch(`${origin}/api/league`, { headers })).json();
    assert.equal(before.capabilities.storage, 'postgres');
    const accepted = await fetch(`${origin}/api/commands`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ commandId: randomUUID(), expectedRevision: before.state.revision, command: { type: 'league.rename', name: 'Hosted restart rehearsal' } }) });
    assert.equal(accepted.status, 200);
    const saved = await accepted.json();
    await stop(child);
    child = await launch(configured, origin);
    const restored = await (await fetch(`${origin}/api/league`, { headers })).json();
    assert.equal(restored.state.name, 'Hosted restart rehearsal');
    assert.equal(restored.state.revision, saved.state.revision);
    const reopened = await (await fetch(origin + '/api/league', { headers: { Cookie } })).json();
    assert.equal(reopened.commissionerSession, true);
    assert.equal(reopened.state.revision, saved.state.revision);
    await stop(child);
    child = await launch({ ...configured, PREVIEW_PASSWORD: randomBytes(32).toString('base64url') }, origin);
    assert.equal((await fetch(origin + '/api/league', { headers: { Cookie } })).status, 401);
    assert.match(await (await fetch(origin, { headers: { Cookie, Accept: 'text/html' } })).text(), /action="\/sign-in"/);
  } finally {
    if (child) await stop(child);
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    try { await pool.query(`DROP SCHEMA IF EXISTS "${env.HOWIESZN_DB_SCHEMA}" CASCADE`); }
    finally { await pool.end(); await rm(dir, { recursive: true, force: true }); }
  }
});

test('the optional account home opens on the root and keeps the football API protected', {
  skip: !process.env.TEST_DATABASE_URL || !process.env.PUSH_TEST_DATABASE_URL,
}, async () => {
  const { dir, env } = await fixture();
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  const web = env.PREVIEW_WEB_DIR;
  const configured = { ...env, DATABASE_URL: process.env.TEST_DATABASE_URL, PORT: String(port),
    PREVIEW_ORIGIN: origin, PUSH_DATABASE_URL: process.env.PUSH_TEST_DATABASE_URL, HOWIESZN_PHONE_LOGIN: 'false',
    PREVIEW_PASSWORD: randomBytes(32).toString('hex') };
  let child;
  try {
    await mkdir(resolve(web, '.vite'));
    await writeFile(resolve(web, '.vite/manifest.json'), JSON.stringify({ 'leagues.html': { file: 'assets/home.js' } }));
    await writeFile(resolve(web, 'leagues.html'), '<title>Personal league directory</title>');
    child = await launch(configured, origin);
    assert.match(await (await fetch(origin)).text(), /Personal league directory/);
    assert.match(await (await fetch(origin + '/?create=1')).text(), /data-push-home/);
    const entry = await (await fetch(origin + '/api/platform')).json();
    assert.equal(entry.role, 'signed-out');
    assert.equal(entry.pushEnabled, true);
    assert.equal(entry.phoneEnabled, undefined);
    assert.deepEqual(entry.groups, []);
    assert.equal((await fetch(origin + '/api/league')).status, 401);
    await stop(child);
    // Only check capability discovery and origin validation. Never request a real text.
    child = await launch({ ...configured, HOWIESZN_PHONE_LOGIN: 'true',
      HOWIESZN_PHONE_KEY: randomBytes(32).toString('hex'), TWILIO_API_KEY_SECRET: randomBytes(32).toString('hex'),
      TWILIO_API_KEY_SID: 'SK' + 'a'.repeat(32), TWILIO_VERIFY_SERVICE_SID: 'VA' + 'b'.repeat(32) }, origin);
    const enabled = await fetch(origin + '/api/platform');
    assert.deepEqual(await enabled.json(), { role: 'signed-out', groups: [], pushEnabled: true, phoneEnabled: true });
    const denied = await fetch(origin + '/api/platform', { method: 'POST', headers: {
      'Content-Type': 'application/json', Origin: 'https://other.example', 'X-Howieszn-Viewer': enabled.headers.get('X-Howieszn-Viewer'),
    }, body: JSON.stringify({ action: 'phone-send', phone: 'invalid' }) });
    assert.equal(denied.status, 403);
    assert.equal((await fetch(origin + '/api/league')).status, 401);
  } finally {
    if (child) await stop(child);
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    try { await pool.query('DROP SCHEMA IF EXISTS "' + env.HOWIESZN_DB_SCHEMA + '" CASCADE'); }
    finally { await pool.end(); await rm(dir, { recursive: true, force: true }); }
  }
});
