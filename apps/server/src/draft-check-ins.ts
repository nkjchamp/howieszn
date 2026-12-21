import { WebSocket } from 'ws';
import type { RawData } from 'ws';

function readReady(data: RawData, binary: boolean): boolean | undefined {
  if (binary || !Buffer.isBuffer(data) || data.length > 128) return;
  try {
    const frame = JSON.parse(data.toString());
    if (frame?.type === 'draft.ready' && typeof frame.ready === 'boolean' && Object.keys(frame).length === 2) return frame.ready;
  } catch { /* Invalid frames never change another manager's status. */ }
}

/** One per league lobby. The socket's authenticated viewer is the only
 * possible identity. Neither subscriptions nor check-ins enter storage. */
export function createDraftCheckIns() {
  const subscribers = new Map<WebSocket, { id: string; ready: boolean; alive: boolean; detach: () => void }>();
  let ended = false;
  let lastTransition = -1;
  let heartbeat: NodeJS.Timeout | undefined;
  let published: string[] = [];

  function readyManagers() {
    const ids = new Set<string>();
    for (const [socket, member] of subscribers) {
      if (member.ready && socket.readyState === WebSocket.OPEN) ids.add(member.id);
    }
    return ids;
  }

  function publish() {
    const ids = [...readyManagers()].sort();
    if (ids.length === published.length && ids.every((id, index) => id === published[index])) return;
    published = ids;
    const frame = JSON.stringify({ type: 'draft.ready', draftReady: ids });
    for (const client of subscribers.keys()) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (client.bufferedAmount > 1024 * 1024) client.terminate();
      else client.send(frame, error => { if (error) client.terminate(); });
    }
  }

  function leave(client: WebSocket) {
    const member = subscribers.get(client);
    if (!member) return;
    member.detach();
    subscribers.delete(client);
    if (!subscribers.size) {
      clearInterval(heartbeat);
      heartbeat = undefined;
    }
    publish();
  }

  function watch(client: WebSocket, id: string) {
    if (ended) return;
    if (subscribers.has(client)) return published;
    const member = { id, ready: false, alive: true, detach };
    subscribers.set(client, member);
    const onClose = () => leave(client);
    const onPong = () => { member.alive = true; };
    client.once('close', onClose);
    client.on('pong', onPong);
    client.on('message', onMessage);
    function detach() {
      client.off('close', onClose);
      client.off('pong', onPong);
      client.off('message', onMessage);
    }
    // Detect lost mobile connections even if TCP never signals a clean close.
    heartbeat ??= setInterval(() => {
      for (const [socket, entry] of subscribers) {
        if (socket.readyState !== WebSocket.OPEN || !entry.alive) {
          leave(socket);
          if (socket.readyState === WebSocket.OPEN) socket.terminate();
        } else {
          entry.alive = false;
          socket.ping();
        }
      }
    }, 30_000).unref();

    let started = performance.now(), count = 0;
    function onMessage(data: RawData, binary: boolean) {
      if (client.readyState !== WebSocket.OPEN || !subscribers.has(client)) return;
      const now = performance.now();
      if (now - started >= 5000) { started = now; count = 0; }
      const ready = readReady(data, binary);
      if (++count > 12 || ready === undefined) {
        leave(client);
        client.close(1008, 'Invalid check-in');
        return;
      }
      // Disconnects remove only this socket. A deliberate opt-out from any
      // tab clears the manager's check-in across devices in this room.
      if (ready) member.ready = true;
      else {
        for (const other of subscribers.values()) if (other.id === id) other.ready = false;
      }
      publish();
    }
    return published;
  }

  function end() {
    ended = true;
    clearInterval(heartbeat);
    heartbeat = undefined;
    for (const member of subscribers.values()) member.detach();
    subscribers.clear();
    published = [];
  }
  // A delayed response from the previous draft must never tear down the
  // reopened lobby. No ready votes carry over from the earlier draft.
  function transition(revision: number, lobby: boolean) {
    if (revision <= lastTransition) return;
    lastTransition = revision;
    end();
    ended = !lobby;
  }
  return { watch, leave, transition, end, readyManagers };
}
