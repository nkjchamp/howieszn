import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actSeasonDraft, advanceSeasonDraft, seasonDraftMemberAt, seasonDraftTurn,
  SeasonDraftError, startSeasonDraft, validateSeasonDraftSetup, type SeasonDraftCommand, type SeasonDraft,
} from '../src/public.ts';

const now = Date.UTC(2026, 11, 24);
const turn = 30_000;
const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, name: 'Manager ' + i }));
const start = { type: 'start', style: 'snake', seconds: 30, deadline: null, autoFinish: true } as const;
type Setup = Extract<SeasonDraftCommand, { type: 'start' }>;
const room = (options: Partial<Setup> = {}) => startSeasonDraft('bracket', seats(2), { ...start, ...options }, now);
const night = { start: '02:00', end: '10:00', timeZone: 'America/New_York' };
const hour = 3_600_000;

function queue(draft: SeasonDraft, actor: string, ids: string[]) {
  return actSeasonDraft(draft, {
    type: 'queue', revision: draft.revision, expectedQueue: draft.queues[actor], assetIds: ids,
  }, actor, now);
}
function manage(draft: SeasonDraft, type: 'auto' | 'pause' | 'resume', at: number) {
  return actSeasonDraft(draft, { type, revision: draft.revision }, null, at);
}

for (const mode of ['bracket', 'season-long'] as const) {
  test(mode + ' · a slow draft gives each manager one hour and honors the queue at expiry', () => {
    const draft = startSeasonDraft(mode, seats(2), {
      ...start, seconds: 3600, ...(mode === 'season-long' && { seasonFormat: 'lineup' }),
    }, now);
    const assetId = draft.assets[1].id;
    const saved = queue(draft, 'm0', [assetId]);
    assert.equal(saved.turnEndsAt, now + hour);
    assert.equal(advanceSeasonDraft(saved, now + hour - 1).picks.length, 0);
    const next = advanceSeasonDraft(saved, now + hour);
    assert.deepEqual(next.picks, [{ memberId: 'm0', assetId, at: now + hour, source: 'queue' }]);
    assert.equal(seasonDraftTurn(next), 'm1');
    assert.equal(next.turnEndsAt, now + 2 * hour);
  });

  test(mode + ' · auto-pause permits voluntary picks and keeps full time for a new manager', () => {
    // January 3 at 01:30 ET. Half the hour is used before 02:00, the rest after 10:00.
    const at = Date.UTC(2027, 0, 3, 6, 30);
    const reopen = Date.UTC(2027, 0, 3, 15);
    const draft = startSeasonDraft(mode, seats(2), { ...start, seconds: 3600, quietHours: night }, at);
    assert.equal(draft.turnEndsAt, reopen + hour / 2);
    assert.equal(advanceSeasonDraft(draft, reopen).picks.length, 0);
    const chosen = actSeasonDraft(draft, { type: 'pick', revision: 1, assetId: draft.assets[0].id }, 'm0', at + hour);
    assert.equal(chosen.turnEndsAt, reopen + hour);
    const next = advanceSeasonDraft(chosen, reopen + hour);
    assert.deepEqual(next.picks.map(p => p.at), [at + hour, reopen + hour]);

    const paused = manage(draft, 'pause', at + hour);
    assert.equal(paused.remainingMs, hour / 2);
    assert.throws(() => actSeasonDraft(paused, { type: 'pick', revision: 2, assetId: draft.assets[0].id },
      'm0', at + 2 * hour), /resume/);
    assert.equal(manage(paused, 'resume', at + 3 * hour).turnEndsAt, reopen + hour / 2);
    assert.equal(manage(paused, 'resume', reopen + hour).turnEndsAt, reopen + 1.5 * hour);
  });

  test(mode + ' · confirmed Autopick drafts one complete ranked board', () => {
    const options: Setup = { ...start, seconds: 0, autopick: true, ...(mode === 'season-long' && { seasonFormat: 'lineup' }) };
    assert.throws(() => startSeasonDraft(mode, seats(4), options, now), /Confirm/);
    const finished = startSeasonDraft(mode, seats(4), { ...options, confirmAutopick: true }, now);
    assert.equal(finished.status, 'complete');
    assert.equal(finished.turnEndsAt, null);
    assert.equal(finished.picks.length, 4 * finished.rounds);
    assert.equal(new Set(finished.picks.map(p => p.assetId)).size, finished.picks.length);
    assert.ok(finished.picks.every(p => p.at === now && p.source === 'auto'));
    if (mode === 'season-long') assert.equal(Object.keys(finished.lineupSeason!.lineups).length, 4);
    else assert.deepEqual(finished.picks.map(p => p.assetId), finished.assets.map(a => a.id));
  });

  for (const style of ['snake', 'linear'] as const) {
    test(mode + ' · ' + style + ' has equal shares, deterministic order and distinct sample choices', () => {
      const counts = mode === 'bracket' ? [2, 4, 8, 16, 32, 64] : [2, 3, 12, 31, 32];
      for (const count of counts) {
        const members = seats(count);
        const draft = startSeasonDraft(mode, members, { ...start, style }, now);
        assert.equal(draft.rounds, mode === 'bracket' ? 64 / count : 3);
        assert.equal(new Set(draft.assets.map(a => a.name)).size, draft.assets.length);
        if (mode === 'bracket') {
          assert.equal(draft.assets.length, 64);
          assert.equal(draft.assets.filter(a => a.name.includes('play-in')).length, 4);
          assert.equal(new Set(draft.assets.map(a => a.detail)).size, 64);
        }
        const total = count * draft.rounds;
        const completed = advanceSeasonDraft(draft, now + total * turn);
        assert.equal(completed.status, 'complete');
        assert.equal(completed.picks.length, total);
        assert.equal(new Set(completed.picks.map(p => p.assetId)).size, total);
        assert.equal(seasonDraftTurn(completed), null);
        assert.equal(completed.turnEndsAt, null);
        assert.deepEqual(advanceSeasonDraft(completed, now + total * turn * 2), completed);
        for (let r = 0; r < completed.rounds; r++) {
          const ids = members.map(m => m.id);
          if (style === 'snake' && r % 2) ids.reverse();
          const picks = completed.picks.slice(r * count, (r + 1) * count);
          assert.deepEqual(picks.map(p => p.memberId), ids);
          ids.forEach((id, i) => assert.equal(seasonDraftMemberAt(draft, r * count + i), id));
        }
        for (const invalid of [-1, 0.5, total]) assert.equal(seasonDraftMemberAt(draft, invalid), null);
      }
    });
  }
}

