/** Daily local times use HH:MM in one league-wide IANA zone. */
export interface QuietHours { start: string; end: string; timeZone: string }
export const slowSeconds: readonly number[];
export function validQuietHours(value: unknown): value is QuietHours;
export function isQuiet(now: number, quiet?: QuietHours | null): boolean;
export function quietEnd(now: number, quiet?: QuietHours | null): number | null;
export function activeMs(start: number, end: number, quiet?: QuietHours | null): number;
export function clockEnd(start: number, duration: number, quiet?: QuietHours | null): number;
