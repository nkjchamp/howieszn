import assert from 'node:assert/strict';
import test from 'node:test';
import { handlers } from './game.mjs';
import { eligible, lineScore, opponent, pointValue, week18SafetyCutoff } from './field.mjs';
import { fitLine, normalizeRoster, rosterSpec } from './roster.mjs';
import { defaultScoring } from './scoring.mjs';

const clubs = 'DEN NE JAX PIT HOU BUF LAC SEA CHI PHI CAR LAR SF WSH IND BAL MIA CIN KC CLE LV NYJ TEN GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
const hour = 3_600_000;
const kickoff = p => Date.UTC(2027, 0, [1, 10, 16, 23, 31, 45][p - 17], 18);
const teams = {
  17: clubs, 18: clubs,
  19: [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13].map(i => clubs[i]),
  20: [0, 1, 3, 5, 7, 8, 10, 12].map(i => clubs[i]),
  21: [0, 3, 7, 10].map(i => clubs[i]),
  22: [clubs[0], clubs[7]],
};

// Exercise the asynchronous provider boundary without opening a network connection.
function setup() {
  const clock = {
    now: kickoff(17) - hour, stale: false, partial: false, missingBox: false,
    field: { teams: clubs.slice(0, 14), byes: [clubs[0], clubs[7]] },
    players: Array.from({ length: 512 }, (_, i) => ({
      id: 'espn-' + (1000 + i), rank: i + 1, name: 'Player ' + i, team: clubs[i % 32],
      position: ['WR', 'QB', 'RB', 'TE'][Math.floor(i / 32) % 4], inactive: false, average: 12,
    })),
    points: {}, eliminated: [],
  };
  const source = {
    async fetchPool(scoring) { return clock.rank ? clock.rank(scoring) : clock.players; },
    async fetchField() { return clock.field; },
    async fetchEliminated() {
      if (clock.offline) throw Error('Standings unavailable');
      return clock.eliminated;
    },
    async fetchWeek(period) {
      const slate = teams[period];
      const games = Array.from({ length: slate.length / 2 }, (_, i) => {
        const startsAt = kickoff(period) + (i ? hour : 0);
        const status = clock.now < startsAt ? 'scheduled' : clock.now < startsAt + 3 * hour ? 'live' : 'final';
        const away = slate[2 * i], home = slate[2 * i + 1];
        return {
          id: 'espn-game-' + (period * 100 + i), away, home, startsAt, status,
          scores: status === 'scheduled' ? null : [27, 14], winner: status === 'final' ? away : null,
          complete: status === 'final' && !(i === 0 && clock.missingBox),
        };
      });
      if (period === 18 && clock.week18Published !== undefined) games.length = clock.week18Published;
      return {
        period, asOf: clock.now - (clock.stale ? 181_000 : 0), games, points: clock.points, facts: clock.facts,
        partial: clock.partial || games.length < slate.length / 2, complete: games.length > 0 && games.every(g => g.status === 'final'),
      };
    },
  };
  return { clock, ...handlers(source, () => clock.now) };
}

async function lobby(api, format = 'team') {
  let g = await api.createGame({ advance: 4, size: 6, week: 17, format }, 'Commissioner');
  for (const name of ['Challenger', 'Dakota', 'Morgan', 'Jordan', 'Lee', 'Sam']) g = await api.joinGame(g, name);
  return g;
}
const start = { type: 'start' };
const finish = { type: 'finish' };
const advance = period => ({ type: 'advance', period });
const settings = config => ({ type: 'settings', config });
const filter = enabled => ({ type: 'exclude-eliminated', enabled });

function addSpecialists(api) {
  for (const [i, team] of clubs.entries()) {
    api.clock.players.push(
      { id: 'def-' + team, team, name: team + ' Defense', position: 'DEF', rank: i * 2 + 1, inactive: false },
      { id: 'espn-' + (2000 + i), team, name: 'Kicker ' + i, position: 'K', rank: i * 2 + 2, inactive: false },
    );
  }
}

test('only the commissioner can change scoring in an unlocked lobby, including a legacy room', async () => {
  const api = setup();
  addSpecialists(api);
  const room = await api.joinGame(await api.createGame({ maxManagers: 2 }), 'Guest');
  delete room.config.scoring;
  const saved = JSON.stringify(room);
  const host = await api.viewGame(room, 0);
  assert.deepEqual(host.scoringDefaults, defaultScoring());
  assert.deepEqual(host.config.scoring, defaultScoring());
  const scoring = defaultScoring();
  scoring.positions.TE = { receptions: { enabled: true, value: 1.5, mode: 'points' } };
  await assert.rejects(api.applyAction(room, 1, settings({ scoring })), /commissioner/);
  for (const bad of [null, {}, { ...scoring, positions: { SUPERFLEX: {} } }, { ...scoring, bonuses: { rushing100: '3' } }]) {
    await assert.rejects(api.applyAction(room, 0, settings({ scoring: bad })), { public: true });
    await assert.rejects(api.createGame({ scoring: bad }), { public: true });
  }
  const edited = await api.applyAction(room, 0, settings({ scoring }));
  assert.notEqual(edited.poolVersion, room.poolVersion);
  assert.equal(edited.players['espn-1096'].average, null);
  const reopened = await api.applyAction(JSON.parse(JSON.stringify(edited)), 0, settings({ style: 'linear' }));
  const guest = await api.viewGame(reopened, 1);
  assert.deepEqual(guest.config.scoring, scoring);
  assert.ok(!Object.hasOwn(guest, 'scoringDefaults'));
  const reset = await api.applyAction(edited, 0, settings({ scoring: defaultScoring() }));
  assert.deepEqual(reset.config.scoring, defaultScoring());
  api.clock.rank = rules => {
    assert.deepEqual(rules, scoring);
    return api.clock.players.map(p => p.id === 'espn-1096' ? { ...p, rank: 1, average: 26 } : { ...p, rank: p.rank + 1 });
  };
  const draft = await api.applyAction(reopened, 0, start);
  assert.equal(draft.available[0], 'espn-1096');
  assert.equal(draft.players['espn-1096'].average, 26);
  await assert.rejects(api.applyAction(draft, 0, settings({ scoring: defaultScoring() })), /lock/);
  api.clock.now = kickoff(17);
  await assert.rejects(api.applyAction(room, 0, settings({ scoring })), /kickoff/);
  assert.equal(JSON.stringify(room), saved);
});

test('identical drafts score the same NFL facts independently, with no premature win or leaked box score', async () => {
  const api = setup();
  const { clock, applyAction, viewGame } = api;
  const room = await api.joinGame(await api.createGame({ maxManagers: 2, roster: { WR: 1 } }), 'Sam');
  const scoring = defaultScoring();
  scoring.positions.WR = { receptions: { enabled: true, value: 1.5, mode: 'points' } };
  scoring.base.nflTeamWins.enabled = true;
  scoring.bonuses.receiving100 = 3;
  scoring.bonuses.combined100 = 2;
  const draft = async lobby => applyAction(await applyAction(lobby, 0, start), 0, finish);
  const custom = await draft(await applyAction(room, 0, settings({ scoring })));
  const legacy = await draft(room);
  delete legacy.config.scoring;
  assert.deepEqual(custom.picks, legacy.picks);
  clock.facts = {
    'espn-1000': { team: 'DEN', stats: { receptions: 4, receivingYards: 100 }, winBonusEligible: true },
    'espn-1001': { team: 'NE', stats: { receptions: 2 }, winBonusEligible: true },
    'espn-1002': { team: 'JAX', stats: { receivingTouchdowns: 4 }, winBonusEligible: true },
  };
  clock.points = { 'espn-1000': 12, 'espn-1001': 1, 'espn-1002': 24 };
  clock.now = kickoff(17) + hour;
  const [a, b] = await Promise.all([viewGame(custom, 1), viewGame(legacy, 0)]);
  assert.deepEqual(a.live.points, { 'espn-1000': 21, 'espn-1001': 3 });
  assert.deepEqual(b.live.points, { 'espn-1000': 12, 'espn-1001': 1 });
  for (const view of [a, b]) assert.ok(!Object.hasOwn(view.live, 'facts'));
  clock.now = kickoff(17) + 5 * hour;
  const facts = clock.facts;
  clock.facts = undefined;
  await assert.rejects(applyAction(custom, 0, advance(17)), /final/);
  const old = await applyAction(legacy, 0, advance(17));
  assert.deepEqual(old.weeks[0].results.map(s => s.total), [1200, 100]);
  clock.facts = facts;
  const posted = await applyAction(custom, 0, advance(17));
  assert.deepEqual(posted.weeks[0].results.map(s => s.total), [2600, 300]);
  assert.equal(clock.points['espn-1000'], 12);
  assert.equal(custom.weeks.length, 0);
});

