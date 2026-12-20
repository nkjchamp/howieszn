import assert from 'node:assert/strict';
import test from 'node:test';
import { createShortlist, shortlistKey } from '../src/shortlistModel.ts';

const key = shortlistKey('league.1', 'alex');

function browser() {
  const events = new Set<(event: StorageEvent) => void>();
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
  const host = {
    localStorage,
    addEventListener: (_: 'storage', listener: (event: StorageEvent) => void) => { events.add(listener); },
    removeEventListener: (_: 'storage', listener: (event: StorageEvent) => void) => { events.delete(listener); },
  };
  const dispatch = (key: string | null) => events.forEach(listener => listener({ key } as StorageEvent));
  return { host, data, events, dispatch };
}

test('personal rank order survives reload and stays scoped to the league and manager', () => {
  const { host, data } = browser();
  const list = createShortlist(key, host);
  list.toggle('a');
  list.toggle('b');
  list.toggle('c');
  const before = list.getSnapshot();
  list.move('a', -1);
  list.move('missing', 1);
  list.move('c', 1);
  assert.equal(list.getSnapshot(), before);
  list.move('c', -1);
  list.move('a', 1);
  assert.deepEqual(before.ids, ['a', 'b', 'c']);
  assert.deepEqual(list.getSnapshot().ids, ['c', 'a', 'b']);
  list.toggle('a');
  assert.deepEqual(createShortlist(key, host).getSnapshot(), { ids: ['c', 'b'], persisted: true });
  assert.deepEqual(createShortlist(shortlistKey('league.1', 'pat'), host).getSnapshot().ids, []);
  assert.deepEqual(createShortlist(shortlistKey('league', '1.alex'), host).getSnapshot().ids, []);
  list.toggle('c');
  list.toggle('b');
  assert.equal(data.size, 0);
});

test('live and practice subscribers follow reorder, removal and external edits without sharing queues', () => {
  const { host, data, events, dispatch } = browser();
  const list = createShortlist(key, host);
  const sameTab: (readonly string[])[] = [];
  const practice: (readonly string[])[] = [];
  const unsubLive = list.subscribe(() => sameTab.push(list.getSnapshot().ids));
  const unsubPractice = list.subscribe(() => practice.push(list.getSnapshot().ids));
  assert.equal(events.size, 1);
  list.toggle('a');
  list.toggle('b');
  list.move('a', 1);
  data.set(key, '["b"]');
  dispatch('other');
  assert.deepEqual(list.getSnapshot().ids, ['b', 'a']);
  dispatch(key);
  dispatch(key);
  data.delete(key);
  dispatch(null);
  assert.deepEqual(sameTab, [['a'], ['a', 'b'], ['b', 'a'], ['b'], []]);
  assert.deepEqual(practice, sameTab);
  unsubLive();
  assert.equal(events.size, 1);
  unsubPractice();
  assert.equal(events.size, 0);
});

test('a delayed storage event cannot erase a newer rank or reverse an intended edit', () => {
  const { host } = browser();
  const first = createShortlist(key, host);
  const second = createShortlist(key, host);
  first.toggle('a');
  second.toggle('b');
  assert.deepEqual(second.getSnapshot().ids, ['a', 'b']);
  first.toggle('b');
  assert.deepEqual(first.getSnapshot().ids, ['a', 'b']);
  first.toggle('a');
  second.toggle('a');
  assert.deepEqual(second.getSnapshot().ids, ['b']);
});

test('malformed, duplicate and invalid IDs cannot damage rank controls', () => {
  const { host, data } = browser();
  for (const raw of ['invalid', '1', 'null', '{}', ' '.repeat(150_000) + '["a"]']) {
    data.set(key, raw);
    assert.deepEqual(createShortlist(key, host).getSnapshot().ids, []);
  }
  data.set(key, JSON.stringify(['a', null, 'a', {}, [], 'b', true, '', ' ', 'a'.repeat(129)]));
  const list = createShortlist(key, host);
  list.toggle('');
  assert.deepEqual(list.getSnapshot().ids, ['a', 'b']);
});

test('blocked browser storage or exhausted quota leaves edits available in this tab', () => {
  const denied = () => { throw new Error('Denied'); };
  const { host, data } = browser();
  const disabled = createShortlist(key, { ...host, get localStorage(): typeof host.localStorage { return denied(); } });
  disabled.toggle('a');
  disabled.toggle('b');
  disabled.move('b', -1);
  assert.deepEqual(disabled.getSnapshot(), { ids: ['b', 'a'], persisted: false });
  data.set(key, '["c"]');
  const full = createShortlist(key, host);
  host.localStorage.setItem = denied;
  full.toggle('d');
  assert.deepEqual(full.getSnapshot(), { ids: ['c', 'd'], persisted: false });
  full.toggle('c');
  assert.deepEqual(full.getSnapshot(), { ids: ['d'], persisted: false });
  assert.equal(data.get(key), '["c"]');
});
