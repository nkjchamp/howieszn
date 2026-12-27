// Run after npm run build. Use the candidate assets and hosted sign-in logic
// with a disposable store, no live NFL feeds and no configured database URL.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import test from 'node:test';
import { createServer } from '../apps/server/src/server.ts';
import { APP_PAGES } from '../apps/server/src/sign-in.ts';

const staticDir = resolve(import.meta.dirname, '../apps/web/dist');
const types = {
  '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
};

test('built My leagues opens signed out while football pages and data stay protected', async t => {
  const manifest = JSON.parse(await readFile(resolve(staticDir, '.vite/manifest.json'), 'utf8'));
  const Origin = 'https://preview.example.test';
  const password = randomBytes(32).toString('base64url');
  const app = createServer({
    host: '127.0.0.1', port: 0, dbPath: ':memory:',
    preview: { username: 'preview', password, allowedOrigins: [Origin], staticDir },
  });
  t.after(() => app.close());
  const base = 'http://127.0.0.1:' + (await app.listen()).port;
  const request = (path, options) => fetch(base + path, { redirect: 'error', ...options });
  const headers = { Origin, Authorization: 'Basic ' + Buffer.from('preview:' + password).toString('base64') };
  const name = 'Private ' + randomBytes(8).toString('hex');
  const created = await request('/api/platform', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create', mode: 'bracket', year: 2027, name, capacity: 4 }),
  });
  assert.equal(created.status, 200);
  const { seasonId } = await created.json();
  const admin = await (await request('/api/platform', { headers })).json();
  assert.equal(admin.groups[0].seasons[0].name, name);
  const publicView = await request('/api/platform');
  assert.equal(publicView.status, 200);
  assert.equal(publicView.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await publicView.json(), { role: 'signed-out', groups: [] });

  const page = await request('/leagues.html', { headers: { Accept: 'text/html' } });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.equal(html, await readFile(resolve(staticDir, 'leagues.html'), 'utf8'));
  assert.ok(html.includes('src="/' + manifest['leagues.html'].file + '"'));
  const assets = new Set(Array.from(html.matchAll(/(?:href|src)="([^"]+)"/g), match => match[1]));
  // Vite lists transitive imports and font files separately from the HTML.
  const entries = new Set(['leagues.html']);
  for (const entry of entries) {
    const chunk = manifest[entry];
    for (const dep of chunk.imports ?? []) entries.add(dep);
    for (const asset of [chunk.file, ...chunk.css ?? [], ...chunk.assets ?? []]) assets.add('/' + asset);
  }
  for (const path of assets) {
    assert.match(path, /^\/(?:assets\/[\w.-]+|mark\.svg)$/);
    const response = await request(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type')?.split(';')[0], types[extname(path)], path);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.length && bytes.equals(await readFile(resolve(staticDir, path.slice(1)))), path);
  }

  const pages = [{ path: '/', action: '/sign-in' }, { path: '/sign-in', action: '/sign-in' }, ...APP_PAGES];
  for (const { path, action } of pages) {
    const response = await request(path, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.has('www-authenticate'), false, path);
    const form = await response.text();
    assert.ok(form.includes('action="' + action + '"'), path);
    assert.ok(!form.includes(name) && !form.includes(seasonId) && !form.includes(manifest['index.html'].file), path);
  }
  for (const path of ['/api/league', '/index.html', '/' + manifest['index.html'].file]) {
    const denied = await request(path);
    assert.equal(denied.status, 401, path);
    assert.deepEqual(Object.keys(await denied.json()), ['error'], path);
    const authorized = await request(path, { headers });
    assert.equal(authorized.status, 200, path);
    await authorized.arrayBuffer();
  }
  t.diagnostic(assets.size + ' directory assets and ' + pages.length + ' football sign-in routes checked');
});
