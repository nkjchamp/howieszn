import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySeasonCommand as apply, canPickSeasonPlayer, createSeason, DomainError,
  DEFAULT_SEASON_TEAM_COUNT, eligibleSlots, SEASON_DRAFT_ROUNDS, SEASON_TEAM_COUNTS, seasonStandings, SLOTS,
} from '../src/index.ts';
import type { SeasonState, Slot } from '../src/index.ts';

const start = { type: 'start', name: ' Downtown ', teamName: ' City Cats ' } as const;
const draft = (teamCount?: number) => apply(createSeason(), { ...start, teamCount });
const ready = (teamCount?: number) => apply(draft(teamCount), { type: 'autodraft' });

function verifyRosters(state: SeasonState) {
  assert.equal(state.phase, 'lineup');
  const n = state.teams.length;
  assert.equal(state.picks.length, n * 8);
  assert.equal(new Set(state.picks).size, n * 8);
  for (const [seat, team] of state.teams.entries()) {
    assert.equal(team.playerIds.length, 8);
    team.playerIds.forEach((id, i) => assert.equal(id, state.picks[i * n + (i % 2 ? n - 1 - seat : seat)]));
    assert.equal(new Set(Object.values(team.lineup)).size, 6);
    for (const slot of SLOTS) {
      const id = team.lineup[slot];
      assert.ok(id && team.playerIds.includes(id));
      assert.ok(eligibleSlots(state.players.find(p => p.id === id)!).includes(slot));
    }
  }
}

test('setup defaults to twelve and rejects unsupported or non-numeric league sizes', () => {
  assert.deepEqual(SEASON_TEAM_COUNTS, [4, 6, 8, 10, 12, 14, 16, 32]);
  assert.equal(DEFAULT_SEASON_TEAM_COUNT, 12);
  assert.equal(createSeason().teams.length, 12);
  assert.equal(SEASON_DRAFT_ROUNDS, 8);
  for (const bad of [-2, 0, 1, 2, 5, 6.5, 15, 18, 30, 31, 33, 34, NaN, Infinity, '12', '32', null, [8], true]) {
    assert.throws(() => createSeason(bad as number), DomainError);
    assert.throws(() => draft(bad as number), DomainError);
  }
});

test('older setups refresh the pool on start and existing drafts keep their original players', () => {
  const legacy = createSeason(8);
  legacy.players = legacy.players.slice(0, 96);
  legacy.revision = 30;
  const fresh = apply(legacy, start);
  assert.equal(fresh.revision, 31);
  assert.equal(fresh.teams.length, 8);
  assert.deepEqual(fresh.players.slice(0, 96), legacy.players);
  assert.equal(fresh.players.length, createSeason().players.length);
  const expanded = apply(legacy, { ...start, teamCount: 16 });
  assert.equal(expanded.teams.length, 16);
  verifyRosters(apply(expanded, { type: 'autodraft' }));
  legacy.phase = 'draft';
  const existing = apply(legacy, { type: 'autodraft' });
  verifyRosters(existing);
  assert.deepEqual(existing.players, legacy.players);
  assert.equal(existing.teams.length, 8);
  assert.throws(() => apply(existing, { ...start, teamCount: 16 }), DomainError);
});

for (const n of SEASON_TEAM_COUNTS) {
  test(`${n} teams rotate all opponents before reversing rematches and split home and away equally`, () => {
    const { schedule, teams } = createSeason(n);
    assert.equal(teams.length, n);
    assert.equal(schedule.length, 14);
    const ids = teams.map(t => t.id);
    assert.equal(new Set(ids).size, n);
    for (const week of schedule) assert.deepEqual(week.flat().sort(), [...ids].sort());
    for (const id of ids) {
      const games = schedule.map(week => week.find(pair => pair.includes(id))!);
      assert.equal(games.filter(([home]) => home === id).length, 7);
      const opponents = games.map(pair => pair.find(other => other !== id));
      assert.equal(new Set(opponents.slice(0, n - 1)).size, Math.min(n - 1, 14));
      for (let i = n - 1; i < games.length; i++) {
        assert.deepEqual(games[i], [...games[i - n + 1]].reverse());
      }
    }
  });
}