test('setup rejects bad counts, repeated identities, invalid clock options and expired deadlines', () => {
  for (const count of [0, 1, 3, 12, 128]) {
    assert.throws(() => startSeasonDraft('bracket', seats(count), start, now), SeasonDraftError);
  }
  for (const count of [0, 1, 33]) {
    assert.throws(() => startSeasonDraft('season-long', seats(count), start, now), SeasonDraftError);
  }
  assert.throws(() => startSeasonDraft('bracket', [...seats(1), ...seats(1)], start, now), SeasonDraftError);
  for (const deadline of [now - 1, now, now + 0.5, Infinity, NaN]) assert.throws(() => room({ deadline }), SeasonDraftError);
  for (const seconds of [-1, 1.5, 45, Infinity]) assert.throws(() => room({ seconds }), SeasonDraftError);
  for (const seconds of [0, 30, 60, 120, 3600, 7200, 14400, 28800, 43200, 86400]) {
    assert.equal(room({ seconds }).turnEndsAt, seconds ? now + 1000 * seconds : null);
  }
  assert.throws(() => room({ quietHours: night }), SeasonDraftError);
  assert.throws(() => room({ seconds: 3600, quietHours: { ...night, end: night.start } }), SeasonDraftError);
  assert.throws(() => room({ seconds: 3600, quietHours: { ...night, timeZone: 'Nowhere' } }), SeasonDraftError);
  assert.throws(() => room({ seconds: 3600, autopick: true, confirmAutopick: true }), SeasonDraftError);
  assert.throws(() => room({ confirmAutopick: true }), SeasonDraftError);
  assert.throws(() => validateSeasonDraftSetup('bracket', { ...start, scheduledAt: now }, now, true), /future meeting/);
  assert.throws(() => room({ scheduledAt: now + hour, deadline: now + hour }), /meeting/);
});

test('a 24-hour slow draft follows local hours across two nights and spring daylight saving', () => {
  // Start 22:00 ET on March 13. Four hours before 02:00, sixteen on March 14, four on March 15.
  const draft = startSeasonDraft('bracket', seats(2), { ...start, seconds: 86400, quietHours: night },
    Date.UTC(2027, 2, 14, 3));
  assert.equal(draft.turnEndsAt, Date.UTC(2027, 2, 15, 18));
});

