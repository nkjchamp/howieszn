import assert from 'node:assert/strict';
import test from 'node:test';
import { createNflLeague, eligibleSlots, fitRoster, type Player, type Position } from '../src/index.ts';
import { splitDraftPools } from '../src/pool.ts';

// Two teams per manager. Pick order intentionally disagrees with league scoring.
function league() {
  const teams = (['AFC', 'NFC'] as const).flatMap(conference =>
    Array.from({ length: 7 }, (_, i) => ({ conference, seed: i + 1, name: conference + i, code: conference[0] + i })));
  const positions: Position[] = ['QB', 'WR', 'RB', 'TE', 'DEF', 'WR', 'RB'];
  const players = positions.flatMap((position, round) => Array.from({ length: 16 }, (_, i): Player => {
    const id = round + '-' + i;
    return { id, name: id, position, fixture: false, nflTeam: 'N3', rank: round * 16 + i + 1,
      regularSeason: { games: 1, stats: {} } };
  }));
  const state = createNflLeague({ name: 'Playoffs', id: 'playoffs', now: 0,
    managerNames: Array.from({ length: 8 }, (_, i) => 'Manager ' + i),
    field: { season: 2026, source: 'test', asOf: 1, projected: true, teams, players } });
  state.rules.draftDestination = 'pool';
  state.draft.picks = players.map((p, index) => ({
    index, playerId: p.id, teamId: state.teams[index % 16].id, round: Math.floor(index / 8) + 1, source: 'manager',
  }));
  return state;
}

test('a pool pairs the better Wild Card receiver with the lower-scoring QB using league rules', () => {
  const state = league();
  state.players[0].regularSeason!.stats = { passingYards: 250 };
  state.players[8].regularSeason!.stats = { passingYards: 100 };
  state.players[16].regularSeason!.stats = { receptions: 6 };
  state.players[24].regularSeason!.stats = { receivingYards: 40 };
  const boosted = structuredClone(state);
  boosted.rules.scoring.positions.WR = { receptions: { ...state.rules.scoring.base.receptions, value: 1.5 } };
  splitDraftPools(state);
  splitDraftPools(boosted);
  const paired = (s: typeof state) => s.teams.find(t => t.lineup.SFLEX === '0-8')!.lineup.WR;
  assert.equal(paired(state), '1-8');
  assert.equal(paired(boosted), '1-0');
  assert.deepEqual(state.draft.picks, boosted.draft.picks);
});

test('Wild Card backup placement covers a bye through FLEX and protects an inactive starter without starting reserves', () => {
  const state = league();
  state.players[16].nflTeam = 'A0'; // Bye for the starting WR. The second WR can move from FLEX.
  state.players[48].inactive = true;
  state.players[96].position = 'TE';
  const original = structuredClone(state);
  splitDraftPools(state);
  splitDraftPools(original);
  assert.deepEqual(state, original);
  const byeTeam = state.teams.find(t => t.playerIds.includes('1-0'))!;
  const inactiveTeam = state.teams.find(t => t.playerIds.includes('3-0'))!;
  assert.notEqual(byeTeam.id, inactiveTeam.id);
  assert.ok(byeTeam.playerIds.includes('6-8'));
  assert.ok(inactiveTeam.playerIds.includes('6-0'));
  const members = new Map(state.players.map(p => [p.id, p]));
  for (const t of [byeTeam, inactiveTeam]) {
    assert.ok(fitRoster(t.playerIds.map(id => members.get(id)!).filter(p => p.nflTeam !== 'A0' && !p.inactive)));
    assert.deepEqual(t.lineup, t.lineups[1]);
    for (const [slot, id] of Object.entries(t.lineup)) {
      assert.ok(!id.startsWith('6-'));
      assert.ok(eligibleSlots(members.get(id)!).some(s => s === slot));
    }
  }
});

test('an equally balanced reserve bye goes to the roster that cannot use the available backup', () => {
  const state = league();
  state.players[16].nflTeam = 'A0'; // WR can be replaced via FLEX.
  state.players[48].nflTeam = 'A0'; // TE needs another TE.
  state.players[104].nflTeam = 'A0';
  splitDraftPools(state);
  const wrTeam = state.teams.find(t => t.playerIds.includes('1-0'))!;
  const teTeam = state.teams.find(t => t.playerIds.includes('3-0'))!;
  assert.ok(wrTeam.playerIds.includes('6-0'));
  assert.ok(teTeam.playerIds.includes('6-8'));
});