test('setup is immutable, trims valid names, and only accepts a draft before picking', () => {
  const original = createSeason();
  assert.throws(() => apply(original, { ...start, name: ' ' }), DomainError);
  assert.throws(() => apply(original, { ...start, teamName: 'Z'.repeat(41) }), DomainError);
  assert.throws(() => apply(original, { type: 'autodraft' }), DomainError);
  const started = apply(original, start);
  assert.equal(started.name, 'Downtown');
  assert.equal(started.teams[0].name, 'City Cats');
  assert.equal(started.revision, 1);
  assert.deepEqual(original, createSeason());
  assert.throws(() => apply(started, start), DomainError);
  assert.throws(() => apply(started, { type: 'simulate' }), DomainError);
});

for (const n of SEASON_TEAM_COUNTS) {
  test(`${n} teams draft in snake order on manual and automatic paths`, () => {
    let state = draft(n);
    for (let round = 0; round < 8; round++) {
      assert.equal(state.picks.length, round * n + (round % 2 ? n - 1 : 0));
      const playerId = state.players.find(p => canPickSeasonPlayer(state, p.id))!.id;
      state = apply(state, { type: 'pick', playerId });
      assert.equal(state.teams[0].playerIds.at(-1), playerId);
      for (const id of [playerId, 'missing']) {
        assert.equal(canPickSeasonPlayer(state, id), false);
        assert.throws(() => apply(state, { type: 'pick', playerId: id }), DomainError);
      }
    }
    verifyRosters(state);
    const auto = ready(n);
    verifyRosters(auto);
    for (const team of auto.teams) {
      const bench = team.playerIds.filter(id => !Object.values(team.lineup).includes(id));
      assert.deepEqual(bench.map(id => auto.players.find(p => p.id === id)!.position).sort(), ['RB', 'WR']);
    }
  });
}

for (const size of [16, 32]) {
  test(`${size} teams can finish after the manager takes every permitted pick at one position`, () => {
    // A computer team can take a starter, a flex and a reserve at RB or WR.
    // Only the human can use both bench slots at one position.
    const computers = size - 1;
    const players = createSeason(size).players;
    assert.equal(new Set(players.map(p => p.id)).size, players.length);
    for (const pos of ['RB', 'WR']) assert.ok(players.filter(p => p.position === pos).length >= computers * 3 + 5);
    assert.ok(players.filter(p => p.position === 'TE').length >= computers * 2 + 5);
    assert.ok(players.filter(p => p.position === 'QB').length >= computers + 3);
    assert.ok(players.filter(p => p.position === 'K' || p.position === 'DEF').length >= computers + 3);
    for (const position of ['QB', 'WR', 'RB', 'TE', 'K', 'DEF']) {
      let state = draft(size);
      const capacity = ['WR', 'RB', 'TE'].includes(position) ? 5 : 3;
      for (let i = 0; i < capacity; i++) {
        const player = state.players.find(p => p.position === position && canPickSeasonPlayer(state, p.id));
        assert.ok(player);
        state = apply(state, { type: 'pick', playerId: player.id });
      }
      const extra = state.players.find(p => p.position === position && !state.picks.includes(p.id))!;
      assert.ok(extra);
      assert.equal(canPickSeasonPlayer(state, extra.id), false);
      assert.throws(() => apply(state, { type: 'pick', playerId: extra.id }), DomainError);
      verifyRosters(apply(state, { type: 'autodraft' }));
    }
  });
}

