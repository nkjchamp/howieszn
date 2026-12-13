import type { LeagueState } from '@howieszn/domain';

// Team and matchup arrays keep their original order when the commissioner moves a pick.
export function readDraftSeats({ draft, teams }: Pick<LeagueState, 'draft' | 'teams'>, viewerId: string) {
  const byId = new Map(teams.map(team => [team.id, team]));
  return draft.order.map((id, index) => {
    const team = byId.get(id);
    return { seat: index + 1, team, mine: team?.managerId === viewerId };
  });
}
