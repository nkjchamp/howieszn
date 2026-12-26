// Run with node --test docs/prototypes/league-home/bracket-data.test.cjs
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {runInNewContext} = require('node:vm');

// Load as a plain browser script with no modules, DOM or network.
const sandbox = {};
runInNewContext(readFileSync(join(__dirname, 'bracket-data.js'), 'utf8'), sandbox);
const {makeBracket} = sandbox.HowieBracket;
const sizes = [2, 4, 8, 16, 32, 64];
const modes = ['spread', 'outright'];
const regions = ['East', 'South', 'West', 'Midwest'];
const teamsInRound = (games, round) => games.filter(g => g.round === round).flatMap(g => g.sides);

test('the script exports one global and replays are deterministic, independent snapshots', () => {
  assert.deepEqual(Object.keys(sandbox), ['HowieBracket']);
  assert.deepEqual(Object.keys(sandbox.HowieBracket), ['makeBracket']);
  const first = makeBracket();
  assert.deepEqual(first, makeBracket(8, 2, 'spread'));
  first.managers[0] = 'Someone else';
  first.games[32].advancing.owner = 'Someone else';
  assert.equal(first.games[48].sides[0].owner, 'Jordan');
  assert.equal(makeBracket().games[32].advancing.owner, 'Jordan');
  assert.deepEqual([...makeBracket().managers], ['Jordan', 'Alex', 'Casey', 'Sam', 'Morgan', 'Jamie', 'Quinn', 'Lee']);
});

test('the field contains four seeded regions and 63 games connected in bracket order', () => {
  const {games} = makeBracket();
  assert.equal(games.length, 63);
  const teams = teamsInRound(games, 0);
  for (const key of ['team', 'code', 'short']) {
    assert.equal(new Set(teams.map(t => t[key])).size, 64);
  }
  assert.ok(teams.every(t => t.code.length <= 4 && t.short.length <= 11));
  for (const [round, count] of [32, 16, 8, 4, 2, 1].entries()) {
    const group = games.filter(g => g.round === round);
    assert.equal(group.length, count);
    for (const [index, game] of group.entries()) {
      assert.equal(game.index, index);
      assert.equal(games[game.id], game);
      if (round < 4) assert.equal(game.region, regions[Math.floor(index * 4 / count)]);
      if (round === 0) {
        assert.equal(game.parents.length, 0);
        assert.equal(game.sides[0].seed + game.sides[1].seed, 17);
      } else {
        assert.equal(game.parents.length, 2);
        for (const [side, parent] of game.parents.entries()) {
          assert.equal(games[parent].round, round - 1);
          assert.equal(games[parent].index, 2 * index + side);
          assert.equal(games[parent].next, game.id);
        }
      }
    }
  }
  for (const region of regions) {
    const seeds = games.slice(0, 32).filter(g => g.region === region).flatMap(g => g.sides.map(t => t.seed));
    assert.deepEqual([...seeds].sort((a, b) => a - b), Array.from({length: 16}, (_, i) => i + 1));
  }
  assert.equal(games[62].next, null);
});

for (const count of sizes) {
  test(`${count} managers receive equal shares and retain the recorded league events`, () => {
    const {managers, games} = makeBracket(count);
    assert.equal(managers.length, count);
    assert.equal(new Set(managers).size, count);
    const teams = teamsInRound(games, 0);
    for (const name of managers) {
      assert.equal(teams.filter(t => t.owner === name && t.original === name).length, 64 / count);
    }
    const duke = games[32];
    assert.deepEqual(Array.from(duke.sides, t => [t.team, t.seed, t.owner, t.line, t.score]), [
      ['Duke', 1, 'Alex', -6, 80], ['Michigan', 8, 'Jordan', 6, 77],
    ]);
    assert.equal(duke.transfer, true);
    assert.equal(duke.advancing.original, 'Alex');
    assert.equal(duke.advancing.owner, 'Jordan');
    assert.equal(makeBracket(count, 2, 'outright').games[32].advancing.owner, 'Alex');
    if (count >= 4) {
      assert.equal(games[0].sides[1].seed, 16);
      assert.equal(games[0].sides[1].original, 'Sam');
      const push = games[40];
      assert.deepEqual(Array.from(push.sides, t => [t.team, t.line, t.score]), [
        ['Arizona', -5, 75], ['Purdue', 5, 70],
      ]);
      assert.equal(push.push, true);
      assert.equal(push.transfer, false);
      assert.equal(push.advancing.owner, 'Casey');
    }
  });
}

