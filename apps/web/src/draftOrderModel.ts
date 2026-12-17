import { draftOrderIssue, type draftLayout, type Manager, type Team } from '@howieszn/domain';

export type OrderLayout = ReturnType<typeof draftLayout>;

export interface Seat {
  number: number;
  team: Team;
  manager: Manager;
}

export interface ManagerSeats {
  manager: Manager;
  seats: Seat[];
}

export interface Seating {
  teams: Team[];
  managers: Manager[];
  order: string[];
}

// A seat is an index in the first round. Moving it never changes a team's
// identity, manager, queue or playoff matchup.
export function describeOrder({ teams, managers, order }: Seating) {
  const issue = draftOrderIssue(order, teams, managers);
  const seats: Seat[] = [];
  const groups = new Map<string, ManagerSeats>();
  if (!issue) {
    const byId = new Map(teams.map(team => [team.id, team]));
    const owners = new Map(managers.map(manager => [manager.id, manager]));
    order.forEach((id, index) => {
      const team = byId.get(id)!;
      const manager = owners.get(team.managerId)!;
      const seat = { number: index + 1, team, manager };
      seats.push(seat);
      if (!groups.has(manager.id)) groups.set(manager.id, { manager, seats: [] });
      groups.get(manager.id)!.seats.push(seat);
    });
  }
  return { issue, seats, groups: Array.from(groups.values()) };
}

export function swapSeats(order: string[], first: number, second: number) {
  const next = order.slice();
  [next[first - 1], next[second - 1]] = [next[second - 1], next[first - 1]];
  return next;
}

// Groups are ordered by first appearance. Move a manager into another group's
// positions, shifting the intervening groups and keeping each team's relative order.
function rankManagers(groups: ManagerSeats[], next: ManagerSeats[]) {
  const order: string[] = [];
  groups.forEach((group, rank) => {
    group.seats.forEach(({ number }, index) => {
      order[number - 1] = next[rank].seats[index].team.id;
    });
  });
  return order;
}

export function moveManager(groups: ManagerSeats[], from: number, to: number) {
  const next = groups.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return rankManagers(groups, next);
}

// Reset just the visible manager ranking, retaining custom team sequences
// when the commissioner switches between draft modes.
export function defaultManagerOrder(groups: ManagerSeats[], managers: Manager[]) {
  const byId = new Map(groups.map(group => [group.manager.id, group]));
  return rankManagers(groups, managers.map(manager => byId.get(manager.id)!));
}
