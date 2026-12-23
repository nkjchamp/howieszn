import assert from 'node:assert/strict';
import test from 'node:test';
import { changeCheck, checkedMarkdown, checkKey, readChecks } from '../src/releaseChecks.ts';

const versions = ['2026-12-14.1', '2026-12-13.7'];

function storage() {
  const entries = new Map<string, string>();
  return () => ({
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  });
}

test('release checks persist by version, league and viewer and can be undone independently', () => {
  const store = storage();
  const scope = 'league-1.alex';
  const initial = readChecks(scope, versions, store);
  const one = changeCheck(scope, initial, versions[0], true, store);
  assert.deepEqual([...initial.tested], []);
  assert.deepEqual([...one.tested], [versions[0]]);
  assert.deepEqual(readChecks(scope, versions, store), one);
  assert.equal(readChecks('league-1.jordan', versions, store).tested.size, 0);
  assert.equal(readChecks('league-2.alex', versions, store).tested.size, 0);
  // An edit from another tab has a stale view but writes only its own flag.
  changeCheck(scope, initial, versions[1], true, store);
  assert.deepEqual([...readChecks(scope, versions, store).tested], versions);
  changeCheck(scope, one, versions[0], false, store);
  assert.deepEqual([...readChecks(scope, versions, store).tested], [versions[1]]);
});

test('release checks ignore unknown and corrupt flags and remain editable without browser storage', () => {
  const store = storage();
  const scope = 'league.alex';
  store().setItem(checkKey(scope, versions[1]), 'invalid');
  store().setItem(checkKey(scope, '2026-12-13.4'), '1');
  assert.equal(readChecks(scope, versions, store).tested.size, 0);
  const unavailable = () => { throw new Error('Denied'); };
  const initial = readChecks(scope, versions, unavailable);
  assert.equal(initial.temporary, true);
  const changed = changeCheck(scope, initial, versions[0], true, unavailable);
  assert.deepEqual([...changed.tested], [versions[0]]);
  const prior = changeCheck(scope, readChecks(scope, versions, store), versions[0], true, store);
  const failedWrite = changeCheck(scope, prior, versions[1], true, unavailable);
  assert.equal(failedWrite.temporary, true);
  assert.deepEqual([...failedWrite.tested], versions);
  assert.equal(changeCheck(scope, failedWrite, versions[0], false, unavailable).tested.size, 1);
});

test('downloaded checks preserve Markdown headings, walkthroughs and screenshot links', () => {
  const heading = '## 2026-12-14.1 · New seats';
  const older = '## 2026-12-13.7 · Custom orders';
  const steps = '**Try it** Choose a seat.\n\n[Seats](https://example.test/seats.png)';
  const log = [heading, steps, older, steps].join('\n\n');
  assert.equal(checkedMarkdown(log, new Set([versions[1]])),
    [heading, '- [ ] To test', steps, older, '- [x] Tested', steps].join('\n\n'));
});

test('a multi-step release exports partial progress, completed and undone items independently of older releases', () => {
  const latest = '## 2026-12-23.1 · Game night\n\n**Try it** Open the app.\n- [ ] Join\n- [ ] Draft';
  const older = '## 2026-12-21.2 · Previous';
  const log = [latest, older].join('\n\n');
  const checked = new Set(['2026-12-23.1/0', '2026-12-21.2']);
  const partial = checkedMarkdown(log, checked);
  assert.ok(partial.includes('- [ ] 1 of 2 tested'));
  assert.ok(partial.includes('- [x] Join\n- [ ] Draft'));
  assert.ok(partial.endsWith(older + '\n\n- [x] Tested'));
  checked.add('2026-12-23.1/1');
  assert.equal(checkedMarkdown(log, checked).match(/\[x\] Tested/g)?.length, 2);
  checked.delete('2026-12-23.1/0');
  assert.ok(checkedMarkdown(log, checked).includes('- [ ] Join\n- [x] Draft'));
});
