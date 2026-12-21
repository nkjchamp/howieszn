import type { Game, LeagueState, ManagerCount, Matchup, Player, Position, Team } from './types.ts';
import { baseScoring } from './scoring.ts';
import { sameData } from './shared.ts';
export const SLOTS=['SFLEX','WR','RB','TE','DEF/K','FLEX'] as const;
const CODES=['BUF','BAL','CIN','KC','HOU','PHI','DET','SF','LAR','GB','DEN','LAC','MIN','ARI'];
const named:[string,Position,string][]=[['Josh Allen','QB','BUF'],['Ja’Marr Chase','WR','CIN'],['Lamar Jackson','QB','BAL'],['Jahmyr Gibbs','RB','DET'],['Justin Jefferson','WR','MIN'],['Jalen Hurts','QB','PHI'],['Saquon Barkley','RB','PHI'],['Amon-Ra St. Brown','WR','DET'],['Joe Burrow','QB','CIN'],['Christian McCaffrey','RB','SF'],['Nico Collins','WR','HOU'],['Puka Nacua','WR','LAR'],['George Kittle','TE','SF'],['Trey McBride','TE','ARI'],['Justin Herbert','QB','LAC'],['Brock Purdy','QB','SF'],['Ladd McConkey','WR','LAC'],['Derrick Henry','RB','BAL']];
export const FEATURED_PLAYER_COUNT = named.length;
export function fixtureGames(round:number,nflTeams:string[],now:number):Game[]{const playing=round===1?nflTeams.filter(t=>!['BUF','KC'].includes(t)):nflTeams;const games:Game[]=[];for(let i=0;i<playing.length;i+=2)games.push({id:`fixture-r${round}-g${i/2+1}`,round,nflTeams:[playing[i],playing[i+1]],startsAt:now+3600000+(i/2)*3600000,status:'scheduled',winner:null,sourceRevision:0});return games;}
export function newMatchup(round:number,index:number,teamIds:[string,string]):Matchup{return {id:`r${round}-m${index+1}`,round,teamIds,status:'provisional',winnerTeamId:null,capturedPlayerIds:[],settlementReason:null,settledAt:null,scoreAtSettlement:null,manualResolution:false,rostersAtSettlement:null,lineupsAtSettlement:null,correction:null};}
export function isManagerCount(count: number): count is ManagerCount {
  return [2, 4, 8, 16].includes(count);
}

// Each group has one team per manager, all with the same team number.
// Keeping a group together separates a manager's teams as far as possible.
// Rotate only bracket positions. Draft seats and team numbers stay intact.
function wildCardOrder(group: Team[], teamNumber: number): Team[] {
  const [a, b, c, d, e, f, g, h] = group;
  if (group.length === 4) {
    // All six pairs in the first three quarters. The last quarter repeats
    // the first in the opposite half, one repeat per manager.
    if (teamNumber === 2) return [a, c, b, d];
    if (teamNumber === 3) return [a, d, b, c];
  }
  // Eight managers each face a neighbor and one from the other four.
  if (group.length === 8 && teamNumber === 2) return [a, e, c, g, b, f, d, h];
  return group;
}

export function defaultBracketOrder({ teams, managers }: Pick<LeagueState, 'teams' | 'managers'>): string[] {
  const count = managers.length;
  if (!isManagerCount(count) || teams.length !== 16) return [];
  return Array.from({ length: 16 / count }, (_, i) =>
    wildCardOrder(teams.slice(i * count, (i + 1) * count), i + 1)).flat().map(t => t.id);
}

export function wildCardMatchups(order: readonly string[]) {
  return Array.from({ length: 8 }, (_, i) => newMatchup(1, i, [order[i * 2], order[i * 2 + 1]]));
}