test('custom scoring determines the cut, playoff results and champion under the same saved rules', async () => {
  const { clock, createGame, joinGame, applyAction, viewGame } = setup();
  const scoring = defaultScoring();
  scoring.positions.WR = { receptions: { enabled: true, value: 2, mode: 'points' } };
  scoring.bonuses.receiving100 = 5;
  scoring.bonuses.combined100 = 1;
  const rankings = [];
  clock.rank = value => { rankings.push(value); return clock.players; };
  let g = await createGame({ maxManagers: 3, roster: { WR: 1 }, playoffRoster: { WR: 1, BN: 1 }, scoring });
  for (const name of ['Taylor', 'Riley']) g = await joinGame(g, name);
  g = await applyAction(await applyAction(g, 0, start), 0, finish);
  const milestone = { receptions: 2, receivingYards: 100 };
  clock.facts = {
    'espn-1000': { team: 'DEN', stats: { receivingTouchdowns: 1 }, winBonusEligible: true },
    'espn-1001': { team: 'NE', stats: { receptions: 5 }, winBonusEligible: true },
    'espn-1002': { team: 'JAX', stats: milestone, winBonusEligible: true },
  };
  for (const p of [17, 18]) {
    clock.now = kickoff(p) + 5 * hour;
    g = await applyAction(g, 0, advance(p));
    assert.deepEqual(g.weeks.at(-1).results.map(s => s.total), [600, 1000, 2000]);
  }
  assert.deepEqual(g.finalists, [2, 1]); // Default half-PPR would advance seats 2 and 0.
  g = await applyAction(g, 0, advance(19));
  assert.deepEqual(rankings, [scoring, scoring, scoring]); // Creation and both drafts.
  g = await applyAction(g, 0, finish);
  for (let p = 19; p <= 22; p++) {
    const favorite = g.draw.find(i => g.teams[i].line.length);
    const [id] = g.teams[favorite].line;
    clock.facts = { [id]: { team: g.players[id].team, stats: milestone, winBonusEligible: true } };
    clock.now = kickoff(p) + 5 * hour;
    const current = await viewGame(g, 1);
    assert.equal(pointValue(current, id), 2000);
    g = await applyAction(g, 0, advance(p));
    const pair = g.history.at(-1).find(pair => pair.ids.includes(favorite));
    assert.equal(pair.winner, favorite);
    assert.equal(pair.scores[pair.ids.indexOf(favorite)].total, 2000);
    assert.ok(pair.captured.length > 0);
    g = JSON.parse(JSON.stringify(g));
  }
  assert.equal(g.phase, 'champion');
  assert.deepEqual(g.config.scoring, scoring);
  assert.equal(g.teams[g.champion].roster.length, 32);
  assert.ok(!JSON.stringify(g).includes('"facts"'));
});

test('skipping setup uses the same five starters and two reserves in both drafts', async () => {
  const api = setup();
  addSpecialists(api);
  const defaults = { QB: 0, RB: 1, WR: 1, TE: 1, FLEX: 1, SUPERFLEX: 1, K: 0, DEF: 0, KDEF: 0, BN: 2 };
  let g = await api.createGame({ label: 'Sunday crew', week: 17 });
  assert.equal(g.config.size, 7);
  assert.equal(g.config.matchRegularSeason, true);
  assert.deepEqual(g.config.roster, defaults);
  assert.deepEqual(g.config.playoffRoster, defaults);
  for (const name of ['Sam', 'Taylor', 'Alex', 'Drew']) g = await api.joinGame(g, name);
  g = await api.applyAction(g, 0, start);
  assert.equal(g.available.length, 512);
  await assert.rejects(api.applyAction(g, 0, { type: 'pick', id: 'def-DEN' }), /available/);
  await assert.rejects(api.applyAction(g, 0, { type: 'pick', id: 'espn-2000' }), /available/);
  g = await api.applyAction(g, 0, finish);
  for (const m of g.managers) {
    assert.equal(m.roster.length, 7);
    assert.equal(m.line.length, 5);
    assert.ok(fitLine(defaults, m.line, g.players));
  }
  for (const p of [17, 18]) {
    api.clock.now = kickoff(p) + 5 * hour;
    g = await api.applyAction(g, 0, advance(p));
  }
  g = await api.applyAction(g, 0, advance(19));
  assert.equal(g.reserved.length, 4 * 7);
  assert.equal(g.turns.length, 4 * 21);
  assert.ok(g.available.every(id => !['K', 'DEF'].includes(g.players[id].position)));
  g = await api.applyAction(g, 0, finish);
  assert.equal(g.phase, 'playoff');
  assert.ok(g.teams.every(t => t.roster.length === 7 && fitLine(defaults, t.line, g.players)));
});

test('an earlier lobby can opt into K, DEF or K/DEF Flex without changing any saved seat', async () => {
  const api = setup();
  const old = await api.joinGame(await api.createGame({ maxManagers: 2 }), 'Guest');
  for (const r of [old.config.roster, old.config.playoffRoster]) {
    for (const key of ['K', 'DEF', 'KDEF']) delete r[key];
  }
  const saved = JSON.stringify(old);
  addSpecialists(api);
  const preview = await api.viewGame(old, 0);
  assert.equal(preview.players['def-DEN'].position, 'DEF');
  assert.notEqual(preview.poolVersion, old.poolVersion);
  assert.equal((await api.viewGame(old, 0)).poolVersion, preview.poolVersion);
  for (const [slot, kickers, defenses] of [['K', 32, 0], ['DEF', 0, 32], ['KDEF', 32, 32]]) {
    const room = await api.applyAction(old, 0, settings({ roster: { [slot]: 1, BN: 1 } }));
    assert.deepEqual(room.managers, old.managers);
    assert.deepEqual(room.config.roster, room.config.playoffRoster);
    const g = await api.applyAction(JSON.parse(JSON.stringify(room)), 0, start);
    const count = pos => g.available.filter(id => g.players[id].position === pos).length;
    assert.equal(count('K'), kickers);
    assert.equal(count('DEF'), defenses);
  }
  assert.equal(JSON.stringify(old), saved);
});

