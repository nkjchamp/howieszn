import type { Player } from '@howieszn/domain';
import type { WildCardMatchup } from '@howieszn/client';

export function openerLabel(match?: WildCardMatchup) {
  if (!match || match.kind === 'unknown') return 'TBD';
  if (match.kind === 'out') return 'Missed playoffs';
  if (match.kind === 'bye') return match.projected ? 'Projected bye' : 'Bye';
  return (match.projected ? 'Proj. ' : '') + (match.home ? 'vs ' : 'at ') + match.opponent;
}

export function openerCaution(match?: WildCardMatchup) {
  if (match?.kind === 'out') return 'Missed the playoffs. This player scores zero in every round.';
  if (match?.kind !== 'bye') return;
  return match.projected
    ? 'Projected Wild Card bye. If the seeds hold, this player scores zero in round one.'
    : 'Wild Card bye. This player scores zero in round one.';
}

// Same-position alternatives first. An explicit search can also bring
// back drafted players so a manager can compare against their own roster.
export function comparisonOptions(players: Player[], first: Player, taken: ReadonlySet<string | null>,
  rates: ReadonlyMap<string, number>, search: string) {
  const query = search.trim().toLowerCase();
  return players.filter(p => p.id !== first.id && (query
    ? (p.name + ' ' + p.nflTeam + ' ' + p.position).toLowerCase().includes(query)
    : !taken.has(p.id)))
    .sort((a, b) => Number(taken.has(a.id)) - Number(taken.has(b.id))
      || Number(b.position === first.position) - Number(a.position === first.position)
      || (rates.get(b.id) ?? -Infinity) - (rates.get(a.id) ?? -Infinity)
      || a.rank - b.rank || a.id.localeCompare(b.id));
}
