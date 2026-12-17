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

// Pool swaps may exchange a starter for a reserve. Keep as many prior
// starters as possible, then favor their original slots. Each mask records
// the best legal assignment for one of the 64 subsets of starter slots.
export function fitDraftRoster(players: Player[], preferred: Partial<Record<Slot, string>> = {}) {
  if (players.length < SLOTS.length || new Set(players.map(p => p.id)).size !== players.length) return null;
  const starters = new Set(Object.values(preferred));
  if (!starters.size) {
    const firstSix = fitRoster(players.slice(0, SLOTS.length));
    if (firstSix || players.length === SLOTS.length) return firstSix;
  }
  type Match = { score: number; lineup: Partial<Record<Slot, string>> };
  const full = (1 << SLOTS.length) - 1;
  const best: (Match | undefined)[] = [{ score: 0, lineup: {} }];
  for (const player of players) {
    const slots = eligibleSlots(player);
    const keep = starters.has(player.id) ? SLOTS.length + 1 : 0;
    // Every assignment increases the mask. Descending order prevents
    // this player from being selected a second time in the same pass.
    for (let mask = full - 1; mask >= 0; mask--) {
      const prior = best[mask];
      if (!prior) continue;
      for (const slot of slots) {
        const bit = 1 << SLOTS.indexOf(slot);
        if (mask & bit) continue;
        const score = prior.score + keep + Number(preferred[slot] === player.id);
        const next = mask | bit;
        if (score > (best[next]?.score ?? -1)) {
          best[next] = { score, lineup: { ...prior.lineup, [slot]: player.id } };
        }
      }
    }
  }
  return best[full]?.lineup ?? null;
}