test('K/DEF Flex accepts both positions, respects elimination and kickoff, and posts only the starter', async () => {
  const api = setup();
  addSpecialists(api);
  api.clock.eliminated = ['JAX'];
  let g = await api.createGame({ maxManagers: 2, style: 'linear', roster: { KDEF: 1, BN: 1 } });
  g = await api.applyAction(await api.joinGame(g, 'Sam'), 0, start);
  g = await api.applyAction(g, 0, filter(true));
  const pick = id => ({ type: 'pick', id });
  await assert.rejects(api.applyAction(g, 0, pick('def-JAX')), /eliminated/);
  await assert.rejects(api.applyAction(g, 0, pick('espn-2002')), /eliminated/);
  for (const [i, id] of ['def-DEN', 'espn-2002', 'espn-2003', 'def-HOU'].entries()) {
    g = await api.applyAction(g, i % 2, pick(id));
  }
  assert.deepEqual(g.managers[0].line, ['def-DEN']);
  assert.deepEqual(g.managers[1].line, ['espn-2002']);
  const swap = { type: 'swap', period: 17, out: 'def-DEN', id: 'espn-2003' };
  const moved = await api.applyAction(g, 0, swap);
  assert.deepEqual(moved.managers[0].line, ['espn-2003']);
  api.clock.now = kickoff(17);
  await assert.rejects(api.applyAction(g, 0, swap), /locked/);
  api.clock.points = { 'def-DEN': 11, 'espn-2002': 8, 'espn-2003': 15, 'def-HOU': 7 };
  const visible = await api.viewGame(g, 0);
  assert.equal(lineScore(visible, visible.managers[0]).total, 1100);
  api.clock.now += 5 * hour;
  const week = await api.applyAction(g, 0, advance(17));
  assert.deepEqual(week.weeks[0].results.map(r => r.total), [1100, 800]);
});

test('specialist supply is checked on joining and again before launch', async () => {
  const api = setup();
  addSpecialists(api);
  const room = await api.createGame({ roster: { K: 1, DEF: 1, KDEF: 1 } });
  let g = room;
  for (let i = 1; i < 21; i++) g = await api.joinGame(g, 'Manager ' + i);
  await assert.rejects(api.joinGame(g, 'Extra'), /32 kickers and 32 defenses/);
  await assert.rejects(api.applyAction(g, 0, settings({ roster: { DEF: 2 } })), /32 defenses/);
  api.clock.players = api.clock.players.filter(p => p.position !== 'K');
  await assert.rejects(api.applyAction(g, 0, start), /kickers/);
  assert.equal(g.phase, 'lobby');
});

for (const format of ['pool', 'team']) test(format + ' playoffs can add defenses despite a 14-club field and absorb them after Wild Card', async () => {
  const api = setup();
  addSpecialists(api);
  let g = await api.createGame({ week: 18, maxManagers: 2, format, roster: { K: 1 }, playoffRoster: { DEF: 1, BN: 1 } });
  g = await api.applyAction(await api.joinGame(g, 'Sam'), 0, start);
  g = await api.applyAction(g, 0, finish);
  assert.ok(g.managers.every(m => g.players[m.line[0]].position === 'K'));
  api.clock.now = kickoff(18) + 5 * hour;
  g = await api.applyAction(g, 0, advance(18));
  g = await api.applyAction(g, 0, advance(19));
  assert.equal(g.shortHanded, true);
  assert.equal(g.available.filter(id => id.startsWith('def-')).length, 14);
  assert.ok(g.available.every(id => g.players[id].position !== 'K'));
  assert.equal(g.reserved.length, 2);
  g = await api.applyAction(g, 0, finish);
  assert.equal(g.picks.filter(p => p.id.startsWith('def-')).length, 14);
  const starters = g.teams.flatMap(t => t.line);
  assert.equal(starters.length, 12);
  assert.ok(starters.every(id => id.startsWith('def-') && eligible(g, id)));
  api.clock.points = Object.fromEntries(starters.map(id => [id, 3]));
  api.clock.now = kickoff(19) + 5 * hour;
  g = await api.applyAction(g, 0, advance(19));
  assert.equal(g.history[0].flatMap(pair => pair.scores).reduce((n,s) => n + s.total, 0), 3600);
  assert.equal(g.teams.flatMap(t => t.roster).filter(id => id.startsWith('def-')).length, 14);
  assert.ok(g.teams.some(t => t.inherited.some(id => id.startsWith('def-'))));
});

test('playoffs follow regular slots across saves until customized and can be linked again', async () => {
  const api = setup();
  const initial = await api.createGame({ roster: { WR: 1, BN: 1 } });
  assert.deepEqual(initial.config.playoffRoster, initial.config.roster);
  const room = await api.joinGame(initial, 'Friend');
  const edit = (g, patch) => api.applyAction(JSON.parse(JSON.stringify(g)), 0, settings(patch));
  const linked = await edit(room, { roster: { RB: 1, SUPERFLEX: 1, BN: 2 } });
  assert.deepEqual(linked.config.playoffRoster, linked.config.roster);
  const separate = await edit(linked, { matchRegularSeason: false });
  const edited = await edit(separate, { roster: { WR: 3 } });
  assert.deepEqual(edited.config.playoffRoster, linked.config.roster);
  const relinked = await edit(edited, { matchRegularSeason: true });
  const saved = await edit(relinked, { week: 18 });
  const viewed = await api.viewGame(saved, 1);
  assert.equal(viewed.config.matchRegularSeason, true);
  assert.deepEqual(viewed.config.playoffRoster, normalizeRoster({ WR: 3 }));
  const oldEditor = await edit(saved, { playoffRoster: { TE: 2 } });
  assert.equal(oldEditor.config.matchRegularSeason, false);
  assert.deepEqual(oldEditor.config.playoffRoster, normalizeRoster({ TE: 2 }));
  await assert.rejects(edit(room, { matchRegularSeason: 'false' }), { public: true });
  await assert.rejects(edit(room, { roster: { WR: 1, BN: 14 } }), /playoff team/);
  await assert.rejects(api.applyAction(room, 1, settings({ matchRegularSeason: false })), /commissioner/);
});

test('editing legacy lobbies preserves implicit Superflex rules and independently saved equal rosters', async () => {
  const api = setup();
  const room = await lobby(api);
  const old = await api.applyAction(room, 0, settings({ style: 'linear' }));
  assert.deepEqual(rosterSpec(old.config), normalizeRoster({ SUPERFLEX: 4, BN: 2 }));
  assert.deepEqual(rosterSpec(old.config, true), normalizeRoster({ SUPERFLEX: 6, BN: 2 }));
  const same = normalizeRoster({ RB: 1, WR: 2 });
  Object.assign(old.config, { roster: same, playoffRoster: same, size: 3 });
  const edited = await api.applyAction(old, 0, settings({ roster: { QB: 1 } }));
  assert.deepEqual(edited.config.playoffRoster, same);
});

test('new leagues default to one pool per manager and saved per-team leagues keep their format', async () => {
  const api = setup();
  const room = await api.createGame({ label: 'Sunday crew', week: 17 }, 'Coach');
  assert.equal(room.config.format, 'pool');
  const joined = await api.joinGame(room, 'Friend');
  assert.equal((await api.viewGame(joined, 1)).config.format, 'pool');
  const custom = await api.applyAction(joined, 0, settings({ format: 'team' }));
  const restored = JSON.parse(JSON.stringify(custom));
  const edited = await api.applyAction(restored, 0, settings({ style: 'linear' }));
  assert.equal((await api.viewGame(edited, 1)).config.format, 'team');
  assert.equal((await api.createGame({ format: 'team' }, 'Coach')).config.format, 'team');
});

