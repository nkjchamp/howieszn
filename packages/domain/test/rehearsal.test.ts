import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, canArrangePool, computeMatchup, createFixtureLeague, createNflLeague,
  getCurrentDraftTeam, getPublicView, nflAlive, scorePlayer,
  type Command, type Game, type LeagueState, type NflField, type Position, type StatKey,
} from '../src/index.ts';

function field(): NflField {
  const teams = (['AFC', 'NFC'] as const).flatMap(conference =>
    Array.from({ length: 7 }, (_, i) => ({ code: conference[0] + (i + 1), name: conference + (i + 1), conference, seed: i + 1 })));
  const positions: Position[] = ['QB', 'RB', 'WR', 'TE', 'WR', 'RB', 'K', 'DEF', 'TE', 'WR', 'WR'];
  const players = positions.flatMap((position, i) => teams.map(({ code }, j) => ({
    id: code + '-' + i, name: code + ' ' + position + ' ' + i, nflTeam: code, fixture: false,
    rank: i * teams.length + j + 1, inactive: i === 10, position,
  })));
  return { teams, players, season: 2026, source: 'Test', projected: true, asOf: 10 };
}

function league(mode: 'team' | 'pool' | 'shared' = 'pool', count = 4, rehearsal = true) {
  const managerNames = Array.from({ length: count }, (_, i) => 'Manager ' + i);
  const s = createNflLeague({ id: 'league', name: 'Playoffs', managerNames, field: field(), now: 20, rehearsal });
  return send(s, { type: 'rules.update', rules: { ...s.rules,
    draftDestination: mode === 'pool' ? 'pool' : 'team', benchAllocation: mode === 'shared' ? 'manager' : 'team' } });
}

const round = { type: 'rehearsal.draft', through: 'round' } as const;
const end = { type: 'rehearsal.draft', through: 'end' } as const;
const halftime = { type: 'rehearsal.play', stage: 'halftime' } as const;
const final = { type: 'rehearsal.play', stage: 'final' } as const;
const settle = { type: 'rehearsal.settle' } as const;
const ready = { type: 'rehearsal.ready', ready: true } as const;
const advance = { type: 'round.advance' } as const;
const send = (s: LeagueState, command: Command, actorId = 'alex', now = 100 + s.revision) =>
  applyCommand(s, command, { actorId, now });
const drafted = (s: LeagueState) => send(send(s, { type: 'draft.start' }), end);

test('rehearsal commands require opt-in, never allow an injected score or live refresh, and protect commissioner actions', () => {
  const s = league();
  const live = league('pool', 4, false);
  assert.equal(live.rehearsal, undefined);
  assert.equal(s.fixture, false);
  assert.equal(getPublicView(s, 'sam').rehearsal, true);
  for (const command of [end, halftime, final, settle, ready]) {
    for (const other of [live, createFixtureLeague()]) {
      assert.throws(() => send(other, command), { code: 'REHEARSAL_ONLY' });
    }
    if (command !== ready) assert.throws(() => send(s, command, 'sam'), { code: 'FORBIDDEN' });
  }
  assert.throws(() => send(s, { type: 'nfl.sync', games: [], stats: [], field: { ...field(), asOf: 999 } }),
    { code: 'REHEARSAL_FROZEN' });
  assert.throws(() => send(s, { type: 'fixture.playRound' }), { code: 'FIXTURE_ONLY' });
  assert.throws(() => send(s, { type: 'feed.stats' } as Command), { code: 'FIXTURE_ONLY' });
  assert.throws(() => send(s, end), { code: 'DRAFT_NOT_RUNNING' });
  for (const command of [ready, halftime, settle]) assert.throws(() => send(s, command), { code: 'NOT_ACTIVE' });
  assert.deepEqual(s.games, []);
});

