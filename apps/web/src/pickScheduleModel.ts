import { draftLayout, draftTeamIdAt, type Draft, type DraftPick, type LeagueRules, type LeagueState, type Player } from '@howieszn/domain';
import { describeOrder, type Seating } from './draftOrderModel.ts';

export function pickLabel(index: number, width = 16) {
  return (Math.floor(index / width) + 1) + '.' + String(index % width + 1).padStart(2, '0');
}

// One schedule drives the home headline, each team row and the draft room.
export function homePicks({ draft, managers, teams, rules }: LeagueState, managerId: string) {
  const schedule = buildPickSchedule({ order: draft.order, managers, teams, draft, rules }, managerId);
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

type Schedule = Seating & {
  benchSpots?: number;
  rules?: Partial<LeagueRules>;
  draft?: Pick<Draft, 'status' | 'roundSize'>;
};

// An omitted pick list is a preview. An empty list means the draft has begun.
export function buildPickSchedule(seating: Schedule, managerId: string, picks?: readonly DraftPick[], players?: readonly Player[]) {
  const group = describeOrder(seating).groups.find(entry => entry.manager.id === managerId);
  if (!group) return null;
  const state = {
    teams: seating.teams, managers: seating.managers,
    rules: seating.rules ?? { benchSpots: seating.benchSpots },
    draft: { ...seating.draft, order: seating.order },
  };
  const layout = draftLayout(state);
  const { width } = layout;
  const mine = new Map(group.seats.map(({ team }) => [team.id, team]));
  const seats = layout.order.flatMap((team, i) => mine.has(team) ? [i + 1] : []);
  const names = new Map(players?.map(player => [player.id, player.name]));
  let previous = 0;
  let backToBacks = 0;
  const rounds = Array.from({ length: layout.rounds }, (_, index) => {
    const reverse = layout.style === 'snake' && index % 2 === 1;
    const turns = (reverse ? seats.slice().reverse() : seats).map(number => {
      const position = reverse ? width + 1 - number : number;
      const overall = index * width + position;
      // A shared manager's seat stays fixed while the receiving team rotates.
      const team = mine.get(draftTeamIdAt(state, overall - 1)!)!;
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
    return { round: index + 1, reverse, bench: index >= layout.starterRounds, turns };
  });
  const turns = rounds.flatMap(round => round.turns);
  const next = picks && turns.find(turn => turn.overall > picks.length);
  return {
    rounds, width, total: turns.length, backToBacks,
    next: picks && next ? { overall: next.overall, away: next.overall - 1 - picks.length } : null,
  };
}

// In a live room the round label should match the board, including at a
// snake turn or when the commissioner gives a manager adjacent seats.
export function personalTurn(schedule: NonNullable<ReturnType<typeof buildPickSchedule>>, paused: boolean, resolving: boolean) {
  const { next, rounds, width } = schedule;
  if (!next) return null;
  const label = pickLabel(next.overall - 1, width);
  const live = !paused && !resolving;
  const heading = live && next.away === 1 ? 'You’re next' : null;
  if (live && next.away < 2 && rounds.some(round => round.turns.some(turn => turn.overall === next.overall + 1))) {
    return { heading: heading ?? 'Back-to-back', detail: label + ' + ' + pickLabel(next.overall, width) };
  }
  const status = paused ? 'Paused' : resolving ? 'Resolving' : 'Your turn';
  const wait = next.away === 1 ? '1 pick away' : next.away + ' picks away';
  const timing = heading ? '#' + next.overall + ' overall' : next.away ? wait : status;
  return { heading, detail: label + ' · ' + timing };
}
