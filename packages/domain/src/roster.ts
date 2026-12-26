import { SLOTS } from './fixtures.ts';
import type { Player, Slot } from './types.ts';

export function eligibleSlots(player: Player): Slot[] {
  if (player.position === 'QB') return ['SFLEX'];
  if (player.position === 'K' || player.position === 'DEF') return ['DEF/K'];
  return [player.position, 'FLEX', 'SFLEX'];
}

export function fitRoster(players: Player[]): Partial<Record<Slot, string>> | null {
  if (players.length > SLOTS.length || new Set(players.map(p => p.id)).size !== players.length) return null;
  const sorted = [...players].sort((a, b) => eligibleSlots(a).length - eligibleSlots(b).length);
  const result: Partial<Record<Slot, string>> = {};
  function visit(index: number): boolean {
    if (index === sorted.length) return true;
    const player = sorted[index];
    for (const slot of eligibleSlots(player)) {
      if (result[slot]) continue;
      result[slot] = player.id;
      if (visit(index + 1)) return true;
      delete result[slot];
    }
    return false;
  }
  return visit(0) ? result : null;
}
