import { DomainError } from './types.ts';
import type { LeagueState, Player, Position } from './types.ts';

export function fail(code: string, message: string, details: Record<string, unknown> = {}): never {
  throw new DomainError(code, message, details);
}
export function check(condition: unknown, code: string, message: string): asserts condition {
  if (!condition) fail(code, message);
}
export const POSITIONS: Position[] = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
export function player(state: LeagueState, id: string): Player {
  const found = state.players.find(p => p.id === id);
  if (!found) fail('NOT_FOUND', 'Player not found', { playerId: id });
  return found;
}
export function leagueName(name: string): string {
  check(typeof name === 'string' && name.trim().length > 0 && name.length <= 80, 'INVALID_NAME', 'Use a league name between 1 and 80 characters');
  return name.trim();
}

// PostgreSQL jsonb can return object keys in a different order than the fixture.
// Array order still matters for draft seats, matchups and queues.
export function sameData(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const entries = Object.entries(left);
  return entries.length === Object.keys(right).length &&
    entries.every(([key, value]) => Object.hasOwn(right, key) && sameData(value, (right as Record<string, unknown>)[key]));
}
