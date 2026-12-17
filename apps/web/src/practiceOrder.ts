import { draftLayout, draftOrderIssue, fixtureSeats, type LeagueRules, type ManagerCount, type PracticeLayout, type PracticeOrder } from '@howieszn/domain';
import type { Seating } from './draftOrderModel.ts';

export interface ProposedPractice {
  order: PracticeOrder;
  managerName: string;
  pooled?: boolean;
}

// Pass public settings and numeric positions to the simulator. A team's number follows its
// original owner and position on that manager's team list, even after a swap.
export function practiceOrder({ teams, managers, order }: Seating, managerId: string, benchSpots?: number, rules?: Partial<LeagueRules>): PracticeOrder | null {
  const managerIndex = managers.findIndex(manager => manager.id === managerId);
  if (managerIndex < 0 || draftOrderIssue(order, teams, managers)) return null;
  const managerCount = managers.length as ManagerCount;
  const positions = new Map<string, number>();
  managers.forEach((manager, index) => {
    teams.filter(team => team.managerId === manager.id).forEach((team, number) => {
      positions.set(team.id, index + number * managerCount);
    });
  });
  return {
    managerCount, managerIndex, order: order.map(id => positions.get(id)!),
    ...(benchSpots !== undefined && { benchSpots }),
    ...(rules && { draftStyle: rules.draftStyle ?? 'snake' }),
    ...(rules?.benchAllocation === 'manager' && { benchAllocation: rules.benchAllocation }),
  };
}

export function practicePreview(layout: PracticeLayout) {
  const { managers, teams, draft } = fixtureSeats('managerCount' in layout ? layout.managerCount : layout.teams === 1 ? 16 : 4);
  const managerId = managers['managerIndex' in layout ? layout.managerIndex : layout.seat - 1].id;
  const order = 'order' in layout ? layout.order.map(index => teams[index].id) : draft.order;
  const draftPlan = draftLayout({ teams, managers, draft: { order }, rules: layout });
  const mine = new Set(teams.filter(team => team.managerId === managerId).map(team => team.id));
  const seats = draftPlan.order.flatMap((id, i) => mine.has(id) ? [i + 1] : []);
  return { seating: { teams, managers, order }, managerId, seats, draftPlan };
}
