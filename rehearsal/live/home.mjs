// Optional account-host adapter. The caller owns the isolated pilot store.
// Preserve the original request URL for account checks and access logging.
import { createPushHandler } from './server.mjs';

const assets = new Set(['/app.mjs', '/style.css', '/field.mjs', '/pitch.svg']);

export function createPushHome(store, handlers, origin) {
  const handle = createPushHandler({ store, handlers, origin, combined: true });
  return {
    async serve(request, response, path, resolveSeat) {
      let target;
      if (path === '/push' || (path === '/' && request.url === '/?create=1')) {
        target = '/';
      } else if (assets.has(path)) {
        target = path;
      } else if (path.startsWith('/push/api/')) {
        target = request.url.slice('/push'.length);
      } else {
        return false;
      }
      await handle(request, response, target, resolveSeat);
      return true;
    },
    async lookup(seatHash) {
      if (typeof seatHash !== 'string' || !/^[a-f0-9]{64}$/.test(seatHash)) return null;
      const row = await store.seat(seatHash);
      return row ? { room: row.room, seat: row.seat, game: row.game } : null;
    },
  };
}
