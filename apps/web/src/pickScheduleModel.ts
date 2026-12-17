import { draftRounds, SLOTS, type DraftPick, type LeagueState, type Player } from '@howieszn/domain';
import { describeOrder, type Seating } from './draftOrderModel.ts';

export function pickLabel(index: number, width = 16) {
  return (Math.floor(index / width) + 1) + '.' + String(index % width + 1).padStart(2, '0');
}

// One schedule drives the home headline, each team row and the draft room.
export function homePicks({ draft, managers, teams, rules }: LeagueState, managerId: string) {
  const schedule = buildPickSchedule({ order: draft.order, managers, teams, benchSpots: rules.benchSpots }, managerId);
  const byTeam = new Map<string, string>();
  let next: string | undefined;
  for (const round of schedule?.rounds ?? []) {
    for (const turn of round.turns) {
      if (turn.overall <= draft.picks.length || byTeam.has(turn.team.id)) continue;
      next ??= turn.label;
      byTeam.set(turn.team.id, turn.label);
    }
  }
  return { next, byTeam };
}

// An omitted pick list is a preview. An empty list means the draft has begun.
export function buildPickSchedule(seating: Seating & { benchSpots?: number }, managerId: string, picks?: readonly DraftPick[], players?: readonly Player[]) {
  const group = describeOrder(seating).groups.find(entry => entry.manager.id === managerId);
  if (!group) return null;
  const width = seating.order.length;
  const names = new Map(players?.map(player => [player.id, player.name]));
  let previous = 0;
  let backToBacks = 0;
  const rounds = Array.from({ length: draftRounds(seating) }, (_, index) => {
    const reverse = index % 2 === 1;
    const seats = reverse ? group.seats.slice().reverse() : group.seats;
    const turns = seats.map(({ number, team }) => {
      const position = reverse ? width + 1 - number : number;
      const overall = index * width + position;
      const pick = picks?.[overall - 1];
      // Consecutive turns can cross round boundaries or belong to different teams.
      const consecutive = previous > 0 && overall === previous + 1;
      if (consecutive) backToBacks++;
      previous = overall;
      return {
        overall, position, team, seat: number, consecutive,
        label: pickLabel(overall - 1, width),
        teamLabel: team.name.replace(group.manager.name + ' · ', '').replace(/^Your team (\d+)$/, 'Team $1'),
        current: picks !== undefined && picks.length === overall - 1,
        result: !pick ? null : pick.playerId === null ? 'Passed' : names.get(pick.playerId) ?? 'Picked',
      };
    });
    return { round: index + 1, reverse, bench: index >= SLOTS.length, turns };
  });
  const turns = rounds.flatMap(round => round.turns);
  const next = picks && turns.find(turn => turn.overall > picks.length);
  return {
    rounds, total: turns.length, backToBacks,
    next: picks && next ? { overall: next.overall, away: next.overall - 1 - picks.length } : null,
  };
}
