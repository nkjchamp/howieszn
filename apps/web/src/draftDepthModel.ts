import { wildCardMatchups } from '@howieszn/client';
import {
  benchSpots, draftPositionLimits, eligibleSlots, isBenchRound, remainingPoolSlots, SLOTS,
  type LeagueState, type Position, type Slot,
} from '@howieszn/domain';

const positions: Position[] = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];

export function draftDepth(state: LeagueState, viewerId: string, teamId: string) {
  const teams = state.teams.filter(team => team.managerId === viewerId);
  const team = teams.find(t => t.id === teamId) ?? teams[0];
  if (!team) return null;

  const pooled = state.rules.draftDestination === 'pool';
  const shared = state.rules.benchAllocation === 'manager';
  const poolSlots = pooled ? remainingPoolSlots(state, viewerId) : null;
  const openings = SLOTS.map(slot => ({
    slot, count: poolSlots ? poolSlots[slot] : Number(!team.lineup[slot]),
  })).filter(item => item.count > 0);
  const openStarters = openings.reduce((sum, item) => sum + item.count, 0);

  // A shared bench serves every team, even when starters go to one roster.
  // Count reserve turns by overall pick so both manager and team rounds work.
  const reserveTeams = new Set((pooled || shared ? teams : [team]).map(t => t.id));
  const capacity = benchSpots(state.rules) * reserveTeams.size;
  const reserveTurns = state.draft.picks.slice(state.teams.length * SLOTS.length);
  const reservesLeft = capacity - reserveTurns.filter(p => reserveTeams.has(p.teamId)).length;
  const benchRound = isBenchRound(state);

  const taken = new Set(state.draft.picks.map(p => p.playerId));
  const matchups = wildCardMatchups(state);
  const reserved = draftPositionLimits(state, team.id);
  const available = state.players.filter(p => !taken.has(p.id));
  const rows = positions.map(position => {
    const players = available.filter(p => p.position === position);
    const games = players.filter(p => matchups.get(p.nflTeam)?.kind === 'game').length;
    // One possible destination per position. Multiple rows may point to
    // the same FLEX, SFLEX or DEF/K opening, so only count openings above.
    let fit: Slot | 'Bench' | 'Reserved' | undefined;
    if (players.length) {
      if (benchRound) {
        if (reservesLeft > 0) fit = 'Bench';
      } else {
        fit = eligibleSlots(players[0]).find(slot => openings.some(item => item.slot === slot));
        if (fit && reserved.has(position)) fit = 'Reserved';
      }
    }
    return { position, left: players.length, games, fit };
  });

  return { team, teams, shared, pooled, openings, openStarters, reservesLeft, capacity, benchRound, rows };
}
