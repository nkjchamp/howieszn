import { fetchField, fallbackField } from './nfl-field.ts';
import { fetchScores, fetchWeek, fetchLiveWeek } from './nfl-feed.ts';
import type { NflSource } from './nfl-service.ts';

export const nfl: NflSource = { fetchField, fallbackField, fetchScores, fetchWeek, fetchLiveWeek };
