import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';
import { createFixtureLeague } from '@howieszn/domain';
import { ClientError, createLeagueClient } from '../src/index.ts';

const originalFetch = globalThis.fetch;
const websocketDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
afterEach(() => { globalThis.fetch = originalFetch; if (websocketDescriptor) Object.defineProperty(globalThis, 'WebSocket', websocketDescriptor); });
const envelope = (revision = 0) => ({ state: { ...createFixtureLeague({ now: 0 }), revision }, viewerId: 'alex', serverTime: 0 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('reads complete snapshots and rejects malformed success bodies without leaking TypeErrors', async () => {
  globalThis.fetch = async () => json(envelope());
  assert.equal((await createLeagueClient('http://local').load()).state.teams.length, 16);
  for (const body of [null, [], {}, { state: {}, viewerId: 'alex' }, { ...envelope(), serverTime: 'invalid' }]) {
    globalThis.fetch = async () => json(body);
    await assert.rejects(createLeagueClient('http://local').load(), (error: unknown) => error instanceof ClientError && error.code === 'INVALID_RESPONSE');
  }
});
test('a missing or unreadable write acknowledgement is uncertain, not a claimed rejection', async () => {
  const client = createLeagueClient('http://local');
  for (const response of [json(null), new Response('unreadable'), json({ error: { code: 'INTERNAL_ERROR' } }, 500)]) {
    globalThis.fetch = async () => response;
    await assert.rejects(client.send({ type: 'draft.start' }, 0, 'same-command'), (error: unknown) => error instanceof ClientError && error.code === 'UNCERTAIN_DELIVERY');
  }
  globalThis.fetch = async () => { throw new Error('network lost'); };
  await assert.rejects(client.send({ type: 'draft.start' }, 0), (error: unknown) => error instanceof ClientError && error.code === 'UNCERTAIN_DELIVERY');
});
test('revision conflicts retain the authoritative snapshot and exact command identity is sent', async () => {
  let sent = '';
  globalThis.fetch = async (_input, init) => { sent = String(init?.body); return json({ ...envelope(), error: { code: 'REVISION_CONFLICT', message: 'Review current state.' } }, 409); };
  await assert.rejects(createLeagueClient('http://local').send({ type: 'draft.start' }, 3, 'command-123'), (error: unknown) => error instanceof ClientError && error.code === 'REVISION_CONFLICT' && error.envelope?.state.revision === 0);
  assert.deepEqual(JSON.parse(sent), { commandId: 'command-123', expectedRevision: 3, command: { type: 'draft.start' } });
});
function subscribe(onDraftReady?: (ids: string[] | undefined) => void) {
  class Socket {
    static last: Socket;
    static OPEN = 1;
    readonly readyState = 1;
    url: string;
    sent: unknown[] = [];
    onopen?: () => void; onclose?: (event?: { code: number }) => void; onerror?: () => void; onmessage?: (event: { data: string }) => void;
    constructor(url: string) { Socket.last = this; this.url = url; }
    send(data: string) { this.sent.push(JSON.parse(data)); }
    close() { this.onclose?.(); }
    frame(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
    snapshot(revision: number) { this.frame({ type: 'snapshot', ...envelope(revision) }); }
    changed(revision: number) { this.frame({ type: 'changed', revision }); }
  }
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, writable: true, value: Socket });
  const revisions: number[] = [], statuses: string[] = [], errors: string[] = [];
  const stop = createLeagueClient('http://127.0.0.1:4000').subscribe(
    value => revisions.push(value.state.revision), status => statuses.push(status), () => revisions.at(-1) ?? -1, error => errors.push(error.code),
    onDraftReady,
  );
  Socket.last.onopen?.();
  return { Socket, revisions, errors, status: () => statuses.at(-1), stop, refresh: stop.refresh };
}
test('check-ins require an opted-in lobby, skip invalid frames and never replay on reconnect', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const legacy = subscribe();
  assert.equal(new URL(legacy.Socket.last.url).searchParams.has('draftReady'), false);
  legacy.stop();
  const updates: (string[] | undefined)[] = [];
  const { Socket, stop, revisions, refresh } = subscribe(ids => updates.push(ids));
  t.after(stop);
  const first = Socket.last;
  const ready = { type: 'draft.ready', draftReady: ['alex'] };
  assert.equal(new URL(first.url).searchParams.get('draftReady'), '1');
  first.frame(ready);
  first.snapshot(0); // A server without the extension.
  stop.setDraftReady(true);
  assert.deepEqual(first.sent, []);
  assert.deepEqual(updates, []);
  first.frame({ type: 'snapshot', ...envelope(0), draftReady: [] });
  stop.setDraftReady(true);
  assert.deepEqual(first.sent, [{ type: 'draft.ready', ready: true }]);
  assert.deepEqual(updates, [[]]);
  for (const draftReady of [null, 'alex', [false], ['stranger'], ['alex', 'alex']]) {
    first.frame({ ...ready, draftReady });
  }
  first.frame(ready);
  assert.deepEqual(updates, [[], ['alex']]);
  assert.deepEqual(revisions, [0, 0]);
  first.close();
  assert.equal(updates.at(-1), undefined);
  stop.setDraftReady(true);
  t.mock.timers.tick(1000);
  first.frame(ready);
  assert.equal(updates.length, 3);
  const second = Socket.last;
  second.frame({ type: 'snapshot', ...envelope(0), draftReady: ['jordan'] });
  assert.deepEqual(second.sent, []);
  assert.deepEqual(updates.at(-1), ['jordan']);
  const started = envelope(1);
  started.state.phase = 'draft';
  globalThis.fetch = async () => json(started);
  await refresh();
  second.frame(ready);
  stop.setDraftReady(true);
  assert.equal(updates.at(-1), undefined);
  assert.deepEqual(second.sent, []);
});