test('the commissioner can resize and reschedule a lobby without changing claimed seats', async () => {
  const api = setup();
  const room = await lobby(api);
  const before = room.managers.slice(0, 7);
  const options = { week: 18, maxManagers: 7, advance: 2, method: 'record', format: 'pool', style: 'linear' };
  await assert.rejects(api.applyAction(room, 2, settings(options)), /commissioner/);
  await assert.rejects(api.applyAction(room, 0, settings({ maxManagers: 6 })), /everyone/);
  const reduced = await api.applyAction(room, 0, settings(options));
  assert.deepEqual(reduced.managers, before);
  assert.equal(reduced.deadline, kickoff(18));
  assert.equal(room.deadline, kickoff(17));
  assert.equal(reduced.week, 18);
  assert.equal(reduced.createdAt, room.createdAt);
  assert.equal(reduced.poolVersion, room.poolVersion);
  assert.deepEqual(reduced.config, { ...room.config, ...options, count: 7 });
  await assert.rejects(api.joinGame(reduced, 'Late'), /full/);
  const expanded = await api.applyAction(JSON.parse(JSON.stringify(reduced)), 0, settings({ maxManagers: 10 }));
  const joined = await api.joinGame(expanded, 'Newcomer');
  const visible = await api.viewGame(joined);
  assert.deepEqual(visible.managers.slice(0, 7), before);
  assert.equal(visible.managers[7].name, 'Newcomer');
  assert.equal(visible.config.count, 8);
  assert.equal(visible.config.maxManagers, 10);
  const draft = await api.applyAction(joined, 0, start);
  assert.deepEqual(draft.turns.slice(0, 9).map(t => t.seat), [0, 1, 2, 3, 4, 5, 6, 7, 0]);
  await assert.rejects(api.applyAction(draft, 0, settings({ style: 'snake' })), /lock/);
  api.clock.now = kickoff(17);
  await assert.rejects(api.applyAction(room, 0, settings({ week: 18 })), /kickoff/);
  await assert.rejects(api.applyAction(joined, 0, settings({ week: 17 })), /Kickoff/);
});

test('invalid settings and stale schedules leave the saved lobby intact', async () => {
  const api = setup();
  const room = await lobby(api);
  const saved = JSON.stringify(room);
  for (const config of [
    {}, { count: 8 }, { size: 7 }, { maxManagers: 33 }, { week: 16 }, { method: 'random' },
    { format: 'shared' }, { style: 'custom' }, { advance: 3 }, { maxManagers: 7, advance: 8 },
    { roster: { BN: 1 } }, { roster: { QB: 1.5 } }, { playoffRoster: { P: 1 } },
    { roster: { QB: 19 } }, // Not enough QBs for seven managers.
    { playoffRoster: { WR: 1, BN: 14 } }, // More slots than the smallest possible 14-club field.
    { advance: 16, roster: { FLEX: 5 }, playoffRoster: { FLEX: 4 } }, // Keepers cannot fit.
  ]) await assert.rejects(api.applyAction(room, 0, settings(config)), { public: true });
  api.clock.stale = true;
  await assert.rejects(api.applyAction(room, 0, settings({ week: 18 })), /fresh/);
  assert.equal(JSON.stringify(room), saved);
});

test('only the commissioner can move an undrafted league off a closed week, preserving seats, plans and rules', async () => {
  const api = setup();
  const initial = await lobby(api);
  const room = await api.applyAction(initial, 0, { type: 'draft-plan', plan: {
    ...initial.draftPlans.opening, order: [3, 2, 1, 0, 4, 5, 6], seconds: 3600, scheduledAt: api.clock.now + 5000,
  } });
  const draft = await api.applyAction(room, 0, start);
  const move = { type: 'start-week', week: 18 };
  await assert.rejects(api.applyAction(draft, 0, move), /locks/);
  api.clock.now = kickoff(17);
  await assert.rejects(api.applyAction(room, 1, move), /commissioner/);
  await assert.rejects(api.applyAction(room, 0, { ...move, advance: 2 }), /Only the start week/);
  await assert.rejects(api.applyAction(room, 0, { ...move, week: 19 }), /settings/);
  await assert.rejects(api.applyAction(room, 0, settings({ week: 18 })), /kickoff/);
  const moved = await api.applyAction(room, 0, move);
  assert.deepEqual(moved, { ...room, config: { ...room.config, week: 18 }, week: 18, deadline: kickoff(18) });
  await assert.rejects(api.applyAction(moved, 0, { ...move, week: 17 }), /Kickoff/);
  const joined = await api.joinGame(moved, 'Returning');
  assert.deepEqual(joined.draftPlans.opening.order, [3, 2, 1, 0, 4, 5, 6, 7]);
  api.clock.now = kickoff(18);
  await assert.rejects(api.applyAction(room, 0, move), /Kickoff/);
});

test('Week 18 accepts setup and joins before times are published but a real draft needs all 16 kickoffs', async () => {
  const api = setup();
  const room = await lobby(api);
  api.clock.week18Published = 0;
  const status = await api.status();
  assert.deepEqual(status.pendingWeeks, [18]);
  assert.deepEqual(status.weeks.map(w => w.week), [17]);
  assert.equal(status.kickoff, kickoff(17));
  const created = await api.createGame({ week: 18 }, 'Coach');
  const edited = await api.applyAction(room, 0, settings({ week: 18 }));
  const moved = await api.applyAction(room, 0, { type: 'start-week', week: 18 });
  for (const pending of [created, edited, moved]) {
    assert.equal(pending.week, 18);
    assert.equal(pending.schedulePending, true);
    assert.equal(pending.deadline, week18SafetyCutoff);
    assert.equal(await api.resolveSchedule(pending), null);
  }
  api.clock.now = kickoff(17) + hour;
  api.clock.week18Published = 8;
  const underway = await api.status();
  assert.equal(underway.ready, true);
  assert.equal(underway.kickoff, null);
  assert.deepEqual(underway.pendingWeeks, [18]);
  const saved = JSON.parse(JSON.stringify(moved));
  const joined = await api.joinGame(saved, 'Late');
  const custom = await api.applyAction(joined, 0, settings({ method: 'record' }));
  const planned = await api.applyAction(custom, 0, { type: 'draft-plan', plan: {
    ...custom.draftPlans.opening, scheduledAt: api.clock.now + hour,
  } });
  const pendingView = await api.viewGame(planned, 1);
  assert.equal(pendingView.schedulePending, true);
  assert.equal(pendingView.live, null);
  await assert.rejects(api.applyAction(planned, 0, start), /schedule/);
  api.clock.week18Published = 16;
  const confirmed = await api.resolveSchedule(planned);
  assert.equal(planned.schedulePending, true);
  assert.equal(await api.resolveSchedule(confirmed), null);
  assert.deepEqual(confirmed.draftPlans, planned.draftPlans);
  assert.deepEqual(confirmed.managers, planned.managers);
  assert.deepEqual((await api.status()).pendingWeeks, []);
  const draft = await api.applyAction(planned, 0, start);
  assert.equal(draft.phase, 'draft');
  for (const result of [confirmed, await api.viewGame(planned, 1), await api.joinGame(planned, 'Another'), draft]) {
    assert.equal(result.schedulePending, undefined);
    assert.equal(result.deadline, kickoff(18));
    assert.equal(result.config.method, 'record');
  }
});

test('an unpublished schedule cannot extend a confirmed deadline or reopen entry after the safety cutoff', async () => {
  const api = setup();
  const room = await lobby(api);
  const move = { type: 'start-week', week: 18 };
  const confirmed = await api.applyAction(room, 0, move);
  api.clock.week18Published = 0;
  await assert.rejects(api.applyAction(confirmed, 0, settings({ advance: 2 })), /schedule/);
  api.clock.stale = true;
  await assert.rejects(api.applyAction(room, 0, move), /schedule/);
  api.clock.stale = false;
  const pending = await api.applyAction(room, 0, move);
  api.clock.now = week18SafetyCutoff - 1;
  assert.deepEqual((await api.status()).pendingWeeks, [18]);
  api.clock.now = week18SafetyCutoff;
  assert.deepEqual((await api.status()).pendingWeeks, []);
  await assert.rejects(api.joinGame(pending, 'Too late'), /closed/);
  await assert.rejects(api.applyAction(room, 0, move), /schedule/);
  api.clock.week18Published = 16;
  assert.equal((await api.joinGame(pending, 'In time')).deadline, kickoff(18));
  api.clock.now = kickoff(18);
  await assert.rejects(api.joinGame(pending, 'Too late'), /closed/);
  await assert.rejects(api.applyAction(pending, 0, start), /Kickoff/);
});

