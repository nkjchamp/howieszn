import type { DraftPick, Player } from '@howieszn/domain';

export type DraftSortKey = 'rank' | 'player' | 'position' | 'team' | 'fppg' | 'queue' | 'pick';
export type DraftSort = { key: DraftSortKey; direction: 'ascending' | 'descending' };

export function nextDraftSort(sort: DraftSort, key: DraftSortKey): DraftSort {
  const descending = key === sort.key ? sort.direction === 'ascending' : key === 'fppg';
  return { key, direction: descending ? 'descending' : 'ascending' };
}

interface SortContext {
  rates: ReadonlyMap<string, number>;
  queue: readonly string[];
  picks: readonly DraftPick[];
}

const text = new Intl.Collator('en', { sensitivity: 'base' });

// Sort a view only. Preserve draft rank for ties, regardless of the direction.
export function sortDraftPlayers(players: readonly Player[], { key, direction }: DraftSort,
  { rates, queue, picks }: SortContext): Player[] {
  const sign = direction === 'ascending' ? 1 : -1;
  const order = new Map<string, number>();
  if (key === 'queue') queue.forEach((id, i) => order.set(id, i));
  if (key === 'pick') {
    for (const pick of picks) if (pick.playerId !== null) order.set(pick.playerId, pick.index);
  }

  function compare(a: Player, b: Player): number {
    switch (key) {
      case 'rank': return sign * (a.rank - b.rank);
      case 'player': return sign * text.compare(a.name, b.name);
      case 'position': return sign * text.compare(a.position, b.position);
      case 'team': return sign * text.compare(a.nflTeam, b.nflTeam);
      case 'queue': return sign * ((order.get(a.id) ?? queue.length) - (order.get(b.id) ?? queue.length));
      case 'pick':
      case 'fppg': {
        const values = key === 'pick' ? order : rates;
        const left = values.get(a.id) ?? NaN;
        const right = values.get(b.id) ?? NaN;
        // Missing values always follow real scores (including zero and negatives).
        if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : 0;
        if (!Number.isFinite(right)) return -1;
        return sign * (left - right);
      }
    }
  }

  return [...players].sort((a, b) => compare(a, b) || a.rank - b.rank || a.id.localeCompare(b.id));
}
