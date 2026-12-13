import type { Game, LeagueState, ManagerCount, Matchup, Player, Position } from './types.ts';
import { baseScoring } from './scoring.ts';
export const SLOTS=['SFLEX','WR','RB','TE','DEF/K','FLEX'] as const;
const CODES=['BUF','BAL','CIN','KC','HOU','PHI','DET','SF','LAR','GB','DEN','LAC','MIN','ARI'];
const named:[string,Position,string][]=[['Josh Allen','QB','BUF'],['Ja’Marr Chase','WR','CIN'],['Lamar Jackson','QB','BAL'],['Jahmyr Gibbs','RB','DET'],['Justin Jefferson','WR','MIN'],['Jalen Hurts','QB','PHI'],['Saquon Barkley','RB','PHI'],['Amon-Ra St. Brown','WR','DET'],['Joe Burrow','QB','CIN'],['Christian McCaffrey','RB','SF'],['Nico Collins','WR','HOU'],['Puka Nacua','WR','LAR'],['George Kittle','TE','SF'],['Trey McBride','TE','ARI'],['Justin Herbert','QB','LAC'],['Brock Purdy','QB','SF'],['Ladd McConkey','WR','LAC'],['Derrick Henry','RB','BAL']];
export const FEATURED_PLAYER_COUNT = named.length;
export function fixtureGames(round:number,nflTeams:string[],now:number):Game[]{const playing=round===1?nflTeams.filter(t=>!['BUF','KC'].includes(t)):nflTeams;const games:Game[]=[];for(let i=0;i<playing.length;i+=2)games.push({id:`fixture-r${round}-g${i/2+1}`,round,nflTeams:[playing[i],playing[i+1]],startsAt:now+3600000+(i/2)*3600000,status:'scheduled',winner:null,sourceRevision:0});return games;}
export function newMatchup(round:number,index:number,teamIds:[string,string]):Matchup{return {id:`r${round}-m${index+1}`,round,teamIds,status:'provisional',winnerTeamId:null,capturedPlayerIds:[],settlementReason:null,settledAt:null,scoreAtSettlement:null,manualResolution:false,rostersAtSettlement:null,lineupsAtSettlement:null,correction:null};}
export function isManagerCount(count: number): count is ManagerCount {
  return [2, 4, 8, 16].includes(count);
}

export function fixtureSeats(count: ManagerCount): Pick<LeagueState, 'managers' | 'teams' | 'matchups' | 'draft'> {
  if (!isManagerCount(count)) throw new Error('Manager count must divide sixteen: 2, 4, 8, or 16');
  const names = ['Alex', 'Jordan', 'Sam', 'Casey', 'Morgan', 'Riley', 'Taylor', 'Cameron',
    'Drew', 'Jamie', 'Avery', 'Parker', 'Reese', 'Quinn', 'Skyler', 'Rowan'].slice(0, count);
  const managers = names.map((name, i) => ({ id: name.toLowerCase(), name, commissioner: i === 0, benchPlayerIds: [] }));
  const teams = Array.from({ length: 16 / count }, (_, n) => managers.map(manager => ({
    id: `${manager.id}-${n + 1}`, name: `${manager.name} · Team ${String(n + 1).padStart(2, '0')}`, managerId: manager.id,
    playerIds: [], lineup: {}, lineups: { '1': {} }, eliminatedRound: null,
  }))).flat();
  return {
    managers, teams,
    draft: {
      status: 'lobby', order: teams.map(team => team.id), picks: [],
      queues: Object.fromEntries(teams.map(team => [team.id, []])),
    },
    matchups: Array.from({ length: 8 }, (_, i) => newMatchup(1, i, [teams[i * 2].id, teams[i * 2 + 1].id])),
  };
}

export function createFixtureLeague(options:{id?:string;name?:string;managerCount?:ManagerCount;now?:number}={}):LeagueState {
  const seats = fixtureSeats(options.managerCount ?? 4);
  const players:Player[]=named.map(([name,position,nflTeam],rank)=>({id:`player-${rank+1}`,name,position,nflTeam,rank:rank+1,fixture:true}));
  for(const [position,target] of [['QB',14],['RB',48],['WR',48],['TE',48],['K',14],['DEF',14]] as [Position,number][]){let n=players.filter(p=>p.position===position).length;while(n<target){const nflTeam=CODES[n%CODES.length];n++;players.push({id:`player-${players.length+1}`,name:position==='DEF'?`${nflTeam} Defense`:`Sample ${position} ${String(n).padStart(2,'0')}`,position,nflTeam,rank:players.length+1,fixture:true});}}
  return {id:options.id??'fourth-and-friends',name:options.name??'Fourth & Friends',revision:0,phase:'setup',round:1,...seats,players,rules:{ownership:'team',benchAllocation:'team',assignmentLock:'round-start',fractionalYardage:true,correctionWindowHours:48,scoring:{base:baseScoring(),positions:{}}},games:fixtureGames(1,CODES,options.now??Date.now()),byeTeams:{'1':['BUF','KC'],'2':[],'3':[],'4':[]},roundFirstKickoffAt:Object.fromEntries([1,2,3,4].map(r=>[String(r),(options.now??Date.now())+3600000+(r-1)*7*86400000])),stats:[],audit:[],fixture:true};
}
