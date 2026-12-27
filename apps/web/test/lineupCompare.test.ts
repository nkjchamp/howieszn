import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SLOTS, actSeasonDraft, advanceSeasonDraft, lineupRoster, startSeasonDraft, swappedLineup,
} from '@howieszn/domain';
import { lineupCompare } from '../src/lineupCompare.ts';

function league(through = 0) {
  const members = Array.from({ length: 12 }, (_, i) => ({ id: 'm' + i, name: 'Manager ' + i }));
  let draft = advanceSeasonDraft(startSeasonDraft('season-long', members, {
    type: 'start', style: 'snake', seconds: 0, deadline: 1, autoFinish: true, seasonFormat: 'lineup',
  }, 0), 1);
  for (let week = 1; week <= through; week++) {
    draft = actSeasonDraft(draft, { type: 'simulate', revision: draft.revision, week }, null, week + 1);
  }
  return draft;
}

test('opening ranks and every offered slot change match the 12-team draft and swap command', () => {
  const draft = league();
  const original = structuredClone(draft);
  let reshuffled = false;
  for (const { id } of draft.members) {
    const { metrics, span, reserves } = lineupCompare(draft, id, 1)!;
    const current = draft.lineupSeason!.lineups[id];
    assert.equal(span, 'Draft rank');
    assert.equal(reserves.length, 2);
    assert.equal(metrics.size, 8);
    for (const p of lineupRoster(draft, id)) assert.equal(metrics.get(p.id), 'Rank #' + p.rank);
    for (const { reserve, options } of reserves) {
      for (const slot of SLOTS) {
        const next = swappedLineup(draft, id, current[slot], reserve.id);
        const option = options.find(o => o.slot === slot);
        if (!next) {
          assert.equal(option, undefined);
          continue;
        }
        assert.ok(option);
        assert.equal(option.starter.id, current[slot]);
        const preview = { ...current, [option.destination]: reserve.id };
        for (const { player, from, to } of option.moves) {
          assert.equal(current[from], player.id);
          preview[to] = player.id;
          reshuffled = true;
        }
        assert.deepEqual(preview, next);
        const saved = actSeasonDraft(draft, {
          type: 'swap', revision: draft.revision, week: 1, starterId: option.starter.id, reserveId: reserve.id,
        }, id, 2);
        assert.deepEqual(saved.lineupSeason!.lineups[id], preview);
        assert.ok(lineupCompare(saved, id, 1)!.reserves.some(r => r.reserve.id === option.starter.id));
      }
    }
  }
  assert.ok(reshuffled);
  assert.deepEqual(draft, original);
});

test('bench points use up to three saved weeks, including zeroes and missing scores', () => {
  const draft = league(1);
  const { reserve } = lineupCompare(draft, 'm0', 2)!.reserves[0];
  const first = draft.lineupSeason!.weeks[0];
  first.scores[reserve.id] = 0;
  const afterOne = lineupCompare(draft, 'm0', 2)!;
  assert.equal(afterOne.span, 'Week 1 points');
  assert.equal(afterOne.metrics.get(reserve.id), '0.00 pts');
  const second = league(2);
  second.lineupSeason!.weeks[0].scores[reserve.id] = -1.01;
  second.lineupSeason!.weeks[1].scores[reserve.id] = 0;
  assert.equal(lineupCompare(second, 'm0', 3)!.metrics.get(reserve.id), '-0.51 avg');
  const fourth = league(4);
  const weeks = fourth.lineupSeason!.weeks;
  for (const [i, value] of [75, 10.02, 0, 1.12].entries()) weeks[i].scores[reserve.id] = value;
  const recent = lineupCompare(JSON.parse(JSON.stringify(fourth)), 'm0', 5)!;
  assert.equal(recent.span, 'Weeks 2–4 average');
  assert.equal(recent.metrics.get(reserve.id), '3.71 avg');
  delete weeks[2].scores[reserve.id];
  assert.equal(lineupCompare(fourth, 'm0', 5)!.metrics.get(reserve.id), 'No data');
});

test('closed, future, missing and quick-format lineups cannot offer changes', () => {
  const draft = league(1);
  assert.equal(lineupCompare(draft, 'm0', 1), null);
  assert.equal(lineupCompare(draft, 'm0', 3), null);
  assert.equal(lineupCompare(draft, 'unknown', 2), null);
  assert.equal(lineupCompare({ ...draft, seasonFormat: undefined }, 'm0', 2), null);
  assert.equal(lineupCompare(league(14), 'm0', 15), null);
});