test('season lineups enforce eligibility, ownership, uniqueness and history after a bench swap', () => {
  const state = ready();
  const team = state.teams[0];
  const current = team.lineup as Record<Slot, string>;
  const replacement = state.players.find(p =>
    p.position === 'WR' && team.playerIds.includes(p.id) && !Object.values(current).includes(p.id))!;
  const lineup = { ...current, WR: replacement.id };
  const set = (edits: Record<Slot, string>) => apply(state, { type: 'lineup', lineup: edits });
  assert.throws(() => set({ ...current, FLEX: current.WR }), DomainError);
  assert.throws(() => set({ ...current, WR: state.teams[1].lineup.WR! }), DomainError);
  assert.throws(() => set({ ...current, RB: replacement.id }), DomainError);
  assert.throws(() => set({} as Record<Slot, string>), DomainError);
  const result = apply(set(lineup), { type: 'simulate' });
  assert.throws(() => apply(result, { type: 'lineup', lineup: current }), DomainError);
  assert.throws(() => apply(result, { type: 'simulate' }), DomainError);
  const week = result.results[0];
  const replay = apply(state, { type: 'simulate' }).results[0];
  assert.deepEqual(week.scores, replay.scores);
  assert.equal(Math.round(100 * (week.totals.alex - replay.totals.alex)),
    Math.round(100 * (week.scores[replacement.id].total - week.scores[current.WR].total)));
  const second = apply(apply(result, { type: 'advance' }), { type: 'lineup', lineup: current });
  assert.deepEqual(second.results[0].lineups.alex, lineup);
  assert.deepEqual(second.teams[0].lineup, current);
  assert.deepEqual(state.teams[0].lineup, current);
});

for (const n of SEASON_TEAM_COUNTS) {
  test(`${n} teams play 14 full weeks, keep their rosters, finish and reset to 12`, () => {
    let state = ready(n);
    const original = state.teams;
    for (let i = 1; i <= 14; i++) {
      assert.equal(state.week, i);
      assert.throws(() => apply(state, { type: 'advance' }), DomainError);
      state = apply(state, { type: 'simulate' });
      const result = state.results[i - 1];
      assert.equal(Object.keys(result.scores).length, 8 * n);
      for (const score of Object.values(result.scores)) {
        assert.equal(score.provisional, false);
        assert.equal(Math.round(score.total * 100), score.parts.reduce((n, p) => n + Math.round(p.points * 100), 0));
      }
      for (const team of original) {
        const sum = Object.values(team.lineup).reduce((n, id) => n + Math.round(result.scores[id].total * 100), 0);
        assert.equal(result.totals[team.id], sum / 100);
      }
      assert.deepEqual(state.teams, original);
      if (i < 14) state = apply(state, { type: 'advance' });
    }
    assert.equal(state.phase, 'complete');
    assert.throws(() => apply(state, { type: 'advance' }), DomainError);
    assert.throws(() => apply(state, { type: 'simulate' }), DomainError);
    const rows = seasonStandings(state);
    assert.equal(rows.length, n);
    assert.equal(rows[0].rank, 1);
    for (const row of rows) {
      assert.equal(row.wins + row.losses + row.ties, 14);
      const cents = state.results.reduce((sum, week) => sum + Math.round(week.totals[row.teamId] * 100), 0);
      assert.equal(row.pointsFor, cents / 100);
    }
    assert.deepEqual(apply(state, { type: 'reset' }), { ...createSeason(), revision: state.revision + 1 });
  });
}

test('wins outrank ties, ties outrank losses, then points for break ties or yield shared ranks', () => {
  const state = ready(8);
  const totals: Record<string, number> = {};
  state.schedule[0].forEach(([a, b], i) => {
    totals[a] = [10, 10, 12, 30][i];
    totals[b] = [8, 9, 5, 30][i];
  });
  state.results.push({ lineups: {}, scores: {}, totals });
  const rows = seasonStandings(state);
  assert.deepEqual(rows.map(r => r.rank), [1, 2, 2, 4, 4, 6, 7, 8]);
  assert.deepEqual(rows.map(r => r.pointsFor), [12, 10, 10, 30, 30, 9, 8, 5]);
  assert.equal(rows[3].ties, 1);
  // A win plus a loss equals two ties. PF breaks that tie.
  const second = Object.fromEntries(state.teams.map(team => [team.id, 0]));
  for (const [a, b] of state.schedule[1]) {
    if (totals[a] === 12) second[b] = 60;
    if (totals[b] === 12) second[a] = 60;
  }
  state.results.push({ lineups: {}, scores: {}, totals: second });
  const final = seasonStandings(state);
  const split = final.find(r => r.wins === 1 && r.losses === 1 && r.pointsFor === 12)!;
  assert.ok(final.find(r => r.ties === 2)!.rank < split.rank);
});