for (const mode of modes) {
  test(`${mode} reveals only completed results and the current pairings at each checkpoint`, () => {
    for (const count of sizes) {
      const complete = makeBracket(count, 6, mode);
      for (let through = 0; through <= 6; through++) {
        const {games, champion} = makeBracket(count, through, mode);
        assert.deepEqual(champion, through === 6 ? complete.games[62].advancing : null);
        for (const game of games) {
          const recorded = complete.games[game.id];
          if (game.round < through) {
            assert.deepEqual(game, recorded);
            continue;
          }
          assert.equal(game.winner, null);
          assert.equal(game.advancing, null);
          assert.equal(game.transfer, false);
          assert.equal(game.push, false);
          for (const [i, side] of game.sides.entries()) {
            if (game.round > through) assert.equal(side, null);
            else assert.deepEqual({...side}, {...recorded.sides[i], score: null});
          }
        }
      }
    }
  });

  test(`${mode} advances each real winner once with the correct owner through the final`, () => {
    const reference = makeBracket(8, 6, 'spread');
    for (const count of sizes) {
      const {games} = makeBracket(count, 6, mode);
      for (const game of games) {
        const [a, b] = game.sides;
        const recorded = reference.games[game.id];
        for (const [i, side] of game.sides.entries()) {
          assert.equal(side.team, recorded.sides[i].team);
          assert.equal(side.score, recorded.sides[i].score);
          assert.ok(Number.isInteger(side.score));
          if (mode === 'spread') {
            assert.ok(Number.isFinite(side.line));
            assert.equal(side.line, recorded.sides[i].line);
            assert.equal(side.line, -game.sides[1 - i].line);
          } else assert.equal(side.line, null);
          if (game.round) {
            const advanced = games[game.parents[i]].advancing;
            assert.deepEqual({...side}, {...advanced, score: side.score, line: side.line});
          }
        }
        assert.notEqual(a.score, b.score);
        assert.equal(game.winner, a.score > b.score ? 0 : 1);
        const winner = game.sides[game.winner];
        const loser = game.sides[1 - game.winner];
        const coveredLoss = mode === 'spread' && loser.score + loser.line > winner.score;
        const owner = coveredLoss ? loser.owner : winner.owner;
        assert.deepEqual({...game.advancing}, {...winner, owner});
        assert.equal(game.push, mode === 'spread' && loser.score + loser.line === winner.score);
        assert.equal(game.transfer, owner !== winner.owner);
      }
    }
  });
}

test('self-matchups preserve ownership, and championship takeovers retain draft provenance', () => {
  const {games, champion} = makeBracket(8, 6);
  const self = games[58];
  assert.equal(self.sides[0].owner, self.sides[1].owner);
  assert.equal(self.transfer, false);
  assert.equal(self.advancing.owner, 'Lee');
  assert.equal(games[62].transfer, true);
  assert.equal(champion.team, 'Houston');
  assert.equal(champion.original, 'Morgan');
  assert.equal(champion.owner, 'Alex');
  assert.equal(makeBracket(8, 6, 'outright').champion.owner, 'Morgan');
});

test('invalid sizes, checkpoints, and modes cannot produce misleading replays', () => {
  for (const count of [0, 1, 3, 6, 128]) assert.throws(() => makeBracket(count), /manager count/);
  for (const through of [-1, 1.5, 7]) assert.throws(() => makeBracket(8, through), /round count/);
  assert.throws(() => makeBracket(8, 2, 'points'), /scoring mode/);
});
