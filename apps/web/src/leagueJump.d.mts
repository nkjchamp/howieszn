import type { Directory, Season } from './leagueDirectory.ts';
export function timingLabel(season: Season): string;
export function priority(a: Season, b: Season): number;
export function switchEntries(directory: Directory, currentId: string, query?: string):
  Array<{ name: string; description: string; href: string; active: boolean; season: Season }>;
export function openSwitcher(currentId: string, expectedViewer: string, canLeave?: () => boolean): void;
export function closeSwitcher(): void;