test('a commissioner can finish a partial round or the full draft with real queue priority, turn order, undo and clocks', () => {
  for (const mode of ['pool', 'team', 'shared'] as const) {
    let s = league(mode);
    const teamId = s.draft.order[1];
    const choice = 'N5-4';
    s = send(s, { type: 'draft.queue', teamId, playerIds: [choice] }, 'jordan');
    assert.ok(!getPublicView(s, 'alex').draft.queues[teamId]);
    s = send(s, { type: 'draft.start' });
    assert.throws(() => send(s, end, 'alex', s.draft.clock!.deadlineAt!), { code: 'PICK_EXPIRED' });
    s = send(s, { type: 'draft.pick', teamId: s.draft.order[0], playerId: 'A4-0', expectedPickIndex: 0 });
    s = send(s, round);
    const width = mode === 'team' ? 16 : 4;
    assert.equal(s.draft.picks.length, width);
    assert.equal(s.draft.picks[1].playerId, choice);
    assert.equal(s.draft.picks[1].source, 'autopick');
    assert.equal(getCurrentDraftTeam(s)!.managerId, 'casey');
    assert.equal(s.draft.clock!.deadlineAt, s.audit.at(-1)!.at + 90_000);
    const last = s.draft.picks.at(-1)!;
    s = send(s, { type: 'draft.pause' });
    assert.throws(() => send(s, round), { code: 'DRAFT_NOT_RUNNING' });
    s = send(s, { type: 'draft.undo', expectedPlayerId: last.playerId, expectedPickIndex: last.index, reason: 'Try again' });
    s = send(send(s, { type: 'draft.resume' }), round);
    assert.deepEqual(s.draft.picks.at(-1), last);
    s = send(s, round);
    assert.equal(s.draft.picks.length, 2 * width);
    const complete = send(s, end);
    assert.equal(complete.revision, s.revision + 1);
    assert.equal(complete.phase, 'active');
    assert.equal(complete.draft.clock, undefined);
    assert.equal(new Set(complete.draft.picks.map(p => p.playerId)).size, 128);
    assert.ok(complete.teams.every(t => Object.keys(t.lineup).length === 6));
    assert.deepEqual(complete.games, []);
    assert.throws(() => send(complete, end), { code: 'DRAFT_NOT_RUNNING' });
  }
});

test('ready status is per-manager, survives a reload and clears only for affected edits or a new round', () => {
  let s = drafted(league());
  s = send(send(s, ready), ready, 'sam');
  assert.equal(send(s, ready, 'sam'), s);
  s = send(s, { ...ready, ready: false }, 'sam');
  assert.deepEqual(s.rehearsalReady, ['alex']);
  s = JSON.parse(JSON.stringify(send(s, ready, 'sam')));
  assert.deepEqual(getPublicView(s, 'casey').rehearsalReady, ['alex', 'sam']);
  const owned = s.teams.filter(t => t.managerId === 'alex');
  const rosters = Object.fromEntries(owned.map(t => [t.id, [...t.playerIds]]));
  const [a, b] = owned.map(t => rosters[t.id]);
  [a[7], b[7]] = [b[7], a[7]];
  s = send(s, { type: 'draft.assign', rosters });
  assert.deepEqual(s.rehearsalReady, ['sam']);
  const team = s.teams.find(t => t.managerId === 'sam')!;
  s = send(send(s, ready), { type: 'lineup.set', teamId: team.id, lineup: team.lineup }, 'sam');
  assert.deepEqual(s.rehearsalReady, ['sam', 'alex']);
  s = send(s, { type: 'lineup.set', teamId: team.id, lineup: {} }, 'sam');
  assert.deepEqual(s.rehearsalReady, ['alex']);
  assert.ok(canArrangePool(s, 'alex', 200));
  s = send(s, halftime, 'alex', 200);
  assert.ok(!canArrangePool(s, 'alex', 200));
  assert.throws(() => send(s, ready, 'sam'), { code: 'ROUND_STARTED' });
  assert.throws(() => send(s, { type: 'lineup.set', teamId: team.id, lineup: team.lineup }, 'sam'), { code: 'PLAYER_LOCKED' });
  assert.throws(() => send(s, { type: 'draft.assign', rosters }), { code: 'ASSIGNMENT_LOCKED' });
  assert.throws(() => send(s, settle), { code: 'RESULT_PROVISIONAL' });
});

function checkBox(s: LeagueState, game: Game) {
  for (const [i, code] of game.nflTeams.entries()) {
    const players = s.players.filter(p => p.nflTeam === code);
    const lines = players.map(p => s.stats.find(line => line.gameId === game.id && line.playerId === p.id)!);
    assert.ok(lines.every(Boolean));
    assert.equal(lines.at(-1)!.winBonusEligible, false);
    assert.deepEqual(lines.at(-1)!.stats, {});
    const sum = (key: StatKey) => lines.reduce((n, line) => n + (line.stats[key] ?? 0), 0);
    assert.equal(sum('passingYards'), sum('receivingYards'));
    assert.equal(sum('passingTouchdowns'), sum('receivingTouchdowns'));
    const tds = sum('receivingTouchdowns') + sum('rushingTouchdowns') + sum('defensiveTouchdowns');
    assert.equal(sum('extraPoints'), tds);
    assert.equal(game.scores![i], tds * 7 + sum('fieldGoals') * 3);
  }
}