test('an exact boundary waits through a quiet window, including after manual pause, unless a hard deadline wins', () => {
  const quietHours = { ...night, start: '01:00', timeZone: 'UTC' };
  const draft = room({ seconds: 3600, quietHours });
  assert.equal(draft.turnEndsAt, now + 10 * hour);
  const held = manage(draft, 'pause', now + 3 * hour);
  assert.equal(held.remainingMs, 0);
  assert.equal(manage(held, 'resume', now + 4 * hour).turnEndsAt, now + 10 * hour);
  const deadline = now + 2 * hour;
  const early = room({ seconds: 3600, deadline, quietHours });
  assert.equal(advanceSeasonDraft(early, deadline).status, 'complete');
  assert.equal(advanceSeasonDraft({ ...early, autoFinish: false }, deadline).status, 'closed');
});

test('queue edits preserve the pending pick revision and prune taken choices for every seat', () => {
  const draft = room();
  const [a, b, c] = draft.assets.map(asset => asset.id);
  const saved = [a, c, b];
  const one = queue(draft, 'm0', [a]);
  const two = queue(one, 'm1', saved);
  saved.reverse();
  assert.equal(two.revision, draft.revision);
  assert.deepEqual(draft.queues, { m0: [], m1: [] });
  assert.deepEqual(one.queues.m1, []);
  assert.deepEqual(two.queues.m1, [a, c, b]);
  const command = { type: 'pick', revision: draft.revision, assetId: a } as const;
  const manual = actSeasonDraft(two, command, 'm0', now + 10);
  assert.equal(two.picks.length, 0);
  assert.deepEqual(manual.queues, { m0: [], m1: [c, b] });
  assert.equal(manual.turnEndsAt, now + 10 + turn);
  assert.deepEqual(manual.picks, [{ memberId: 'm0', assetId: a, source: 'manual', at: now + 10 }]);
  assert.throws(() => actSeasonDraft(manual, command, 'm0', now + 10), SeasonDraftError);
  const automatic = advanceSeasonDraft(manual, now + 10 + turn);
  assert.deepEqual(automatic.picks[1], { memberId: 'm1', assetId: c, source: 'queue', at: now + 10 + turn });
  const third = manage(automatic, 'auto', now + 20 + turn);
  assert.equal(third.picks[2].source, 'queue');
  assert.equal(third.picks[2].assetId, b);
  assert.equal(manage(third, 'auto', now + 30 + turn).picks[3].source, 'commissioner');
});

test('queue writes compare the exact prior order for this player across tabs at the same revision', () => {
  const draft = room();
  const [a, b, c] = draft.assets.map(asset => asset.id);
  const first = queue(draft, 'm0', [a, b]);
  const reordered = queue(first, 'm0', [b, a]);
  const latest = queue(reordered, 'm1', [a, b]);
  const revision = draft.revision;
  assert.equal(latest.revision, revision);
  for (const expectedQueue of [[], [b], [a, b], [b, a, c]]) {
    const stale: SeasonDraftCommand = { type: 'queue', revision, expectedQueue, assetIds: [c] };
    assert.throws(() => actSeasonDraft(latest, stale, 'm0', now), /queue changed/);
  }
  const cleared = actSeasonDraft(latest, {
    type: 'queue', revision, expectedQueue: [b, a], assetIds: [],
  }, 'm0', now);
  assert.deepEqual(latest.queues, { m0: [b, a], m1: [a, b] });
  assert.deepEqual(cleared.queues, { m0: [], m1: [a, b] });
  assert.equal(cleared.revision, revision);
});

test('no stale revisions, unavailable choices, duplicate queues or role changes', () => {
  const draft = room();
  const revision = draft.revision;
  const assetId = draft.assets[0].id;
  const pick = { type: 'pick', revision, assetId } as const;
  for (const actor of [null, 'm1', 'missing']) assert.throws(() => actSeasonDraft(draft, pick, actor, now), SeasonDraftError);
  for (const type of ['auto', 'pause', 'resume'] as const) {
    assert.throws(() => actSeasonDraft(draft, { type, revision }, 'm0', now), SeasonDraftError);
  }
  for (const actor of [null, 'missing']) {
    assert.throws(() => actSeasonDraft(draft, {
      type: 'queue', revision, expectedQueue: [], assetIds: [assetId],
    }, actor, now), SeasonDraftError);
  }
  assert.throws(() => queue(draft, 'm0', [assetId, assetId]), SeasonDraftError);
  assert.throws(() => queue(draft, 'm0', ['missing']), SeasonDraftError);
  const first = actSeasonDraft(draft, pick, 'm0', now);
  assert.throws(() => queue(first, 'm1', [assetId]), SeasonDraftError);
  assert.throws(() => actSeasonDraft(first, { ...pick, revision: first.revision }, 'm1', now), SeasonDraftError);
  // The same member has consecutive picks at the snake turn.
  const second = manage(first, 'auto', now);
  assert.equal(seasonDraftTurn(first), seasonDraftTurn(second));
  assert.throws(() => actSeasonDraft(second, { ...pick, assetId: draft.assets[2].id, revision: first.revision }, 'm1', now),
    SeasonDraftError);
});

