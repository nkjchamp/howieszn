import type { WildCardMatchup } from '@howieszn/client';
import type { Player } from '@howieszn/domain';

export function wildCardLabel(match: WildCardMatchup) {
  if (match.kind === 'out') return 'Missed playoffs';
  if (match.kind === 'unknown') return 'Opponent TBD';
  if (match.kind === 'bye') return match.projected ? 'Projected bye' : 'Bye';
  if (!match.opponent) return 'Opponent TBD';
  return (match.projected ? 'Proj. ' : '') + (match.home === false ? 'at ' : 'vs ') + match.opponent;
}

export function draftWarning(player: Player, match?: WildCardMatchup) {
  if (match?.kind === 'out') return 'This team missed the playoffs. This player will score zero points.';
  const bye = match?.kind === 'bye'
    ? match.projected ? 'Projected bye. If the seeds hold, this player scores zero in the Wild Card round.'
      : 'Wild Card bye. This player scores zero in the first round.'
    : '';
  const inactive = player.inactive ? 'Inactive last game. Check availability before drafting.' : '';
  return [bye, inactive].filter(Boolean).join(' ');
}