test('a four-round rehearsal reseeds, scores two halves, transfers rosters and archives all 15 results', () => {
  let s = drafted(league('pool', 16));
  for (let r = 1; r <= 4; r++) {
    const active = s.teams.find(t => !t.eliminatedRound)!;
    const eliminated = s.teams.find(t => t.eliminatedRound);
    assert.deepEqual(s.rehearsalReady, []);
    if (eliminated) assert.throws(() => send(s, ready, eliminated.managerId), { code: 'TEAM_ELIMINATED' });
    s = send(s, ready, active.managerId);
    assert.throws(() => send(s, final), { code: 'NOT_HALFTIME' });
    const live = send(s, halftime);
    const games = live.games.filter(g => g.round === r);
    assert.equal(games.length, [0, 6, 4, 2, 1][r]);
    assert.ok(games.every(g => g.status === 'live' && g.detail === 'Halftime' && g.winner === null));
    assert.ok(games.every(g => g.startsAt === live.roundFirstKickoffAt![r]));
    assert.ok(live.matchups.filter(m => m.round === r).every(m => m.status === 'provisional'));
    assert.throws(() => send(live, halftime), { code: 'ROUND_STARTED' });
    assert.throws(() => send(live, advance), { code: 'ROUND_UNSETTLED' });
    if (r === 1) {
      assert.deepEqual(games.map(g => g.nflTeams), [
        ['A7', 'A2'], ['A6', 'A3'], ['A5', 'A4'], ['N7', 'N2'], ['N6', 'N3'], ['N5', 'N4'],
      ]);
      assert.deepEqual(scorePlayer(live, 'A1-0'), { total: 0, parts: [], provisional: false, issues: [] });
    } else if (r === 4) {
      assert.equal(games[0].nflTeams[0][0], 'A');
      assert.equal(games[0].nflTeams[1][0], 'N');
    } else {
      for (const conference of ['A', 'N']) {
        const seeds = [...nflAlive(live, r - 1)].filter(t => t.startsWith(conference)).sort();
        const paired = games.filter(g => g.nflTeams[0].startsWith(conference));
        assert.deepEqual(paired[0].nflTeams, [seeds.at(-1), seeds[0]]);
        if (r === 2) assert.deepEqual(paired[1].nflTeams, [seeds[2], seeds[1]]);
      }
    }
    s = send(JSON.parse(JSON.stringify(live)), final);
    assert.deepEqual(s, send(live, final));
    assert.throws(() => send(s, final), { code: 'NOT_HALFTIME' });
    for (const game of games) {
      const finished = s.games.find(g => g.id === game.id)!;
      checkBox(live, game);
      checkBox(s, finished);
      assert.equal(finished.startsAt, game.startsAt);
      assert.ok(finished.completedAt! >= finished.startsAt && finished.boxScoreComplete);
      const [away, home] = finished.scores!;
      assert.ok(away >= game.scores![0] && home >= game.scores![1] && away !== home);
      assert.equal(finished.winner, game.nflTeams[away > home ? 0 : 1]);
    }
    const pending = s.matchups.filter(m => m.round === r);
    assert.ok(pending.every(m => ['ready', 'tied'].includes(m.status)));
    if (pending.some(m => m.status === 'ready')) s = send(s, settle);
    for (const m of pending.filter(m => m.status === 'tied')) {
      s = send(s, { type: 'matchup.settle', matchupId: m.id, winnerTeamId: m.teamIds[0], reason: 'League draw' });
    }
    assert.ok(s.matchups.every(m => m.status === 'settled' && m.capturedPlayerIds.length === 8 * 2 ** (m.round - 1)));
    s = send(s, advance);
  }
  assert.equal(s.phase, 'archived');
  assert.equal(s.games.length, 13);
  assert.equal(s.matchups.length, 15);
  assert.ok(s.matchups.every(m => m.status === 'settled' && m.winnerTeamId));
  assert.equal(new Set(s.teams.find(t => !t.eliminatedRound)!.playerIds).size, 128);
  assert.deepEqual(s.rehearsalReady, []);
  assert.throws(() => send(s, halftime), { code: 'NOT_ACTIVE' });
  const reset = send(s, { type: 'draft.reset' });
  assert.equal(reset.phase, 'setup');
  assert.deepEqual(reset.teams, league('pool', 16).teams);
  assert.equal(reset.matchups.length, 8);
  assert.equal(reset.games.length, 0);
  assert.equal(reset.stats.length, 0);
});