test('new claims and the refreshed draft pool must satisfy positional demand', async () => {
  const api = setup();
  const limitQuarterbacks = limit => {
    let left = limit;
    api.clock.players = api.clock.players.map(p => p.position === 'QB' && --left < 0 ? { ...p, position: 'WR' } : p);
  };
  limitQuarterbacks(2);
  const g = await api.createGame({ roster: { QB: 1 }, advance: 2 });
  const two = await api.joinGame(g, 'Sam');
  await assert.rejects(api.joinGame(two, 'Third'), /positions/);
  limitQuarterbacks(1);
  await assert.rejects(api.applyAction(two, 0, start), /positions/);
  const revised = await api.applyAction(two, 0, settings({ roster: { SUPERFLEX: 1 } }));
  assert.equal((await api.applyAction(revised, 0, start)).turns.length, 2);
});

test('elimination preferences apply per manager to manual picks, best available and draft completion', async () => {
  const api = setup();
  api.clock.eliminated = ['DEN', 'JAX', 'PIT', 'HOU'];
  const room = await api.joinGame(await api.createGame({ maxManagers: 2, style: 'linear' }), 'Riley');
  await assert.rejects(api.applyAction(room, 0, filter(true)));
  const draft = await api.applyAction(room, 0, start);
  await assert.rejects(api.applyAction(draft, 1, filter('yes')));
  let g = await api.applyAction(draft, 0, filter(true));
  assert.equal(g.managers[0].excludeEliminated, true);
  assert.ok(!g.managers[1].excludeEliminated);
  assert.equal((await api.viewGame(g, 0)).managers[0].excludeEliminated, true);
  assert.equal((await api.viewGame(g, 1)).managers[0].excludeEliminated, undefined);
  assert.equal(g.managers[0].excludeEliminated, true);
  assert.deepEqual(g.available, draft.available);
  const first = g.available[0];
  await assert.rejects(api.applyAction(g, 0, { type: 'pick', id: first }), /eliminated/);
  const unfiltered = await api.applyAction(g, 0, filter(false));
  assert.equal((await api.applyAction(unfiltered, 0, { type: 'pick', id: first })).picks[0].id, first);
  g = await api.applyAction(JSON.parse(JSON.stringify(g)), 0, { type: 'auto' });
  assert.equal(g.players[g.picks[0].id].team, 'NE');
  g = await api.applyAction(g, 1, { type: 'pick', id: first });
  assert.equal(g.managers[1].roster[0], first);
  g = await api.applyAction(g, 0, finish);
  assert.ok(g.managers[0].roster.every(id => !api.clock.eliminated.includes(g.players[id].team)));
  assert.equal(g.players[g.managers[1].roster[1]].team, 'JAX');
  assert.equal(g.phase, 'week');
  // These NFL players still score in regular-season qualification.
  api.clock.now = kickoff(17) + 5 * hour;
  api.clock.points[first] = 9.5;
  const scored = await api.applyAction(g, 0, advance(17));
  assert.equal(scored.managers[1].total, 950);
});

test('a standings outage keeps the draft open and preserves previously verified exclusions', async () => {
  const api = setup();
  api.clock.offline = true;
  let g = await api.applyAction(await lobby(api), 0, start);
  await assert.rejects(api.applyAction(g, 0, filter(true)), /unavailable/);
  assert.equal((await api.applyAction(g, 0, { type: 'auto' })).picks[0].id, g.available[0]);
  api.clock.offline = false;
  api.clock.eliminated = null;
  await assert.rejects(api.applyAction(g, 0, filter(true)), /unavailable/);
  api.clock.eliminated = ['DEN'];
  assert.deepEqual((await api.viewGame(g)).eliminated, ['DEN']);
  g = await api.applyAction(g, 0, filter(true));
  api.clock.offline = true;
  assert.equal((await api.applyAction(g, 0, { type: 'auto' })).picks[0].id, g.available[1]);
  api.clock.offline = false;
  api.clock.eliminated = ['DEN', 'NE'];
  assert.equal((await api.applyAction(g, 0, { type: 'auto' })).picks[0].id, g.available[2]);
});

test('a filter cannot stall a required slot when a draft is forced to finish', async () => {
  const api = setup();
  api.clock.eliminated = ['DEN'];
  api.clock.players = api.clock.players.map(p => p.position === 'QB' && p.team !== 'DEN' ? { ...p, position: 'WR' } : p);
  const room = await api.joinGame(await api.createGame({ maxManagers: 2, roster: { QB: 1 } }), 'Morgan');
  const draft = await api.applyAction(room, 0, start);
  const g = await api.applyAction(draft, 0, filter(true));
  await assert.rejects(api.applyAction(g, 0, { type: 'auto' }), /filter/);
  const forced = await api.applyAction(g, 0, finish);
  assert.ok(forced.managers.every(m => m.line.length === 1 && forced.players[m.line[0]].position === 'QB'));
  api.clock.now = kickoff(17);
  assert.deepEqual((await api.viewGame(g)).picks, forced.picks);
});

test('standings that arrive during kickoff cannot change the forced picks on reconnect', async () => {
  const api = setup();
  api.clock.eliminated = ['DEN'];
  const room = await api.joinGame(await api.createGame({ maxManagers: 2, roster: { SUPERFLEX: 1 } }), 'Sam');
  const draft = await api.applyAction(await api.applyAction(room, 0, start), 0, filter(true));
  const atKickoff = handlers({
    async fetchWeek() { throw Error('Late feed'); },
    async fetchEliminated() {
      api.clock.now = kickoff(17);
      return ['DEN', 'NE'];
    },
  }, () => api.clock.now);
  const during = await atKickoff.viewGame(draft, 0);
  const after = await api.viewGame(draft, 1);
  assert.equal(during.phase, 'week');
  assert.deepEqual(during.picks, after.picks);
  assert.equal(during.players[during.picks[0].id].team, 'NE');
  assert.equal(draft.picks.length, 0);
});

test('an optional cap counts the host and only joined managers enter the draft', async () => {
  const api = setup();
  const host = await api.createGame({}, 'Casey');
  assert.equal(host.config.maxManagers, 32);
  assert.equal((await api.viewGame(host)).managers.length, 1);
  await assert.rejects(api.applyAction(host, 0, start));
  await assert.rejects(api.applyAction(host, 0, { ...start, fill: true }));
  const two = await api.joinGame(host, 'Taylor');
  assert.deepEqual((await api.viewGame(two)).managers.map(m => m.name), ['Casey', 'Taylor']);
  await assert.rejects(api.applyAction(two, 0, start));
  await assert.rejects(api.applyAction(two, 0, { ...start, advance: 4 }));
  await assert.rejects(api.applyAction(two, 0, { ...start, fill: true, advance: 2 }));
  const draft = await api.applyAction(two, 0, { ...start, advance: 2 });
  assert.equal(draft.config.advance, 2);
  assert.equal(draft.config.count, 2);
  assert.equal(draft.config.maxManagers, 32);
  assert.equal(draft.turns.length, 14);
  assert.deepEqual(draft.managers.map(m => m.name), ['Casey', 'Taylor']);
  assert.equal(two.config.advance, 4);
  await assert.rejects(api.joinGame(draft, 'Late'));
});

