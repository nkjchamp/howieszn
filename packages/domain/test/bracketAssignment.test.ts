import assert from 'node:assert/strict';
import test from 'node:test';
import { assignBracket, randomBracketStart } from '../src/bracketAssignment.ts';
import {
  actSeasonDraft, advanceSeasonDraft, seasonDraftMemberAt, seasonDraftTurn,
  seasonDraftView, startSeasonDraft, type SeasonDraftCommand,
} from '../src/seasonDraft.ts';
import { sampleBoard } from '../src/rehearsalResults.ts';

const players = (count: number) => Array.from({ length: count }, (_, i) => ({ id: 'm' + i, name: 'Manager ' + i }));
const start = randomBracketStart;
const now = Date.UTC(2027, 2, 14);

test('one uniform shuffle gives every supported bracket size an equal, permanent share', () => {
  for (const count of [2, 4, 8, 16, 32, 64]) {
    const members = players(count);
    const calls: number[] = [];
    const deal = assignBracket('bracket', members, start, now, n => { calls.push(n); return 0; });
    assert.deepEqual(calls, Array.from({length: 63}, (_, i) => 64 - i));
    assert.equal(deal.status, 'complete');
    assert.equal(deal.assignment, 'random');
    assert.equal(deal.turnEndsAt, null);
    assert.equal(seasonDraftTurn(deal), null);
    assert.equal(deal.picks.length, 64);
    assert.deepEqual(deal.picks.map(p => p.assetId), [...deal.assets.slice(1), deal.assets[0]].map(a => a.id));
    assert.equal(new Set(deal.picks.map(p => p.assetId)).size, 64);
    for (const [i, p] of deal.picks.entries()) {
      assert.equal(p.source, 'random');
      assert.equal(p.at, now);
      assert.equal(p.memberId, seasonDraftMemberAt(deal, i));
    }
    for (const m of members) assert.equal(deal.picks.filter(p => p.memberId === m.id).length, 64 / count);
    assert.equal(advanceSeasonDraft(deal, now + 86400000), deal);
    assert.throws(() => actSeasonDraft(deal, { type: 'auto', revision: deal.revision }, null, now), /ended/);
    for (const viewer of [members[0].id, null]) {
      const view = seasonDraftView(deal, viewer);
      assert.deepEqual(view.picks, deal.picks);
      assert.deepEqual(Object.keys(view.queues), viewer ? [viewer] : []);
    }
    members[0].name = 'Changed';
    assert.equal(deal.members[0].name, 'Manager 0');
  }
});

test('spread transfers, pushes and outright wins leave the original draw intact', () => {
  const deal = assignBracket('bracket', players(64), start, now, n => n - 1);
  const before = structuredClone(deal);
  const [opening, adjacent] = sampleBoard(deal, [], 'spread').games;
  const { home, away, id } = opening;
  assert.match(away!.name, /play-in winner/);
  for (const [rules, awayScore, reason, owner] of [
    ['spread', 77, 'transfer', away!.memberId],
    ['spread', 74, 'push', home.memberId],
    ['outright', 77, 'outright', home.memberId],
  ] as const) {
    const board = sampleBoard(deal, [
      { gameId: id, homeScore: 80, awayScore },
      { gameId: adjacent.id, homeScore: 83, awayScore: 70 },
    ], rules);
    assert.equal(board.games[0].winnerId, home.id);
    assert.equal(board.games[0].reason, reason);
    assert.equal(board.games[0].ownerId, owner);
    const secondRound = board.games.find(g => g.round === 2)!;
    assert.equal(secondRound.home.id, home.id);
    assert.equal(secondRound.home.memberId, owner);
  }
  assert.deepEqual(deal, before);
});

test('play-in names may resolve while the same slot stays with its original manager', () => {
  const deal = assignBracket('bracket', players(8), start, now, () => 0);
  const playIn = deal.assets.find(a => a.name.includes('play-in winner'))!;
  const owner = deal.picks.find(p => p.assetId === playIn.id)!.memberId;
  const resolved = { ...deal, assets: deal.assets.map(a => a === playIn ? { ...a, name: 'Tamarack College' } : a) };
  const opponent = sampleBoard(resolved, [], 'outright').games.find(g => g.away?.id === playIn.id)!.away!;
  assert.equal(opponent.name, 'Tamarack College');
  assert.equal(opponent.memberId, owner);
  const corrupted = structuredClone(deal);
  corrupted.picks[0].assetId = corrupted.picks[1].assetId;
  assert.throws(() => sampleBoard(corrupted, [], 'spread'), /duplicated/);
});

test('a draw has no client override and cannot fall through to a regular draft', () => {
  const four = players(4);
  const unused = () => assert.fail('A rejected request must not draw any slots.');
  assert.throws(() => assignBracket('season-long', four, start, now, unused), /only available/);
  assert.throws(() => assignBracket('bracket', players(3), start, now, unused), /manager count/);
  assert.throws(() => assignBracket('bracket', [four[0], four[0]], start, now, unused), /distinct/);
  for (const override of [{seed:1}, {assignment:undefined}, {seconds:30}, {deadline:now+60}, {style:'snake'},
    {autoFinish:false}, {seasonFormat:'lineup'}, {slots:['slot-1']}]) {
    const cmd = {...start, ...override} as Extract<SeasonDraftCommand, {type:'start'}>;
    assert.throws(() => assignBracket('bracket', four, cmd, now, unused), /only available/);
  }
  assert.throws(() => startSeasonDraft('bracket', four, start, now), /random/i);
  for (const invalid of [-1,64,0.5,NaN]) {
    assert.throws(() => assignBracket('bracket', four, start, now, () => invalid), /draw failed/);
  }
});

test('the solo rehearsal also shuffles the full field', () => {
  const deal = assignBracket('bracket', players(8), start, now);
  assert.deepEqual(new Set(deal.picks.map(p => p.assetId)), new Set(deal.assets.map(a => a.id)));
});