test('removed manager keeps a seat, falls back to rank and has no private queue', () => {
  const draft = room();
  delete draft.queues.m0;
  const first = advanceSeasonDraft(draft, now + turn);
  assert.equal(first.picks[0].source, 'auto');
  assert.equal(first.picks[0].memberId, 'm0');
  assert.equal(first.picks[0].assetId, draft.assets[0].id);
  assert.equal(Object.hasOwn(first.queues, 'm0'), false);
});

test('a delayed read after restart replays elapsed turns at scheduled times, once', () => {
  const draft = room();
  const pick = { type: 'pick', revision: draft.revision, assetId: draft.assets[5].id } as const;
  assert.equal(advanceSeasonDraft(draft, now + turn - 1).picks.length, 0);
  assert.throws(() => actSeasonDraft(draft, pick, 'm0', now + turn), SeasonDraftError);
  const after = advanceSeasonDraft(JSON.parse(JSON.stringify(draft)), now + 3 * turn + 555);
  assert.deepEqual(after.picks.map(p => p.at), [now + turn, now + turn * 2, now + turn * 3]);
  assert.equal(after.turnEndsAt, now + 4 * turn);
  assert.equal(after.revision, draft.revision + 3);
  assert.deepEqual(advanceSeasonDraft(after, now + 4 * turn - 1), after);
});

test('pause freezes the remaining turn, including an untimed rehearsal', () => {
  for (const seconds of [0, 30]) {
    const draft = room({ seconds });
    const paused = manage(draft, 'pause', now + 5_500);
    assert.equal(paused.remainingMs, seconds ? 24_500 : null);
    assert.equal(seasonDraftTurn(paused), 'm0');
    const later = now + 20 * turn;
    assert.deepEqual(advanceSeasonDraft(paused, later), paused);
    assert.throws(() => manage(paused, 'auto', later), SeasonDraftError);
    assert.throws(() => actSeasonDraft(paused, { type: 'pick', revision: paused.revision, assetId: draft.assets[0].id },
      'm0', later), SeasonDraftError);
    const resumed = manage(paused, 'resume', later);
    assert.equal(resumed.revision, draft.revision + 2);
    assert.equal(resumed.turnEndsAt, seconds ? later + 24_500 : null);
    assert.equal(advanceSeasonDraft(resumed, later + 24_500).picks.length, seconds ? 1 : 0);
  }
});

test('manual-only deadline supersedes a simultaneous clock expiry and cannot be reopened', () => {
  const deadline = now + turn * 2;
  const draft = room({ deadline, autoFinish: false });
  const ended = advanceSeasonDraft(draft, deadline + 900_000);
  assert.equal(ended.status, 'closed');
  assert.equal(ended.picks.length, 1);
  assert.equal(ended.turnEndsAt, null);
  assert.equal(seasonDraftTurn(ended), null);
  assert.deepEqual(advanceSeasonDraft(ended, deadline + 999_999), ended);
  assert.throws(() => manage(ended, 'resume', deadline + 999_999), SeasonDraftError);
});

test('competition deadline still applies while paused, with queue priority on automatic completion', () => {
  const deadline = now + 125_000;
  for (const autoFinish of [false, true]) {
    const draft = room({ deadline, autoFinish });
    const queued = draft.assets[6].id;
    const paused = manage(queue(draft, 'm0', [queued]), 'pause', now + 500);
    const ended = advanceSeasonDraft(paused, deadline);
    assert.equal(ended.status, autoFinish ? 'complete' : 'closed');
    assert.equal(ended.picks.length, autoFinish ? 64 : 0);
    assert.equal(ended.remainingMs, null);
    assert.equal(ended.turnEndsAt, null);
    if (autoFinish) {
      assert.deepEqual(ended.picks[0], { assetId: queued, memberId: 'm0', at: deadline, source: 'queue' });
      assert.ok(ended.picks.every(p => p.at === deadline));
    }
  }
});