export function fixtureSeats(count: ManagerCount): Pick<LeagueState, 'managers' | 'teams' | 'matchups' | 'draft'> {
  if (!isManagerCount(count)) throw new Error('Manager count must divide sixteen: 2, 4, 8, or 16');
  const names = ['Alex', 'Jordan', 'Sam', 'Casey', 'Morgan', 'Riley', 'Taylor', 'Cameron',
    'Drew', 'Jamie', 'Avery', 'Parker', 'Reese', 'Quinn', 'Skyler', 'Rowan'].slice(0, count);
  const managers = names.map((name, i) => ({ id: name.toLowerCase(), name, commissioner: i === 0, benchPlayerIds: [] }));
  const groups = Array.from({ length: 16 / count }, (_, n) => managers.map(manager => ({
    id: `${manager.id}-${n + 1}`, name: `${manager.name} · Team ${String(n + 1).padStart(2, '0')}`, managerId: manager.id,
    playerIds: [], lineup: {}, lineups: { '1': {} }, eliminatedRound: null,
  })));
  const teams = groups.flat();
  return {
    managers, teams,
    draft: {
      status: 'lobby', order: teams.map(team => team.id), picks: [],
      queues: Object.fromEntries(teams.map(team => [team.id, []])),
    },
    matchups: wildCardMatchups(defaultBracketOrder({ teams, managers })),
  };
}

/** Upgrade only a legacy lobby's untouched adjacent pairings, in place.
 * Display names, draft order and private queues may already be customized. */
export function upgradeLobbyBracket(state: LeagueState): boolean {
  const count = state.managers.length;
  if (state.customBracket || (count !== 4 && count !== 8) || state.phase !== 'setup' || state.round !== 1 ||
    state.draft.status !== 'lobby' || state.draft.picks.length || state.draft.assignments) return false;
  const defaults = fixtureSeats(count);
  if (!sameData(state.matchups, wildCardMatchups(defaults.teams.map(t => t.id)))) return false;
  const sameSeats = <T extends { name: string }>(actual: T[], expected: T[]) =>
    actual.length === expected.length && expected.every((seat, i) => sameData(actual[i], { ...seat, name: actual[i]?.name }));
  if (!sameSeats(state.managers, defaults.managers) || !sameSeats(state.teams, defaults.teams)) return false;
  state.matchups = defaults.matchups;
  return true;
}

export function fixtureSchedule(now: number) {
  return {
    games: fixtureGames(1, CODES, now), stats: [],
    byeTeams: { '1': ['BUF', 'KC'], '2': [], '3': [], '4': [] },
    roundFirstKickoffAt: Object.fromEntries([1, 2, 3, 4].map(r => [String(r), now + 3_600_000 + (r - 1) * 7 * 86_400_000])),
  };
}

export function createFixtureLeague(options:{id?:string;name?:string;managerCount?:ManagerCount;now?:number}={}):LeagueState {
  const seats = fixtureSeats(options.managerCount ?? 4);
  const players:Player[]=named.map(([name,position,nflTeam],rank)=>({id:`player-${rank+1}`,name,position,nflTeam,rank:rank+1,fixture:true}));
  for(const [position,target] of [['QB',14],['RB',48],['WR',48],['TE',48],['K',14],['DEF',14]] as [Position,number][]){let n=players.filter(p=>p.position===position).length;while(n<target){const nflTeam=CODES[n%CODES.length];n++;players.push({id:`player-${players.length+1}`,name:position==='DEF'?`${nflTeam} Defense`:`Sample ${position} ${String(n).padStart(2,'0')}`,position,nflTeam,rank:players.length+1,fixture:true});}}
  return {id:options.id??'fourth-and-friends',name:options.name??'Fourth & Friends',revision:0,phase:'setup',round:1,...seats,players,rules:{ownership:'team',benchAllocation:'team',assignmentLock:'round-start',fractionalYardage:true,correctionWindowHours:48,scoring:{base:baseScoring(),positions:{}}},...fixtureSchedule(options.now ?? Date.now()),audit:[],fixture:true};
}
