// Optional account-host adapter. The caller owns the isolated pilot store.
// Preserve the original request URL for account checks and access logging.
import { createPushHandler } from './server.mjs';

const assets = new Set(['/app.mjs', '/style.css', '/field.mjs', '/roster.mjs', '/setup.mjs', '/score-editor.mjs', '/draft-room.mjs', '/setup.css', '/pitch.svg', '/push-inter.woff2',
  '/bracket.mjs', '/bracket-view.mjs', '/classic-bracket.css', '/leagueJump.mjs', '/leagueJump.css',
  '/players.mjs', '/players.css', '/waivers.mjs', '/packages/domain/src/acquisition.mjs', '/packages/domain/src/draft-time.mjs', '/practice.mjs', '/practice.css']);

export function createPushHome(store, handlers, origin) {
  const handle = createPushHandler({ store, handlers, origin, combined: true });
  return {
    async serve(request, response, path, resolveSeat, prepareClaim) {
      let target;
      // Legacy create bookmarks lead to the same setup as New league.
      // Keep the redirect on this origin. Invitation fragments stay in the browser.
      if (path === '/' && request.url === '/?create=1' && ['GET', 'HEAD'].includes(request.method)) {
        response.writeHead(302, { Location: '/push?create=1', 'Cache-Control': 'no-store' });
        response.end();
        return true;
      }
      if (path === '/push') {
        target = '/';
      } else if (assets.has(path)) {
        target = path;
      } else if (['/api/status', '/api/create', '/api/act', '/api/state'].includes(path)
          || (path === '/api/join' && request.headers.authorization?.startsWith('Claim '))) {
        // Keep already-open pilot tabs working after the account home goes live.
        // Classic football joins without a Push claim still use the football API.
        target = request.url;
      } else if (path.startsWith('/push/api/')) {
        target = request.url.slice('/push'.length);
      } else {
        return false;
      }
      await handle(request, response, target, resolveSeat, prepareClaim);
      return true;
    },
    async lookup(seatHash) {
      if (typeof seatHash !== 'string' || !/^[a-f0-9]{64}$/.test(seatHash)) return null;
      const row = await store.seat(seatHash);
      return row ? { room: row.room, seat: row.seat, game: row.game } : null;
    },
  };
}