test('resizing a demo updates the list of managers allowed to check in without a reconnect', async () => {
  const updates: (string[] | undefined)[] = [];
  const { Socket, stop, refresh } = subscribe(ids => updates.push(ids));
  const socket = Socket.last;
  socket.frame({ type: 'snapshot', ...envelope(0), draftReady: [] });
  const larger = { ...envelope(1), state: { ...createFixtureLeague({ managerCount: 8 }), revision: 1 } };
  globalThis.fetch = async () => json(larger);
  await refresh();
  const ids = larger.state.managers.map(m => m.id);
  socket.frame({ type: 'draft.ready', draftReady: ids });
  assert.deepEqual(updates, [[], ids]);
  stop();
});

test('malformed realtime frames are ignored; a valid reconnect snapshot is delivered', () => {
  const { Socket, revisions, status, stop } = subscribe();
  for (const body of ['not json', 'null', '[]', '{}', JSON.stringify({ type: 'snapshot', state: {} })]) assert.doesNotThrow(() => Socket.last.onmessage?.({ data: body }));
  assert.equal(status(), 'connecting');
  Socket.last.snapshot(0);
  assert.deepEqual(revisions, [0]); assert.equal(status(), 'connected'); stop();
});
test('a failed read on a live subscription recovers via HTTP, a snapshot, or a change notification', async t => {
  const { Socket, revisions, status, stop, refresh } = subscribe();
  t.after(stop);
  Socket.last.snapshot(0);
  for (const revision of [1, 2, 3]) {
    globalThis.fetch = async () => { throw new Error('offline'); };
    await refresh();
    assert.equal(status(), 'offline');
    globalThis.fetch = async () => json(envelope(revision));
    if (revision === 1) await refresh();
    if (revision === 2) Socket.last.snapshot(revision);
    if (revision === 3) { Socket.last.changed(revision); await setImmediate(); }
    assert.equal(status(), 'connected');
  }
  assert.deepEqual(revisions, [0, 1, 2, 3]);
});
test('a failed foreground refresh recovers without further socket activity', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { Socket, revisions, status, stop, refresh } = subscribe();
  t.after(stop);
  Socket.last.snapshot(1);
  globalThis.fetch = async () => { throw new Error('transient read failure'); };
  await refresh();
  assert.equal(status(), 'offline');
  globalThis.fetch = async () => json(envelope(2));
  t.mock.timers.tick(1000); await setImmediate();
  assert.equal(status(), 'connected');
  assert.deepEqual(revisions, [1, 2]);
});
test('a missed change retries until caught up and cancels the retry on unsubscribe', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { Socket, revisions, status, stop } = subscribe();
  let reads = 0;
  globalThis.fetch = async () => {
    reads++;
    if (reads === 1 || reads === 4) throw new Error('unavailable');
    return json(envelope(reads - 1));
  };
  Socket.last.snapshot(0);
  Socket.last.changed(2);
  await setImmediate();
  assert.equal(status(), 'reconnecting');
  t.mock.timers.tick(1000); await setImmediate();
  assert.equal(status(), 'reconnecting');
  t.mock.timers.tick(2000); await setImmediate();
  assert.equal(status(), 'connected');
  assert.deepEqual(revisions, [0, 2]);
  Socket.last.changed(3); await setImmediate();
  stop();
  t.mock.timers.tick(10_000); await setImmediate();
  assert.equal(reads, 4);
});
test('late requests and old sockets cannot override a newer snapshot or complete a reconnect', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { Socket, revisions, status, stop, refresh } = subscribe();
  t.after(stop);
  const old = Socket.last;
  old.snapshot(1);
  globalThis.fetch = async () => { await setImmediate(); throw new Error('stale failure'); };
  const pending = refresh();
  old.snapshot(2);
  await pending;
  assert.equal(status(), 'connected');
  old.close();
  globalThis.fetch = async () => json(envelope(3));
  await refresh();
  assert.equal(status(), 'reconnecting');
  t.mock.timers.tick(1000);
  Socket.last.onopen?.();
  old.snapshot(99);
  assert.equal(status(), 'reconnecting');
  Socket.last.snapshot(4);
  assert.equal(status(), 'connected');
  assert.deepEqual(revisions, [1, 2, 3, 4]);
});
test('a response that sends headers but never finishes its body also times out safely', async () => {
  const server = createServer((_request, response) => { response.writeHead(200, { 'Content-Type': 'application/json' }); response.write('{'); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address() as AddressInfo;
    await assert.rejects(createLeagueClient(`http://127.0.0.1:${address.port}`, { requestTimeoutMs: 50 }).send({ type: 'draft.start' }, 0), (error: unknown) => error instanceof ClientError && error.code === 'UNCERTAIN_DELIVERY');
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('revoked, expired and missing browser sessions stop reconnecting and reject late state', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const source of ['socket', 'INVALID_SESSION', 'PREVIEW_AUTH_REQUIRED']) {
    const { Socket, status, errors, revisions, refresh } = subscribe();
    const active = Socket.last;
    active.snapshot(1);
    if (source === 'socket') active.onclose?.({ code: 4001 });
    else {
      globalThis.fetch = async () => json({ error: { code: source } }, 401);
      await refresh();
    }
    t.mock.timers.tick(10000);
    active.snapshot(2);
    assert.equal(Socket.last, active);
    assert.equal(status(), 'offline');
    assert.deepEqual(errors, ['INVALID_SESSION']);
    assert.deepEqual(revisions, [1]);
  }
});
