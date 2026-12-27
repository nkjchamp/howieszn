import type { Game, LeagueRules, LeagueState, Player, Score, ScorePart, ScoringRule, StatKey, Team } from './types.ts';
export const STAT_DEFINITIONS: Record<StatKey, {label: string; rule: ScoringRule}> = {
  passingYards: {label:'Passing yards',rule:{enabled:true,value:25,mode:'yardsPerPoint'}},
  passingTouchdowns:{label:'Passing touchdowns',rule:{enabled:true,value:4,mode:'points'}},
  interceptions:{label:'Interceptions thrown',rule:{enabled:true,value:-2,mode:'points'}},
  rushingYards:{label:'Rushing yards',rule:{enabled:true,value:10,mode:'yardsPerPoint'}},
  rushingTouchdowns:{label:'Rushing touchdowns',rule:{enabled:true,value:6,mode:'points'}},
  receptions:{label:'Receptions',rule:{enabled:true,value:0.5,mode:'points'}},
  receivingYards:{label:'Receiving yards',rule:{enabled:true,value:10,mode:'yardsPerPoint'}},
  receivingTouchdowns:{label:'Receiving touchdowns',rule:{enabled:true,value:6,mode:'points'}},
  fumblesLost:{label:'Fumbles lost',rule:{enabled:true,value:-2,mode:'points'}},
  extraPoints:{label:'Extra points',rule:{enabled:true,value:1,mode:'points'}},
  fieldGoals:{label:'Field goals made',rule:{enabled:true,value:3,mode:'points'}},
  sacks:{label:'Defense sacks',rule:{enabled:true,value:1,mode:'points'}},
  defensiveInterceptions:{label:'Defense interceptions',rule:{enabled:true,value:2,mode:'points'}},
  defensiveTouchdowns:{label:'Defense touchdowns',rule:{enabled:true,value:6,mode:'points'}},
  nflTeamWins:{label:'NFL team wins',rule:{enabled:false,value:5,mode:'points'}},
};
export const copy = <T>(value:T):T => JSON.parse(JSON.stringify(value));
export function baseScoring():Record<StatKey,ScoringRule> {return Object.fromEntries(Object.entries(STAT_DEFINITIONS).map(([key,value])=>[key,{...value.rule}])) as Record<StatKey,ScoringRule>;}
type Fraction = [bigint,bigint];
function fraction(value:number):Fraction {
  const [coefficient,exponentText='0']=value.toString().toLowerCase().split('e');
  const [whole,decimal='']=coefficient.split('.');
  let numerator=BigInt(whole+decimal), scale=decimal.length-Number(exponentText);
  if(scale<0){numerator*=10n**BigInt(-scale);scale=0;}
  return [numerator,10n**BigInt(scale)];
}
function add([a,b]:Fraction,[c,d]:Fraction):Fraction{return [a*d+c*b,b*d];}
function contribution(raw:number,rule:ScoringRule,fractional:boolean):Fraction {
  const [a,b]=fraction(raw),[c,d]=fraction(rule.value);
  if(rule.mode==='points')return [a*c,b*d];
  let n=a*d,denominator=b*c;
  if(denominator<0n){n=-n;denominator=-denominator;}
  return fractional?[n,denominator]:[n/denominator,1n];
}
function round([n, d]: Fraction, scale = 100n): number {
  const sign = n < 0n ? -1 : 1, abs = n < 0n ? -n : n;
  return sign * Number((abs * 2n * scale + d) / (2n * d)) / Number(scale);
}
const statKeys = Object.keys(STAT_DEFINITIONS) as StatKey[];
type Stats = Partial<Record<StatKey, number>>;

function ruleFor(rules: LeagueRules, player: Player, key: StatKey) {
  return rules.scoring.positions[player.position]?.[key] ?? rules.scoring.base[key];
}