test('custom caps reject excess entrants and support odd head-to-head schedules', async () => {
  const api = setup();
  for (const maxManagers of [1, 33, 2.5, '3']) {
    await assert.rejects(api.createGame({ maxManagers }, 'Casey'));
  }
  await assert.rejects(api.createGame({ maxManagers: 3, advance: 4 }, 'Casey'));
  let g = await api.createGame({ maxManagers: 3, method: 'record' }, 'Casey');
  assert.equal(g.config.advance, 2);
  g = await api.joinGame(g, 'Lee');
  g = await api.joinGame(g, 'Sam');
  await assert.rejects(api.joinGame(g, 'Morgan'));
  g = await api.applyAction(g, 0, start);
  assert.equal(g.turns.length, 21);
  assert.equal(g.managers.length, 3);
  assert.deepEqual([0, 1, 2].map(i => opponent(g, i, 17)), [null, 2, 1]);
  assert.deepEqual([0, 1, 2].map(i => opponent(g, i, 18)), [2, null, 0]);
  g = await api.applyAction(g, 0, finish);
  api.clock.now = kickoff(17) + 5 * hour;
  g = await api.applyAction(g, 0, advance(17));
  assert.deepEqual(g.managers.map(m => m.t), [0, 1, 1]);
  api.clock.now = kickoff(18) + 5 * hour;
  g = await api.applyAction(g, 0, advance(18));
  assert.deepEqual(g.managers.map(m => m.t), [1, 1, 2]);
  assert.equal(g.finalists.length, 2);
  assert.equal(g.released.length, 7);
  assert.ok(g.teams.every(t => g.finalists.includes(t.seat)));
});

test('an undersubscribed cut requires explicit confirmation of a supported field', async () => {
  const api = setup();
  let g = await api.createGame({ maxManagers: 12, advance: 8 }, 'Casey');
  for (const name of ['Taylor', 'Lee', 'Terry', 'Mika']) g = await api.joinGame(g, name);
  await assert.rejects(api.applyAction(g, 0, start));
  for (const advance of [1, 3, 5, 8]) await assert.rejects(api.applyAction(g, 0, { ...start, advance }));
  await assert.rejects(api.applyAction(g, 1, { ...start, advance: 4 }));
  const draft = await api.applyAction(g, 0, { ...start, advance: 4 });
  assert.equal(draft.config.count, 5);
  assert.equal(draft.config.maxManagers, 12);
  assert.equal(draft.config.advance, 4);
  assert.equal(draft.turns.length, 35);
});

test('old lobbies preserve seats while new drafts ignore their vacant slots', async () => {
  const api = setup();
  const host = await api.createGame({ count: 7, advance: 2, size: 6 }, 'Casey');
  assert.equal(host.config.maxManagers, 7);
  const old = JSON.parse(JSON.stringify(host));
  delete old.config.maxManagers;
  const two = await api.joinGame(old, 'Taylor');
  assert.equal((await api.viewGame(two)).managers.length, 2);
  await assert.rejects(api.applyAction(two, 0, { ...start, fill: true }));
  const draft = await api.applyAction(two, 0, start);
  assert.equal(draft.config.count, 2);
  assert.deepEqual(draft.managers.map(m => m.name), ['Casey', 'Taylor']);
  assert.equal(draft.turns.length, 12);
  assert.equal(two.managers.length, 7);
});

test('a saved draft with automated seats retains its original turns after a restart', async () => {
  const api = setup();
  const old = await api.applyAction(await lobby(api), 0, start);
  delete old.config.maxManagers;
  for (let i = 2; i < 7; i++) Object.assign(old.managers[i], { bot: true, name: 'Bot ' + (i + 1) });
  const saved = JSON.stringify(old);
  assert.equal((await api.viewGame(old)).managers.length, 7);
  const picked = await api.applyAction(old, 0, { type: 'auto' });
  const resumed = await api.applyAction(JSON.parse(JSON.stringify(picked)), 1, { type: 'auto' });
  assert.equal(JSON.stringify(old), saved);
  assert.deepEqual(resumed.picks.map(p => p.seat), [0, 1, 2, 3, 4, 5, 6, 6, 5, 4, 3, 2]);
  assert.equal(resumed.turns[resumed.picks.length].seat, 1);
  const week = await api.applyAction(resumed, 0, finish);
  assert.equal(week.picks.length, 42);
  assert.equal(week.managers[6].roster.length, 6);
});

test('32 managers need 256 distinct players and a full keeper field skips the playoff draft', async () => {
  const api = setup();
  let g = await api.createGame({ size: 8, advance: 16, format: 'pool' }, 'Host');
  for (let i = 1; i < 32; i++) g = await api.joinGame(g, 'Player ' + i);
  await assert.rejects(api.joinGame(g, 'Extra'));
  const pool = api.clock.players;
  api.clock.players = [...pool.slice(0, 255), pool[223]];
  await assert.rejects(api.applyAction(g, 0, start));
  assert.equal(g.phase, 'lobby');
  api.clock.players = pool;
  g = await api.applyAction(g, 0, start);
  assert.equal(g.turns.length, 256);
  g = await api.applyAction(g, 0, finish);
  assert.equal(new Set(g.picks.map(p => p.id)).size, 256);
  for (const p of [17, 18]) {
    api.clock.now = kickoff(p) + 5 * hour;
    g = await api.applyAction(g, 0, advance(p));
  }
  assert.equal(g.finalists.length, 16);
  g = await api.applyAction(g, 0, advance(19));
  assert.equal(g.phase, 'playoff');
  assert.equal(g.reserved.length, 128);
  assert.equal(g.turns.length, 0);
  assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 128);
});

for (const format of ['team', 'pool']) test(format + ' draft respects independent opening and playoff lineups, keeper costs and swaps', async () => {
  const api = setup();
  const { applyAction, clock } = api;
  const room = await api.joinGame(await api.createGame({ maxManagers: 2 }), 'Riley');
  let g = await applyAction(room, 0, settings({ week: 18, style: 'linear', format, roster: { QB: 1, RB: 1, BN: 1 } }));
  g = await applyAction(g, 0, settings({ playoffRoster: { QB: 1, TE: 1, BN: 2 } }));
  assert.equal(g.config.size, 3);
  g = await applyAction(g, 0, start);
  assert.deepEqual(g.turns.map(t => t.round), [1, 1, 2, 2, 3, 3]);
  // Each manager takes two quarterbacks. Their last pick must fill the RB slot.
  for (const n of [1033, 1034, 1035, 1036]) {
    g = await applyAction(g, g.turns[g.picks.length].seat, { type: 'pick', id: 'espn-' + n });
  }
  await assert.rejects(applyAction(g, 0, { type: 'pick', id: 'espn-1001' }), /required position/);
  g = await applyAction(g, 0, { type: 'pick', id: 'espn-1065' });
  g = await applyAction(g, 1, { type: 'pick', id: 'espn-1066' });
  assert.deepEqual(g.managers[0].line, ['espn-1033', 'espn-1065']);
  const swap = { type: 'swap', period: 18, id: 'espn-1035' };
  await assert.rejects(applyAction(g, 0, { ...swap, out: 'espn-1065' }), /slot/);
  g = await applyAction(g, 0, { ...swap, out: 'espn-1033' });
  clock.points = { 'espn-1033': 50, 'espn-1035': 9, 'espn-1065': 2.5 };
  clock.now = kickoff(18) + 5 * hour;
  g = await applyAction(g, 0, advance(18));
  assert.equal(g.weeks[0].results[0].total, 1150);
  assert.equal(g.weeks.length, 1);
  const held = g.managers.flatMap(m => m.roster);
  g = await applyAction(g, 0, advance(19));
  assert.equal(g.openingPicks.length, 6);
  assert.equal(g.turns.length, 16 * 4 - 6);
  assert.deepEqual(g.reserved.map(p => p.id).sort(), [...held].sort());
  assert.equal(g.shortHanded, false);
  await assert.rejects(applyAction(g, 0, filter(true)));
  for (const seat of [0, 1]) {
    const costs = g.reserved.filter(p => p.seat === seat);
    assert.deepEqual(costs.map(p => p.round), format === 'team' ? [4, 4, 4] : [30, 31, 32]);
    assert.ok(costs.every(p => g.teams[p.team].keepers.includes(p.id)));
  }
  // Team zero has a QB keeper. Reserve another QB and draft a Wild Card TE.
  const extra = [];
  while (extra.length < 2) {
    const turn = g.turns[g.picks.length];
    if (turn.team !== 0) {
      g = await applyAction(g, turn.seat, { type: 'auto' });
      continue;
    }
    const position = extra.length ? 'TE' : 'QB';
    const id = g.available.find(id => eligible(g, id) && g.players[id].position === position);
    extra.push(id);
    g = await applyAction(g, turn.seat, { type: 'pick', id });
  }
  g = await applyAction(g, 0, finish);
  assert.equal(g.phase, 'playoff');
  assert.ok(g.teams.every(t => t.roster.length === 4 && t.line.length <= 2));
  assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 64);
  assert.deepEqual(g.teams[0].line, ['espn-1033', extra[1]]);
  const change = { type: 'swap', period: 19, team: 0, id: extra[0] };
  await assert.rejects(applyAction(g, 0, { ...change, out: extra[1] }), /slot/);
  g = await applyAction(g, 0, { ...change, out: 'espn-1033' });
  assert.deepEqual(g.teams[0].line, extra);
  clock.now = kickoff(19) + 5 * hour;
  clock.points = { [extra[0]]: 11, [extra[1]]: 2 };
  g = await applyAction(g, 0, advance(19));
  assert.equal(g.teams[0].roster.length, 8);
  for (const team of g.teams.filter(t => !t.out)) {
    const positions = team.line.map(id => g.players[id].position);
    assert.ok(positions.every(p => p === 'QB' || p === 'TE'));
    assert.equal(new Set(positions).size, positions.length);
  }
});

