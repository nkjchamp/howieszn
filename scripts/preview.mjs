import { nfl } from '../apps/server/src/nfl.ts';
import { resolve } from 'node:path';
import { createServer, preparePreview } from '../apps/server/src/server.ts';
import { PostgresLeagueStore } from '../apps/server/src/postgres-store.ts';

// This entry point always enables the shared preview gate. Development retains
// its separate loopback-only entry point; there is no unprotected hosted mode.
const port = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for the hosted PostgreSQL preview.');
try {
  const parsed = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) throw new Error('invalid');
} catch { throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.'); }
const origin = process.env.PREVIEW_ORIGIN || process.env.RENDER_EXTERNAL_URL || '';
if (!origin) throw new Error('Set PREVIEW_ORIGIN to the HTTPS preview origin, or use Render\'s RENDER_EXTERNAL_URL.');
const username = process.env.PREVIEW_USERNAME || 'preview';
const password = process.env.PREVIEW_PASSWORD;
if (!password || Buffer.byteLength(password, 'utf8') < 32) throw new Error('PREVIEW_PASSWORD must contain at least 32 bytes. Store it in the host secret settings.');
const root = resolve(import.meta.dirname, '..');
const preview = {
  username,
  password,
  allowedOrigins: [origin],
  staticDir: resolve(process.env.PREVIEW_WEB_DIR || resolve(root, 'apps/web/dist')),
};
// Reject an absent gate, unsafe origin, or missing build before connecting to
// PostgreSQL or performing any migration. Server validation repeats this gate.
const assets = preparePreview(preview);
if (process.env.PUSH_DATABASE_URL && !assets.directoryAsset('/leagues.html')) {
  throw new Error('Build the My leagues entry point before connecting the account home.');
}
let store;
let pushStore;
let stopWaivers;
let app;
try {
  // The account home is optional. Verify the pilot's database identity before
  // opening the separate account database. Never migrate the pilot as a platform.
  const pushUrl = process.env.PUSH_DATABASE_URL;
  let push;
  if (pushUrl) {
    const target = value => {
      const url = new URL(value);
      return url.hostname + ':' + (url.port || 5432) + decodeURIComponent(url.pathname);
    };
    if (target(pushUrl) === target(databaseUrl)) throw Error('Two isolated databases are required.');
    const { openStore } = await import('../rehearsal/live/store.mjs');
    const { createPushHome } = await import('../rehearsal/live/home.mjs');
    pushStore = await openStore(pushUrl);
    push = createPushHome(pushStore, undefined, origin);
  }
  store = await PostgresLeagueStore.open(databaseUrl, { schema: process.env.HOWIESZN_DB_SCHEMA || 'howieszn' });
  let phone;
  if (push && process.env.HOWIESZN_PHONE_LOGIN === 'true') {
    const { connectPhone } = await import('../apps/server/src/phone-login.ts');
    const { twilioVerify } = await import('../apps/server/src/twilio-verify.ts');
    phone = await connectPhone(store, twilioVerify(process.env), process.env.HOWIESZN_PHONE_KEY);
  }
  app = createServer({ nfl, store, push, phone, port, host: process.env.HOST || '0.0.0.0', preview });
  const address = await app.listen();
  if (pushStore) {
    const { startWaiverWorker } = await import('../rehearsal/live/server.mjs');
    stopWaivers = startWaiverWorker(pushStore);
  }
  console.log(`Howieszn protected PostgreSQL preview listening on port ${address.port}.`);
  console.log('Commissioner login and invited manager sessions protect league data.');
  if (pushStore && process.env.HOWIESZN_2026_LOBBY_MOVE) {
    // A short-lived, commit-bound operations request, never an HTTP endpoint.
    // A failed precondition must leave both the league and site available.
    try {
      const { rollover } = await import('./rollover.mjs');
      const { applyAction } = await import('../rehearsal/live/game.mjs');
      const result = await rollover({store, pushStore, applyAction,
        request: JSON.parse(process.env.HOWIESZN_2026_LOBBY_MOVE), commit: process.env.RENDER_GIT_COMMIT});
      console.log('Lobby correction result ' + result);
    } catch {
      console.log('Lobby correction result unavailable');
    }
  }
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    await stopWaivers?.();
    await app.close();
    await pushStore?.close();
    process.exit(0);
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  await stopWaivers?.();
  try { if (app) await app.close(); else if (store) await store.close(); } catch { /* Preserve the startup failure. */ }
  try { await pushStore?.close(); } catch { /* Preserve the startup failure. */ }
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(error.code) ? ` (${error.code})` : '';
  // Driver errors can carry connection details; never dump raw errors or URLs.
  console.error(`Protected preview initialization failed${code}. Check database readiness, configuration, and migration compatibility.`);
  process.exitCode = 1;
}
