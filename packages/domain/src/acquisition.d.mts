/** Regular-season football rules. All bids use whole, non-cash units. */
export interface WaiverRules {
  mode: 'fab' | 'rolling' | 'free' | 'off';
  budget: number;
  minimum: number;
  days: number;
  /** Daily processing hour in America/New_York. */
  hour: number;
  continuous: boolean;
  /** Maximum successful weekly pickups. Zero means unlimited. */
  limit: number;
  /** First post-game run, Tuesday through Thursday. */
  clearDay: 2 | 3 | 4;
}
export function defaultWaivers(): WaiverRules;
export function normalizeWaivers(input: unknown): WaiverRules;