test('a keeper who cannot start under the playoff rules still costs a slot and the draft can finish', async () => {
  const api = setup();
  let g = await api.createGame({
    maxManagers: 2, week: 18, roster: { QB: 2 }, playoffRoster: { RB: 1, WR: 1 },
  });
  g = await api.joinGame(g, 'Casey');
  g = await api.applyAction(g, 0, start);
  g = await api.applyAction(g, 0, finish);
  const keepers = g.managers.flatMap(m => m.roster);
  api.clock.now = kickoff(18) + 5 * hour;
  g = await api.applyAction(g, 0, advance(18));
  g = await api.applyAction(g, 0, advance(19));
  assert.equal(g.shortHanded, true);
  assert.equal(g.turns.length, 28);
  assert.deepEqual(g.reserved.map(r => r.id).sort(), [...keepers].sort());
  api.clock.now = kickoff(19);
  const playoff = await api.viewGame(g);
  assert.equal(playoff.phase, 'playoff');
  assert.ok(playoff.teams.every(t => t.roster.length === 2 && t.keepers.every(id => t.roster.includes(id))));
  assert.ok(playoff.picks.every(p => ['WR', 'RB'].includes(playoff.players[p.id].position)));
  assert.ok(playoff.teams.every(t => t.line.every(id => !keepers.includes(id))));
});

test('seven joined managers, per-seat draft control and automatic completion at kickoff', async () => {
  const api = setup();
  const game = await lobby(api);
  await assert.rejects(api.joinGame(game, 'challenger'));
  await assert.rejects(api.applyAction(game, 1, start), /commissioner/);
  await assert.rejects(api.applyAction(game, 0, { ...start, fill: true }));
  const draft = await api.applyAction(game, 0, start);
  await assert.rejects(api.applyAction(draft, 1, { type: 'auto' }), /turn/);
  const picked = await api.applyAction(draft, 0, { type: 'pick', id: draft.available[0] });
  assert.equal(picked.picks[0].seat, 0);
  await assert.rejects(api.applyAction(picked, 1, finish), /commissioner/);
  await assert.rejects(api.applyAction(picked, 1, { type: 'pick', id: picked.picks[0].id }));
  await assert.rejects(api.applyAction(picked, 3, { type: 'auto' }));
  api.clock.now = kickoff(17);
  await assert.rejects(api.joinGame(game, 'Too late'), /kickoff/);
  await assert.rejects(api.applyAction(game, 0, start), /Kickoff/);
  const resumed = await api.viewGame(picked);
  assert.equal(resumed.phase, 'week');
  assert.equal(new Set(resumed.picks.map(p => p.id)).size, 42);
  assert.equal(picked.picks.length, 1);
  assert.deepEqual((await api.viewGame(picked)).picks, resumed.picks);
});

test('locks apply to individual players and settlement requires current, complete, verified NFL finals', async () => {
  const api = setup();
  const { applyAction, clock } = api;
  let g = await applyAction(await lobby(api), 0, start);
  g = await applyAction(g, 0, finish);
  const [first, later, , , reserve] = g.managers[0].roster;
  const swap = out => ({ type: 'swap', period: 17, id: reserve, out });
  assert.equal(g.players[first].team, clubs[0]);
  clock.now = kickoff(17);
  await assert.rejects(applyAction(g, 0, swap(first)), /locked/);
  await assert.rejects(applyAction(g, 1, swap(later)));
  const moved = await applyAction(g, 0, swap(later));
  assert.ok(moved.managers[0].line.includes(reserve));
  assert.ok(g.managers[0].line.includes(later));
  clock.points = { [first]: -1.75, [later]: 12.34, [reserve]: 88, 'espn-1499': 999 };
  const live = await api.viewGame(g);
  assert.equal(pointValue(live, first), -175);
  assert.equal(pointValue(live, later), null);
  assert.equal(lineScore(live, live.managers[0]).total, -175);
  assert.ok(!Object.hasOwn(live.live.points, 'espn-1499'));
  await assert.rejects(applyAction(g, 0, advance(17)), /final/);
  clock.now = kickoff(17) + 5 * hour;
  clock.stale = true;
  await assert.rejects(applyAction(g, 0, advance(17)), /fresh/);
  assert.equal((await api.viewGame(g)).live, null);
  clock.stale = false;
  for (const key of ['partial', 'missingBox']) {
    clock[key] = true;
    await assert.rejects(applyAction(g, 0, advance(17)), /final/);
    clock[key] = false;
  }
  await assert.rejects(applyAction(g, 1, advance(17)), /commissioner/);
  const settled = await applyAction(g, 0, advance(17));
  assert.equal(settled.week, 18);
  assert.deepEqual(settled.weeks[0].results[0].points, [-175, 1234, 0, 0]);
  assert.equal(settled.managers[0].total, 1059);
  await assert.rejects(applyAction(settled, 0, advance(17)), /week changed/);
  assert.equal(g.weeks.length, 0);
});