// Live results and historical averages use the same per-game scoring and
// round the sum once, after applying every enabled rule.
export function gamePoints(player: Player, rules: LeagueRules, stats: Stats, parts?: ScorePart[], bonuses?: readonly number[]) {
  let sum: Fraction = [0n, 1n];
  for (const key of statKeys) {
    const raw = stats[key];
    if (!raw) continue;
    const rule = ruleFor(rules, player, key);
    if (!rule.enabled) continue;
    const points = contribution(raw, rule, rules.fractionalYardage);
    sum = add(sum, points);
    parts?.push({ key, label: STAT_DEFINITIONS[key].label, raw, value: rule.value, points: round(points) });
  }
  // Playoff Push milestones use the same single rounding boundary.
  if (bonuses) for (const value of bonuses) if (value) sum = add(sum, fraction(value));
  return round(sum);
}

// Rehearsal performances use the same fractional half-PPR calculation as the default league.
const fixtureRules: LeagueRules = {
  scoring: { base: baseScoring(), positions: {} }, fractionalYardage: true, ownership: 'team',
  benchAllocation: 'team', assignmentLock: 'round-start', correctionWindowHours: 48,
};

export function scoreFixturePerformance(player: Player, stats: Stats) {
  const parts: ScorePart[] = [];
  return { total: gamePoints(player, fixtureRules, stats, parts), parts };
}

// For older snapshots, totals suffice only for rules that commute with
// per-game rounding. Whole-yard increments and sub-cent units need game logs.
function canUseTotals(player: Player, rules: LeagueRules, season: NonNullable<Player['regularSeason']>) {
  if (season.games === 1) return true;
  for (const key of statKeys) {
    const rule = ruleFor(rules, player, key);
    if (!rule.enabled || key === 'nflTeamWins') continue;
    if (!season.stats[key] && (!key.endsWith('Yards') || player.position === 'DEF' || player.position === 'K')) continue;
    const [n, d] = contribution(1, rule, true);
    const scale = rule.mode === 'yardsPerPoint' && !rules.fractionalYardage ? 1n : 100n;
    if ((n * scale) % d !== 0n) return false;
  }
  return true;
}

function scoreHistory(player: Player, rules: LeagueRules, lines: Stats[], count: number) {
  const win = ruleFor(rules, player, 'nflTeamWins');
  const needsWins = win.enabled && win.value !== 0;
  let total: Fraction = [0n, 1n];
  const points: number[] = [];
  for (const line of lines) {
    if (needsWins && line.nflTeamWins == null) return;
    const score = gamePoints(player, rules, line);
    points.push(score);
    total = add(total, fraction(score));
  }
  return {
    points,
    total: round(total),
    average: round([total[0], total[1] * BigInt(count)], 10n) || 0,
  };
}

export function seasonScore(player: Player, rules: LeagueRules) {
  const season = player.regularSeason;
  if (!season || (!season.lines && !canUseTotals(player, rules, season))) return;
  const result = scoreHistory(player, rules, season.lines ?? [season.stats], season.games);
  if (result) return { total: result.total, games: season.games, average: result.average };
}

export function validSeasonWeeks(weeks: number[], count: number) {
  if (!Array.isArray(weeks) || !count || weeks.length !== count) return false;
  for (let i = 0; i < count; i++) {
    if (!Number.isInteger(weeks[i]) || weeks[i] < 1 || weeks[i] > 18 || (i && weeks[i] <= weeks[i - 1])) return false;
  }
  return true;
}

/** Last three recorded appearances, including zero scores. Without week
 * numbers we cannot infer chronology from the order of provider rows. */
export function recentForm(player: Player, rules: LeagueRules) {
  const season = player.regularSeason;
  if (!season?.lines || !season.weeks || season.lines.length !== season.games ||
      !validSeasonWeeks(season.weeks, season.games)) return;
  const games = season.lines.slice(-3);
  const result = scoreHistory(player, rules, games, games.length);
  if (!result) return;
  return {
    average: result.average,
    games: season.weeks.slice(-3).map((week, i) => ({ week, points: result.points[i] })),
  };
}

export function seasonAverage(player: Player, rules: LeagueRules) {
  return seasonScore(player, rules)?.average;
}