test('a batch confirms only decided results, preserves custom scoring and leaves tied matchups for manual resolution', () => {
  const lobby = league();
  const rules = structuredClone(lobby.rules);
  for (const rule of Object.values(rules.scoring.base)) rule.enabled = false;
  rules.scoring.positions.WR = { receptions: { enabled: true, mode: 'points', value: 2 } };
  let s = drafted(send(lobby, { type: 'rules.update', rules }));
  const [tie, manual] = s.matchups;
  for (const id of tie.teamIds) {
    const team = s.teams.find(t => t.id === id)!;
    s = send(s, { type: 'lineup.set', teamId: id, lineup: {} }, team.managerId);
  }
  s = send(send(s, halftime), final);
  const receiver = s.stats.find(f => f.stats.receptions && s.players.find(p => p.id === f.playerId)!.position === 'WR')!;
  assert.equal(scorePlayer(s, receiver.playerId).total, 2 * receiver.stats.receptions!);
  assert.equal(computeMatchup(s, tie.id).status, 'tied');
  const chosen = computeMatchup(s, manual.id).winnerTeamId ?? manual.teamIds[0];
  s = send(s, { type: 'matchup.settle', matchupId: manual.id, winnerTeamId: chosen, reason: 'Already checked' });
  s = send(s, settle);
  assert.equal(s.matchups[1].settlementReason, 'Already checked');
  assert.equal(s.matchups[0].winnerTeamId, null);
  assert.ok(s.matchups.every(m => m.status === 'settled' || m.status === 'tied'));
  assert.throws(() => send(s, settle), { code: 'NO_READY_RESULTS' });
  assert.throws(() => send(s, advance), { code: 'ROUND_UNSETTLED' });
  assert.throws(() => send(s, { type: 'matchup.settle', matchupId: tie.id, reason: 'Missing decision' }), { code: 'NEEDS_RESOLUTION' });
});

test('a rehearsal can refresh its NFL snapshot in the lobby without accepting live scores', () => {
  const s = league();
  const fresh = field();
  fresh.asOf++;
  [fresh.teams[0].seed, fresh.teams[1].seed] = [2, 1];
  const command = { type: 'nfl.refresh', field: fresh } as const;
  const updated = send(s, command);
  assert.equal(updated.rehearsal, true);
  assert.deepEqual(updated.byeTeams?.['1'], ['A2', 'N1']);
  assert.deepEqual(updated.games, []);
  assert.throws(() => send(updated, { type: 'nfl.sync', games: [], stats: [] }), { code: 'REHEARSAL_FROZEN' });
  const complete = drafted(updated);
  assert.throws(() => send(complete, command), { code: 'RULES_LOCKED' });
  const live = send(complete, halftime);
  assert.deepEqual(live.games[0].nflTeams, ['A7', 'A1']);
  assert.deepEqual(send(live, { type: 'draft.reset' }).nfl, updated.nfl);
});

test('a reset clears transfers, pool splits and readiness and keeps the custom path through the bracket', () => {
  for (const mode of ['pool', 'team', 'shared'] as const) {
    const s = league(mode);
    const custom = send(s, { type: 'bracket.set', teamIds: s.teams.map(t => t.id).reverse() });
    const lobby = send(custom, { type: 'draft.clock', seconds: mode === 'shared' ? 0 : 60 });
    const first = send(send(drafted(lobby), ready), halftime);
    let played = send(send(first, final), settle);
    for (const match of played.matchups.filter(m => m.status === 'tied')) {
      played = send(played, { type: 'matchup.settle', matchupId: match.id, winnerTeamId: match.teamIds[0], reason: 'Draw' });
    }
    const advanced = send(played, advance);
    assert.deepEqual(advanced.matchups.slice(8).flatMap(m => m.teamIds), played.matchups.map(m => m.winnerTeamId));
    for (const state of [first, advanced]) {
      const restored = send(state, { type: 'draft.reset' });
      for (const key of ['id', 'name', 'phase', 'round', 'rules', 'nfl', 'rehearsal', 'teams', 'managers', 'rehearsalReady',
        'games', 'stats', 'roundFirstKickoffAt', 'byeTeams', 'matchups', 'customBracket'] as const) {
        assert.deepEqual(restored[key], lobby[key], key);
      }
      assert.deepEqual(restored.draft, { ...lobby.draft, resetRevision: restored.revision });
      const again = send(drafted(restored), halftime);
      assert.notDeepEqual(again.stats, first.stats);
      assert.deepEqual(send(again, final), send(JSON.parse(JSON.stringify(again)), final));
    }
  }
});
