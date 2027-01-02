import assert from 'node:assert/strict';
import test from 'node:test';
import { actSeasonDraft, lineupResults, lineupRoster, recordSampleResult, sampleBoard, startSeasonDraft } from '@howieszn/domain';
import { advanceClocks, loadProgress, progressKey, saveProgress, winterId } from '../src/rehearsalSession.ts';
import { autoLineups, finishRound, nextRound, openPlayoffs, playHalf } from '../src/playoffRunModel.ts';
import { championshipRun } from '../src/playoffImpactModel.ts';
import { finish, sampleHistory, start, summer } from '../src/sampleLeagues.ts';

function tab() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) { values.set(key, value); },
    removeItem(key: string) { values.delete(key); },
  };
}

test('one refresh keeps a play-in, an absorption, a weekly result and their respective rivalries separate', () => {
  const storage = tab();
  const p = loadProgress(storage);
  const bracket = p.all['spring-2027']!;
  const play = sampleBoard(bracket, [], 'spread').playIns![0];
  const ledger = recordSampleResult(bracket, [], 'spread', { gameId: play.id, homeScore: 74, awayScore: 81 });
  p.scores['spring-2027'] = { results: ledger, rules: 'spread' };
  const d = p.all['fall-2027']!;
  const week = actSeasonDraft(d, { type: 'simulate', week: 1, revision: d.revision }, null, Date.now());
  p.all['fall-2027'] = week;
  p.scores['fall-2027'] = { results: lineupResults(week), rules: 'outright' };
  p.season = winterId;
  p.playoffs = finishRound(playHalf(autoLineups(openPlayoffs(), 'mine')));
  p.matchup = p.playoffs.matchups[2].id;
  const withPrivateArchive = { ...p, saved: { example: 'private archive record' } };
  assert.ok(saveProgress(withPrivateArchive, storage));
  assert.doesNotMatch(storage.getItem(progressKey)!, /private archive record/);
  const after = loadProgress(storage);
  assert.equal(after.season, winterId);
  assert.equal(after.matchup, p.matchup);
  assert.deepEqual(after.playoffs, JSON.parse(JSON.stringify(p.playoffs)));
  const next = nextRound(after.playoffs!);
  assert.equal(next.round, 2);
  assert.equal(sampleBoard(after.all['spring-2027']!, after.scores['spring-2027']!.results, 'spread')
    .games.find(g => g.id === play.matchupId)!.away!.name, 'Summit Tech');
  assert.deepEqual(lineupResults(after.all['fall-2027']!), lineupResults(week));
  assert.deepEqual(sampleHistory(after.rooms, after.all, after.scores, after.sharing),
    sampleHistory(p.rooms, p.all, p.scores, p.sharing));
  assert.equal(storage.getItem(progressKey)!.length < 1_000_000, true);
});

test('a completed playoff run reopens with the same title and inherited points, then resets only this tab', () => {
  const storage = tab();
  const p = loadProgress(storage);
  let league = openPlayoffs();
  for (let i = 1; i <= 4; i++) {
    league = finishRound(playHalf(autoLineups(league, 'mine')));
    if (i !== 4) league = nextRound(league);
  }
  assert.ok(saveProgress({ ...p, playoffs: league, season: winterId }, storage));
  const restored = loadProgress(storage);
  assert.deepEqual(championshipRun(restored.playoffs!), JSON.parse(JSON.stringify(championshipRun(league))));
  assert.equal(loadProgress(tab()).playoffs, undefined);
  storage.removeItem(progressKey);
  assert.equal(loadProgress(storage).season, undefined);
});