export function nflAlive(state:LeagueState,afterRound:number):Set<string>{
  // After the field is confirmed, projected teams that missed the
  // playoffs are already out before Wild Card weekend.
  const alive = new Set(state.nfl?.teams.map(t => t.code) ?? state.players.map(p => p.nflTeam));
  if (state.liveWeek) return alive;
  for(const game of state.games)if(game.round<=afterRound&&game.status==='final')for(const team of game.nflTeams)if(team!==game.winner)alive.delete(team);
  return alive;
}
export function playerGame(state:LeagueState,player:Player,roundNumber=state.round):Game|undefined{return state.games.find(g=>g.round===roundNumber&&g.nflTeams.includes(player.nflTeam));}
export function roundLineup(team:Team,roundNumber:number):Partial<Team['lineup']>{return team.lineups[String(roundNumber)]||{};}

function publishedMatchup(state: LeagueState, teamId: string, round: number) {
  // A pending correction puts the matchup in review but leaves its winner published.
  return state.matchups.find(m => m.round === round && m.teamIds.includes(teamId)
    && (m.winnerTeamId || (state.liveWeek && m.status === 'settled')));
}
export function hasPublishedResult(state: LeagueState, teamId: string, round: number): boolean {
  return Boolean(publishedMatchup(state, teamId, round));
}
export function settledLineup(state: LeagueState, teamId: string, round: number): Team['lineup'] | undefined {
  const matchup = publishedMatchup(state, teamId, round);
  return matchup?.lineupsAtSettlement?.[matchup.teamIds.indexOf(teamId)];
}

export function scorePlayer(state:LeagueState,playerId:string,roundNumber=state.round):Score {
  const player=state.players.find(p=>p.id===playerId);
  if(!player)return {total:0,parts:[],provisional:true,issues:['Unknown player']};
  if(!nflAlive(state,roundNumber-1).has(player.nflTeam))return {total:0,parts:[],provisional:false,issues:[]};
  const game=playerGame(state,player,roundNumber);
  if(!game){
    if(state.byeTeams?.[String(roundNumber)]?.includes(player.nflTeam))return {total:0,parts:[],provisional:false,issues:[]};
    return {total:0,parts:[],provisional:true,issues:['Awaiting game schedule; no explicit bye is recorded']};
  }
  const fact=state.stats.find(s=>s.gameId===game.id&&s.playerId===playerId),issues:string[]=[];
  if (!state.fixture && game.status === 'final' && !game.boxScoreComplete) issues.push('Awaiting the complete NFL box score');
  if(!fact)issues.push('Awaiting player statistics or explicit inactive record');
  if (ruleFor(state.rules, player, 'nflTeamWins').enabled && (!fact || fact.winBonusEligible === null)) {
    issues.push('NFL win-bonus eligibility is unresolved');
  }
  // Never accept a bonus directly from a live stat line.
  const nflTeamWins = game.status === 'final' && game.winner === player.nflTeam && fact?.winBonusEligible === true ? 1 : 0;
  const parts: ScorePart[] = [];
  const total = gamePoints(player, state.rules, { ...fact?.stats, nflTeamWins }, parts);
  const displayed = round(parts.reduce((sum,p)=>add(sum,fraction(p.points)),[0n,1n] as Fraction));
  const adjustment=round(add(fraction(total),fraction(-displayed)));
  if(adjustment)parts.push({key:'roundingAdjustment',label:'Rounding adjustment',raw:0,value:0,points:adjustment});
  return {total,parts,provisional:game.status!=='final'||issues.length>0,issues};
}
export function scoreTeam(state:LeagueState,teamId:string,roundNumber=state.round):Score {
  const team=state.teams.find(t=>t.id===teamId);
  if(!team)return {total:0,parts:[],provisional:true,issues:['Unknown team']};
  if(team.eliminatedRound!==null&&roundNumber>team.eliminatedRound)return {total:0,parts:[],provisional:false,issues:[]};
  const lineup = settledLineup(state, teamId, roundNumber) ?? roundLineup(team, roundNumber);
  const results=Object.values(lineup).map(id=>scorePlayer(state,id,roundNumber));
  const total=round(results.reduce((sum,s)=>add(sum,fraction(s.total)),[0n,1n] as Fraction));
  return {total,parts:results.flatMap(s=>s.parts),provisional:results.some(s=>s.provisional),issues:results.flatMap(s=>s.issues)};
}
