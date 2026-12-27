import {
  applyCommand, createNflLeague, nflAlive, SLOTS, type Command, type LeagueState,
  type Matchup, type NflField, type Player, type Position, type Team,
} from '@howieszn/domain';
import { planLineup, slotAbsence } from './lineupPlan.ts';

export const rounds = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];
export const winter = { id: 'winter-classic', name: 'Winter Classic', year: 2026 };
const kickoff = Date.UTC(winter.year + 1, 0, 10);
const managers = ['Lee', 'Jordan', 'Casey', 'Alex'];

// Synthetic clubs and players keep this self-contained. Only the field is
// invented. Drafting, reseeding, stats, locks and transfers use the league engine.
function winterField(): NflField {
  const clubs = ['Harbor', 'Delta', 'Mesa', 'Bayview', 'Grove', 'Canyon', 'Valley',
    'Heights', 'Summit', 'River', 'North', 'Easton', 'Brook', 'Westport'];
  const teams = clubs.map((name, i) => ({
    name, code: name.slice(0, 3).toUpperCase(), seed: i % 7 + 1, conference: i < 7 ? 'AFC' as const : 'NFC' as const,
  }));
  const positions: Position[] = ['QB', 'RB', 'WR', 'TE', 'WR', 'DEF', 'RB', 'K', 'TE', 'WR', 'RB', 'WR'];
  const first = ['Sam', 'Cal', 'Ty', 'Malik', 'Ari', 'Otis', 'Jay', 'Eli', 'Finn', 'Max', 'Drew', 'Ray', 'Cole', 'Jayden'];
  const last = ['Banks', 'Rowe', 'West', 'Delgado', 'Davis', 'Ward', 'Moore', 'Little', 'Reed', 'Fox', 'Cole', 'Hill', 'Frost', 'Pike'];
  const players = positions.flatMap((position, depth) => teams.map((club, i): Player => ({
    name: position === 'DEF' ? club.name + ' D/ST' : first[(i + depth) % first.length] + ' ' + last[(i + depth * 2) % last.length],
    id: club.code + '-' + depth, position, nflTeam: club.code, fixture: false,
    rank: depth * teams.length + (i + depth * 3) % teams.length + 1,
  })));
  return { season: winter.year, asOf: kickoff, source: 'Fictional rehearsal', projected: false, teams, players };
}

const now = (state: LeagueState) => kickoff + state.revision * 1000;
function send(state: LeagueState, command: Command, actorId = state.managers[0].id) {
  return applyCommand(state, command, { actorId, now: now(state) });
}

export function openPlayoffs(): LeagueState {
  const league = createNflLeague({ id: winter.id, name: winter.name, managerNames: managers,
    field: winterField(), now: kickoff, rehearsal: true });
  const draft = send(league, { type: 'draft.start' });
  return autoLineups(send(draft, { type: 'rehearsal.draft', through: 'end' }), 'opponents');
}

export function changeLineup(state: LeagueState, teamId: string, lineup: Team['lineup']) {
  return send(state, { type: 'lineup.set', teamId, lineup });
}

export function fillPlan(state: LeagueState, team: Team) {
  return planLineup(state, team.id, now(state));
}

export function playHalf(state: LeagueState) {
  return send(state, { type: 'rehearsal.play', stage: 'halftime' });
}

export function finishRound(state: LeagueState) {
  let result = send(state, { type: 'rehearsal.play', stage: 'final' });
  const matches = result.matchups.filter(m => m.round === result.round);
  if (matches.some(m => m.status === 'ready')) result = send(result, { type: 'rehearsal.settle' });
  for (const match of matches.filter(m => m.status === 'tied')) {
    // The engine leaves exact ties to the commissioner. Make this demo's
    // fallback explicit and reproducible even when both lineups score zero.
    const winnerTeamId = result.draft.order.find(id => match.teamIds.includes(id));
    result = send(result, { type: 'matchup.settle', matchupId: match.id, winnerTeamId,
      reason: 'Tied on points and surviving starters. Earlier draft pick wins this rehearsal.' });
  }
  return result.round === 4 ? send(result, { type: 'round.advance' }) : result;
}

export function nextRound(state: LeagueState) {
  return autoLineups(send(state, { type: 'round.advance' }), 'opponents');
}

export function autoLineups(state: LeagueState, target: 'opponents' | 'mine') {
  let next = state;
  for (const team of next.teams) {
    const mine = team.managerId === next.managers[0].id;
    if (team.eliminatedRound || mine !== (target === 'mine')) continue;
    const plan = fillPlan(next, team);
    if (plan) next = send(next, { type: 'lineup.set', teamId: team.id, lineup: plan.lineup }, team.managerId);
  }
  return next;
}

export function transfers(state: LeagueState, match: Matchup) {
  const alive = nflAlive(state, match.round);
  const players = new Map(state.players.map(p => [p.id, p]));
  return match.capturedPlayerIds.map(id => {
    const player = players.get(id)!;
    return { player, available: match.round < 4 && alive.has(player.nflTeam) && !player.inactive };
  }).sort((a, b) => Number(b.available) - Number(a.available) || a.player.rank - b.player.rank);
}

// Winter Classic uses independent team benches. Count newly playable slots,
// not rows in the change list (a flex move can change two rows for one gain).
export function reviewLineups(state: LeagueState) {
  if (state.id !== winter.id || !state.rehearsal || state.phase !== 'active' ||
      state.games.some(game => game.round === state.round)) return null;
  const teams = state.teams.filter(t => t.managerId === state.managers[0].id && !t.eliminatedRound);
  if (!teams.length) return null;
  const players = new Map(state.players.map(p => [p.id, p]));
  const alive = nflAlive(state, state.round - 1);
  const byes = new Set(state.byeTeams?.[state.round]);
  const reason = (player?: Player) => slotAbsence(player, alive, byes, true);
  const captures = state.matchups.filter(m => m.round < state.round && m.status === 'settled' && m.winnerTeamId)
    .sort((a, b) => b.round - a.round);
  const slots = teams.length * SLOTS.length;
  let ready = 0;
  const suggestions = teams.flatMap(team => {
    const gaps = SLOTS.filter(slot => reason(players.get(team.lineup[slot] ?? '')));
    ready += SLOTS.length - gaps.length;
    const plan = gaps.length ? fillPlan(state, team) : null;
    if (!plan) return [];
    const changes = plan.changes.map(change => {
      const id = change.after?.id;
      const fromSlot = id ? SLOTS.find(s => team.lineup[s] === id) : undefined;
      const win = id && !fromSlot && captures.find(m => m.winnerTeamId === team.id && m.capturedPlayerIds.includes(id));
      const source = win ? state.teams.find(t => t.id !== team.id && win.teamIds.includes(t.id)) : undefined;
      return { ...change, reason: reason(change.before), fromSlot, source };
    });
    return [{ team, lineup: plan.lineup, changes, unfilled: plan.unfilled, added: gaps.length - plan.unfilled.length }];
  });
  const added = suggestions.reduce((n, s) => n + s.added, 0);
  return { slots, ready, added, suggestions };
}

export type LineupSuggestion = NonNullable<ReturnType<typeof reviewLineups>>['suggestions'][number];
