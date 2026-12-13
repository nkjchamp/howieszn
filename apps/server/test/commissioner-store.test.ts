import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LeagueStore } from '../src/store.ts';

test('SQLite: version 4 preserves manager access and keeps commissioner devices independent across restarts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-commissioner-'));
  let now = 1_800_000_000_000;
  const open = () => new LeagueStore(join(dir, 'fixture.sqlite'), { now: () => now });
  const request = { commandId: 'legacy', expectedRevision: 0, command: { type: 'league.rename' as const, name: 'Saved league' } };
  let store = open();
  try {
    store.command(request);
    store.issueInvite('jordan', 'invite', now + 100);
    store.redeemInvite('invite', 'manager', now + 200);
    store.db.exec('DROP TABLE commissioner_sessions; PRAGMA user_version = 3;');
    store.close();
    store = open();
    assert.equal(store.resolveSession('manager'), 'jordan');
    assert.throws(() => store.command(request, 'alex', 'manager'), { code: 'INVALID_SESSION' });
    store.createCommissionerSession('phone', now + 10);
    store.createCommissionerSession('desktop', now + 20);
    store.close();
    store = open();
    assert.equal(store.commissionerSessionExpiry('phone'), now + 10);
    assert.equal(store.command(request, 'alex', 'phone').envelope.duplicate, true);
    store.endCommissionerSession('phone');
    store.endCommissionerSession('phone');
    assert.equal(store.commissionerSessionExpiry('phone'), null);
    assert.throws(() => store.command(request, 'alex', 'phone'), { code: 'INVALID_SESSION' });
    assert.equal(store.commissionerSessionExpiry('desktop'), now + 20);
    now += 20;
    assert.equal(store.commissionerSessionExpiry('desktop'), null);
    assert.throws(() => store.command(request, 'alex', 'desktop'), { code: 'INVALID_SESSION' });
    store.createCommissionerSession('tablet', now + 10);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM commissioner_sessions').get()!.n, 1);
    assert.equal(store.resolveSession('manager'), 'jordan');
    assert.equal(store.command(request).envelope.state.name, 'Saved league');
  } finally { store.close(); await rm(dir, { recursive: true, force: true }); }
});
