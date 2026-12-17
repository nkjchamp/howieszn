import { SLOTS } from './fixtures.ts';
import type { Player, Slot } from './types.ts';

export function eligibleSlots(player: Player): Slot[] {
  switch (player.position) {
    case 'QB': return ['SFLEX'];
    case 'K': case 'DEF': return ['DEF/K'];
    default: return [player.position, 'FLEX', 'SFLEX'];
  }
}

// A single team's roster has six slots. Process the least flexible positions
// first and try alternate FLEX assignments before rejecting a pick or swap.
export function fitRoster(players: Player[]): Partial<Record<Slot, string>> | null {
  if (players.length > SLOTS.length || new Set(players.map(p => p.id)).size !== players.length) return null;
  const sorted = [...players].sort((a, b) => eligibleSlots(a).length - eligibleSlots(b).length);
  const result: Partial<Record<Slot, string>> = {};
  function visit(index: number): boolean {
    if (index === sorted.length) return true;
    for (const slot of eligibleSlots(sorted[index])) {
      if (result[slot]) continue;
      result[slot] = sorted[index].id;
      if (visit(index + 1)) return true;
      delete result[slot];
    }
    return false;
  }
  return visit(0) ? result : null;
}