for (const format of ['team', 'pool']) test(format + ' keepers, seven to four cut, full supplemental draft and four rounds of absorption', async () => {
  const api = setup();
  const { clock, applyAction } = api;
  let g = await applyAction(await lobby(api, format), 0, start);
  g = await applyAction(g, 0, finish);
  for (const [i, m] of g.managers.entries()) {
    for (const id of m.roster) clock.points[id] = i === 1 ? 17.25 : i + 0.25;
  }
  clock.now = kickoff(17) + 5 * hour;
  g = await applyAction(g, 0, advance(17));
  clock.now = kickoff(18) + 5 * hour;
  const field = clock.field;
  clock.field = null;
  await assert.rejects(applyAction(g, 0, advance(18)), /field/);
  assert.equal(g.weeks.length, 1);
  clock.field = field;
  g = await applyAction(g, 0, advance(18));
  assert.equal(g.phase, 'cut');
  assert.equal(g.managers[1].total, 13800);
  assert.deepEqual(g.finalists, [1, 6, 5, 4]); // host loses, but can still administer
  assert.equal(g.teams.length, 16);
  const held = g.finalists.flatMap(i => g.managers[i].roster);
  assert.deepEqual(g.released, [0, 2, 3].flatMap(i => g.managers[i].roster));
  for (const seat of g.finalists) {
    const owned = g.teams.filter(t => t.seat === seat);
    assert.equal(owned.length, 4);
    assert.deepEqual(owned.flatMap(t => t.keepers).sort(), [...g.managers[seat].roster].sort());
  }
  const move = { type: 'move', from: 0, to: 4, id: g.teams[0].keepers[0] };
  await assert.rejects(applyAction(g, 0, move));
  if (format === 'team') {
    g = await applyAction(g, 1, move);
    assert.ok(g.teams[4].keepers.includes(move.id));
  } else await assert.rejects(applyAction(g, 1, move));

  // A keeper disappears from the refreshed pool. Their original record survives.
  clock.players = clock.players.filter(p => p.id !== held[0]);
  g = await applyAction(g, 0, advance(19));
  assert.equal(g.phase, 'supplemental');
  assert.equal(g.openingPicks.length, 42);
  assert.equal(g.turns.length, 104);
  assert.equal(g.reserved.length, 24);
  assert.deepEqual(g.reserved.map(p => p.id).sort(), [...held].sort());
  assert.ok(g.players[held[0]]);
  assert.ok(g.available.some(id => g.released.includes(id)));
  assert.ok(g.available.every(id => !held.includes(id) && g.field.includes(g.players[id].team)));
  for (const [i, t] of g.teams.entries()) {
    const costs = g.reserved.filter(r => r.team === i);
    assert.deepEqual(costs.map(r => r.id), t.keepers);
    if (format === 'team') {
      assert.deepEqual(costs.map(r => r.round), t.keepers.map((_, j) => 9 - t.keepers.length + j));
    }
  }
  if (format === 'pool') {
    for (const seat of g.finalists) {
      assert.deepEqual(g.reserved.filter(r => r.seat === seat).map(r => r.round), [27, 28, 29, 30, 31, 32]);
    }
  }
  await assert.rejects(applyAction(g, 0, { type: 'auto' }));
  g = await applyAction(g, 1, { type: 'pick', id: g.available[0] });
  g = await applyAction(g, 0, finish);
  assert.equal(g.phase, 'playoff');
  assert.ok(g.teams.every(t => t.roster.length === 8));
  assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 128);
  const missed = held.find(id => !g.field.includes(g.players[id].team));
  assert.ok(missed && !eligible(g, missed));
  assert.ok(g.teams.every(t => t.line.every(id => eligible(g, id) && !g.byes.includes(g.players[id].team))));
  if (format === 'pool') {
    const trade = { type: 'trade', from: 0, to: 4, id: g.teams[0].roster[0], other: g.teams[4].roster[0], period: 19 };
    g = await applyAction(g, 1, trade);
    assert.ok(g.teams[4].roster.includes(trade.id));
    clock.now = kickoff(19);
    await assert.rejects(applyAction(g, 1, { ...trade, id: trade.other, other: trade.id }), /Kickoff/);
  }

  for (let round = 0; round < 4; round++) {
    const period = 19 + round;
    clock.now = kickoff(period) + 5 * hour;
    const favorite = g.draw[1];
    clock.points = Object.fromEntries(g.teams[favorite].line.map(id => [id, 7.12]));
    assert.ok(g.teams[favorite].line.length);
    const before = g;
    g = await applyAction(g, 0, advance(period));
    const pairs = g.history[round];
    assert.equal(pairs.length, 8 / 2 ** round);
    assert.equal(pairs[0].winner, favorite);
    assert.equal(pairs[0].scores[1].total, 712 * before.teams[favorite].line.length);
    for (const { winner, loser, captured } of pairs) {
      assert.deepEqual(captured, before.teams[loser].roster);
      assert.deepEqual(g.teams[winner].roster, [...before.teams[winner].roster, ...captured]);
      assert.ok(g.teams[loser].out);
      assert.deepEqual(g.teams[loser].roster, []);
    }
    assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 128);
    if (round < 3) {
      assert.deepEqual([...g.alive].sort(), [...teams[period + 1]].sort());
      assert.ok(g.teams.every(t => t.line.every(id => eligible(g, id))));
    }
    g = JSON.parse(JSON.stringify(g));
  }
  const saved = await api.viewGame(g);
  assert.equal(saved.phase, 'champion');
  assert.equal(saved.champion, saved.draw[0]);
  assert.equal(saved.teams[saved.champion].roster.length, 128);
  assert.equal(saved.teams[saved.champion].inherited.length, 120);
  assert.equal(saved.live, null);
});

test('tied scores favor surviving starters, then the earlier playoff draft seat', async () => {
  const api = setup();
  let g = await api.applyAction(await lobby(api), 0, start);
  g = await api.applyAction(g, 0, finish);
  for (const p of [17,18]) {
    api.clock.now = kickoff(p) + 5 * hour;
    g = await api.applyAction(g, 0, advance(p));
  }
  g = await api.applyAction(g, 0, advance(19));
  if (g.phase === 'supplemental') g = await api.applyAction(g, 0, finish);
  const [first, second, a, b] = g.draw;
  const ids = Object.keys(g.players);
  // Isolate the tiebreaker by seating one starter on each side at zero points.
  const advancing = ids.filter(id => g.players[id].team === teams[19][0]);
  const eliminated = ids.filter(id => g.players[id].team === teams[19][1]);
  for (const [i, id] of [[Math.min(first, second), eliminated[0]], [Math.max(first, second), advancing[0]], [a, advancing[1]], [b, advancing[2]]]) {
    g.teams[i].line = [id];
    g.teams[i].roster = [id];
  }
  api.clock.now = kickoff(19) + 5 * hour;
  const posted = await api.applyAction(g, 0, advance(19));
  assert.equal(posted.history[0][0].winner, Math.max(first, second));
  assert.deepEqual(posted.history[0][1].survivors, [1,1]);
  assert.equal(posted.history[0][1].winner, Math.min(a,b));
});

test('a legacy lobby queue follows the viewer’s preview and missing rows can be removed even during an outage', async () => {
  const { createPlayers } = await import('./players.mjs');
  const api = setup();
  const old = await api.joinGame(await api.createGame({ maxManagers: 2 }), 'Guest');
  const save = (g, seat, assetIds, expectedQueue = []) => api.applyAction(g, seat, { type:'queue', assetIds, expectedQueue });
  const first = await save(old, 0, ['espn-1000']);
  addSpecialists(api);
  api.clock.players = api.clock.players.map(p => p.id === 'espn-1000' ? { ...p, id:'espn-1777', name:'New player' } : p);
  const preview = await api.viewGame(first, 0);
  assert.ok(preview.players['espn-1777']);
  assert.equal(preview.players['espn-1000'], undefined);
  const render = g => createPlayers().render(g, 0);
  assert.match(render(preview), /Unavailable player.*Remove Unavailable player from queue/);
  const both = await save(first, 0, ['espn-1000','espn-1777'], preview.queue);
  assert.deepEqual(both.players, old.players);
  assert.equal(both.poolVersion, old.poolVersion);
  const edited = await save(both, 0, ['espn-1777'], both.draftQueues[0]);
  await assert.rejects(save(edited, 0, ['espn-1000'], edited.draftQueues[0]), /only once/);
  const guest = await api.viewGame(edited, 1);
  assert.equal(guest.queue, undefined);
  assert.ok(guest.players['espn-1000']);
  const joined = await save(edited, 1, ['espn-1000']);
  const live = await api.applyAction(joined, 0, start);
  assert.deepEqual(live.draftQueues[0], ['espn-1777']);
  assert.deepEqual(live.draftQueues[1], []);
  api.clock.rank = () => { throw Error('Preview unavailable'); };
  const fallback = await api.viewGame(joined, 0);
  assert.match(render(fallback), /Unavailable player.*Remove Unavailable player from queue/);
  const cleared = await save(joined, 0, [], fallback.queue);
  assert.equal(cleared.draftQueues[0], undefined);
});
