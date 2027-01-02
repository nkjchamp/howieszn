import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceSeasonDraft, assignBracket, randomBracketStart, sampleBoard, startSeasonDraft, type SampleResult,
} from '@howieszn/domain';
import { bracketRace, controlRule, nextOpponent } from '../src/bracketRace.ts';
import { tournamentModel } from '../src/tournamentModel.ts';

function completed(n: number, random = false) {
  const members = Array.from({ length: n }, (_, i) => ({ id: String(i), name: 'Manager ' + i }));
  if (random) return assignBracket('bracket', members, randomBracketStart, 0, upper => Math.floor(upper / 2));
  return advanceSeasonDraft(startSeasonDraft('bracket', members, {
    type: 'start', seconds: 0, deadline: 1, autoFinish: true, style: 'snake',
  }, 0), 1);
}

const east = { gameId: 'play-in-slot-61', homeScore: 74, awayScore: 81 };
const transfer = { gameId: 'bracket-1-1', homeScore: 80, awayScore: 77 };
const push = { gameId: 'bracket-1-2', homeScore: 83, awayScore: 77 };

test('a posted transfer tells both managers where the winner went, even with older and replayed scores', () => {
  const draft = completed(64);
  const frozen = structuredClone(draft);
  const results = [east, transfer, transfer];
  const board = sampleBoard(draft, results, 'spread');
  const { home, away } = board.games[0];
  const incoming = bracketRace(draft, board, results, away!.memberId);
  const previous = bracketRace(draft, board, results, home.memberId);
  assert.deepEqual(incoming.history.map(x => x.outcome), ['took', 'slot']);
  assert.equal(incoming.history[0].winner.name, home.name);
  assert.equal(incoming.history[0].loser.name, incoming.history[1].winner.name);
  assert.equal(incoming.history[1].score, '81–74');
  assert.equal(incoming.managers.find(x => x.id === away!.memberId)?.takeovers, 1);
  assert.equal(incoming.schedule[0].teams[0].id, home.id);
  assert.equal(incoming.left, 1);
  assert.equal(previous.left, 0);
  assert.deepEqual(previous.history.map(x => x.outcome), ['gave']);
  const legacy = bracketRace(draft, sampleBoard(draft, [transfer], 'spread'), [transfer], away!.memberId);
  assert.deepEqual(legacy.history.map(x => x.outcome), ['took']);
  assert.deepEqual(draft, frozen);
});

test('a team can change hands again without rewriting the first transfer', () => {
  const draft = completed(64);
  const results = [east, transfer, push, { ...transfer, gameId: 'bracket-2-1' }, transfer];
  const board = sampleBoard(draft, results, 'spread');
  const first = board.games[0];
  const second = board.games.find(g => g.id === 'bracket-2-1')!;
  const original = bracketRace(draft, board, results, first.home.memberId);
  const interim = bracketRace(draft, board, results, first.ownerId!);
  const latest = bracketRace(draft, board, results, second.ownerId!);
  assert.deepEqual(original.history.map(x => x.outcome), ['gave']);
  assert.deepEqual(interim.history.map(x => x.outcome), ['gave', 'took', 'slot']);
  assert.equal(interim.left, 0);
  assert.equal(latest.history[0].winner.memberId, first.ownerId);
  assert.equal(latest.schedule[0].teams[0].id, first.home.id);
  assert.equal(latest.managers.filter(m => m.takeovers === 1).length, 2);
});

test('a play-in, outright win, exact push or same-manager game never counts as a takeover', () => {
  const draft = completed(4);
  for (const rule of ['spread', 'outright'] as const) {
    const scores = [push, east];
    const board = sampleBoard(draft, scores, rule);
    const protectedSide = bracketRace(draft, board, scores, board.games[1].home.memberId);
    const losingSide = bracketRace(draft, board, scores, board.games[1].away!.memberId);
    assert.equal(protectedSide.history.at(-1)?.outcome, 'kept');
    assert.equal(losingSide.history.at(-1)?.outcome, 'out');
    assert.ok(protectedSide.managers.every(m => !m.takeovers));
  }
  const results = [east, transfer, push, { ...transfer, gameId: 'bracket-2-1' }];
  const board = sampleBoard(draft, results, 'spread');
  const row = bracketRace(draft, board, results, board.games[0].ownerId!);
  assert.deepEqual(row.history.map(h => h.outcome), ['both', 'kept', 'took', 'slot']);
  assert.equal(row.managers.reduce((sum, m) => sum + m.takeovers, 0), 1);
});

test('pregame thresholds reflect the manager’s side, switching to outright and waiting for a play-in', () => {
  const draft = completed(64);
  for (const rules of ['spread', 'outright'] as const) {
    const board = sampleBoard(draft, [], rules);
    const rule = (owner: string) => controlRule(bracketRace(draft, board, [], owner).schedule[0]);
    const game = board.games[1];
    assert.match(rule(board.games[0].home.memberId), /play-in/);
    assert.match(rule(game.home.memberId), rules === 'spread' ? /Win by 6\+/ : /Win to advance/);
    assert.match(rule(game.away!.memberId), rules === 'spread' ? /lose by 1–5/ : /Win to advance/);
  }
});

test('follow the fixed path to a future matchup, even when games finish out of order', () => {
  const draft = completed(64);
  const scores = [push];
  const board = sampleBoard(draft, scores, 'spread');
  const { rounds } = tournamentModel(board);
  const path = nextOpponent(rounds, board.games[1])!;
  assert.equal(path.next.number, 33);
  assert.deepEqual(path.opponent, { awaiting: 'Game 1 winner' });
  assert.equal(path.open?.id, transfer.gameId);
  assert.equal(nextOpponent(rounds, board.games[0]), null);
  const updated = sampleBoard(draft, [push, east, transfer], 'spread');
  const next = nextOpponent(tournamentModel(updated).rounds, updated.games[1])!;
  assert.equal(next.open?.id, 'bracket-2-1');
  assert.deepEqual(next.opponent, { side: { ...updated.games[0].home, memberId: updated.games[0].ownerId } });
});

test('standings follow the actual champion including transfers in the title game, for both assignment methods', () => {
  const results: SampleResult[] = [];
  for (let round = 1; round <= 6; round++) {
    for (let i = 1; i <= 64 / 2 ** round; i++) {
      results.push({ gameId: 'bracket-' + round + '-' + i, homeScore: 80, awayScore: round === 6 ? 77 : 60 });
    }
  }
  for (const n of [2, 4, 8, 16, 32, 64]) for (const random of [false, true]) {
    const draft = completed(n, random);
    const board = sampleBoard(draft, results, 'spread');
    const { rounds } = tournamentModel(board);
    const champion = board.champion!;
    const race = bracketRace(draft, board, results, champion.memberId);
    assert.equal(race.managers[0].id, champion.memberId);
    assert.equal(race.managers[0].left, 1);
    assert.ok(race.managers.slice(1).every(m => m.left === 0));
    assert.equal(race.schedule[0].status, 'champion');
    assert.deepEqual(race.schedule[0].teams, [champion]);
    assert.equal(race.history[0].number, 63);
    if (n === 64) assert.equal(race.history[0].outcome, 'took');
    assert.equal(nextOpponent(rounds, board.games.at(-1)!), null);
  }
});