test('returning guest retains an opted-in summer spot and never reopens a football-only route', () => {
  const storage = tab();
  const p = loadProgress(storage);
  const extra = summer(1, 'Mo');
  p.rooms = [...p.rooms, extra];
  p.all[extra.id] = finish(start(extra));
  p.role = 'Morgan';
  p.sharing = [...p.sharing, 1];
  for (const season of [winterId, 'fall-2027', 'unknown', extra.id]) {
    assert.ok(saveProgress({ ...p, season }, storage));
    const q = loadProgress(storage);
    assert.equal(q.role, p.role);
    assert.deepEqual(q.rooms.at(-1), extra);
    assert.equal(q.season, season === extra.id ? season : undefined);
  }
});

test('refresh catches up elapsed clocks once, without changing other drafts or writing at every tick', () => {
  const storage = tab();
  const p = loadProgress(storage);
  const d = p.all['spring-2027']!;
  p.all['spring-2027'] = startSeasonDraft(d.mode, d.members,
    { type: 'start', style: 'snake', seconds: 30, deadline: null, autoFinish: true }, 1000);
  assert.equal(advanceClocks(p.all, 2000), p.all);
  assert.ok(saveProgress(p, storage));
  const after = loadProgress(storage, 61_001);
  assert.equal(after.all['spring-2027']!.picks.length, 2);
  assert.equal(advanceClocks(after.all, 62_000), after.all);
  assert.deepEqual(after.all['fall-2027']!.picks, p.all['fall-2027']!.picks);
});

test('broken sessions and unavailable storage keep the sample playable without restoring stale choices', () => {
  const storage = tab();
  const p = loadProgress(storage);
  for (const raw of ['{', 'null', '{"role":"Lee"}', JSON.stringify({ ...p, all: {} })]) {
    storage.setItem(progressKey, raw);
    assert.equal(loadProgress(storage).all['spring-2027']!.picks.length, 64);
  }
  assert.equal(saveProgress(p, { ...storage, setItem() { throw Error('quota'); } }), false);
  assert.equal(storage.getItem(progressKey), null);
});

test('solo draft settings survive refresh without changing another season or starting a clock', () => {
  const storage = tab();
  const p = loadProgress(storage);
  const id = 'spring-2027';
  p.all[id] = null;
  p.scores[id] = undefined;
  p.plans[id] = { revision: 1, style: 'snake', seconds: 3600, scheduledAt: 100_000, autoFinish: true,
    deadline: 200_000, quietHours: { start: '23:00', end: '06:30', timeZone: 'America/New_York' } };
  assert.ok(saveProgress(p, storage));
  const reopened = loadProgress(storage, 300_000);
  assert.deepEqual(reopened.plans[id], p.plans[id]);
  assert.equal(reopened.all[id], null);
  assert.deepEqual(reopened.all['fall-2027']!.picks, p.all['fall-2027']!.picks);
});

test('Fall Football permits pickups in a fresh tab and restores moves without changing a locked roster', () => {
  const storage = tab(), p = loadProgress(storage);
  const d = p.all['fall-2027']!;
  assert.equal(d.pickups, 'free');
  const memberId = d.members[0].id;
  const starters = Object.values(d.lineupSeason!.lineups[memberId]);
  const dropId = lineupRoster(d, memberId).find(player => !starters.includes(player.id))!.id;
  const addId = d.assets.find(asset => !d.picks.some(pick => pick.assetId === asset.id))!.id;
  const week = actSeasonDraft(d, { type: 'simulate', week: 1, revision: d.revision }, null, Date.now());
  p.all['fall-2027'] = actSeasonDraft(week, {
    type: 'pickup', week: 2, revision: week.revision, memberId, dropId, addId,
  }, memberId, Date.now());
  p.scores['fall-2027'] = { results: lineupResults(week), rules: 'outright' };
  assert.ok(saveProgress(p, storage));
  const after = loadProgress(storage).all['fall-2027']!;
  assert.deepEqual(lineupRoster(after, memberId, 1), lineupRoster(d, memberId));
  assert.ok(lineupRoster(after, memberId).some(player => player.id === addId));
  assert.deepEqual(lineupResults(after), lineupResults(week));
});
