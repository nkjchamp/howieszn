// Server only. One NFL response can serve leagues with different scoring.
import { baseScoring, gamePoints, STAT_DEFINITIONS } from '../../packages/domain/src/scoring.ts';
import { POSITIONS, sameData } from '../../packages/domain/src/shared.ts';

export const bonusBands = [
  {stat:'passingYards', lower:'passing300', upper:'passing400', min:300, high:400},
  {stat:'rushingYards', lower:'rushing100', upper:'rushing200', min:100, high:200},
  {stat:'receivingYards', lower:'receiving100', upper:'receiving200', min:100, high:200},
  {stat:'combinedYards', lower:'combined100', upper:'combined200', min:100, high:200},
];
const bonusKeys = bonusBands.flatMap(b => [b.lower,b.upper]);
const statKeys = Object.keys(STAT_DEFINITIONS);

export function defaultScoring() {
  const bonuses = Object.fromEntries(bonusKeys.map(key => [key,0]));
  return {base:baseScoring(), positions:{}, fractionalYardage:true, bonuses};
}
const defaults = defaultScoring();

function check(ok, message = 'Check the scoring settings.') {
  if (!ok) throw Object.assign(new Error(message), {public:true});
}
function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(value));
}
function fields(value, allowed, required = allowed) {
  check(record(value) && Reflect.ownKeys(value).every(key => allowed.includes(key)) &&
    required.every(key => Object.hasOwn(value,key)));
}
function rate(value) {
  check(Number.isFinite(value) && Math.abs(value) <= 1_000_000,
    'Enter points between −1,000,000 and 1,000,000.');
  return value || 0;
}
function rules(map, base) {
  fields(map,statKeys,base ? [] : statKeys);
  const result = {};
  for (const key of statKeys) {
    if (!Object.hasOwn(map,key)) continue;
    fields(map[key],['enabled','value','mode']);
    const {enabled,mode,value} = map[key];
    check(typeof enabled === 'boolean' && mode === STAT_DEFINITIONS[key].rule.mode);
    const amount = rate(value);
    if (mode === 'yardsPerPoint') check(amount >= 0.01,'Enter at least 0.01 yards per point.');
    // Matching Base restores inheritance, including two disabled rules.
    if (base && enabled === base[key].enabled && (!enabled || amount === base[key].value)) continue;
    result[key] = {enabled,value:amount,mode};
  }
  return result;
}

export function normalizeScoring(input = defaults) {
  fields(input,['base','positions','fractionalYardage','bonuses'],['base','positions','fractionalYardage']);
  check(typeof input.fractionalYardage === 'boolean');
  const base = rules(input.base), positions = {};
  fields(input.positions,POSITIONS,[]);
  for (const pos of POSITIONS) {
    if (!Object.hasOwn(input.positions,pos)) continue;
    const overrides = rules(input.positions[pos],base);
    if (Object.keys(overrides).length) positions[pos] = overrides;
  }
  const bonuses = {};
  const values = Object.hasOwn(input,'bonuses') ? input.bonuses : {};
  fields(values,bonusKeys,[]);
  for (const key of bonusKeys) bonuses[key] = Object.hasOwn(values,key) ? rate(values[key]) : 0;
  return {base,positions,fractionalYardage:input.fractionalYardage,bonuses};
}

export function isDefaultScoring(scoring) {
  return scoring === undefined || sameData(normalizeScoring(scoring),defaults);
}

// For normalized scoring only. Historical callers supply a verified win
// flag. The live path below always derives its own from the official result.
export function scoreLine(stats, position, scoring = defaults) {
  const bonuses = [];
  for (const {stat,lower,upper,min,high} of bonusBands) {
    const yards = stat === 'combinedYards'
      ? (stats.rushingYards ?? 0) + (stats.receivingYards ?? 0) : stats[stat];
    if (yards >= min) bonuses.push(scoring.bonuses?.[yards >= high ? upper : lower] ?? 0);
  }
  return gamePoints({position}, {scoring,fractionalYardage:scoring.fractionalYardage}, stats, undefined, bonuses);
}

function verifiedWin(game, team) {
  if (game.status !== 'final' || game.complete !== true || game.winner !== team) return false;
  // NFL scores use away, home order. A tie cannot earn win points.
  if (game.scores === undefined) return true;
  if (!Array.isArray(game.scores) || game.scores.length !== 2 ||
      !game.scores.every(n => Number.isSafeInteger(n) && n >= 0)) return false;
  const [away,home] = game.scores;
  return team === game.away ? away > home : home > away;
}

export function scoreFeed(feed, players, scoring = defaults) {
  if (!feed) return feed;
  const {facts,points:original,...view} = feed;
  if (feed.games.every(g => g.status === 'scheduled')) return {...view,points:{}};
  const rows = record(facts) ? Object.entries(facts) : [];
  if (!rows.length && isDefaultScoring(scoring)) return {...view,points:{...original}};
  const games = new Map(view.games.flatMap(game => [[game.away,game],[game.home,game]]));
  const points = {}, pending = new Set();
  if (!rows.length) {
    // A schedule needs no box scores. Once play begins, precomputed half-PPR
    // points cannot stand in for the raw facts required by custom rules.
    for (const game of view.games) if (game.status !== 'scheduled') pending.add(game);
  }
  for (const id of Object.keys(original ?? {})) {
    if (Object.hasOwn(players,id) && !Object.hasOwn(facts ?? {},id)) pending.add(games.get(players[id].team));
  }
  for (const [id,fact] of rows) {
    if (!Object.hasOwn(players,id)) continue;
    const {team,position} = players[id];
    const game = games.get(fact?.team);
    if (!game || !record(fact.stats) || !Object.entries(fact.stats).every(([key,value]) =>
      Object.hasOwn(STAT_DEFINITIONS,key) && Number.isFinite(value) && Math.abs(value) <= 100_000_000)) {
      pending.add(games.get(team));
      continue;
    }
    if (game.status === 'scheduled') continue;
    const win = scoring.positions[position]?.nflTeamWins ?? scoring.base.nflTeamWins;
    const won = team === fact.team && verifiedWin(game,team);
    if (won && win.enabled && win.value && typeof fact.winBonusEligible !== 'boolean') pending.add(game);
    const nflTeamWins = won && fact.winBonusEligible === true ? 1 : 0;
    points[id] = scoreLine({...fact.stats,nflTeamWins},position,scoring);
  }
  if (pending.size) {
    view.partial = true;
    view.complete = false;
    // The shared lineup display treats missing stats in a completed game as
    // a DNP worth zero. Keep unverified games open instead.
    view.games = view.games.map(game => pending.has(game) ? {...game,complete:false} : game);
  }
  return {...view,points};
}
