import {
  SeasonDraftError, seasonDraftMemberAt, startSeasonDraft,
  type SeasonDraft, type SeasonDraftCommand, type SeasonDrafter, type SeasonDraftMode,
} from './seasonDraft.ts';

type Start = Extract<SeasonDraftCommand, { type: 'start' }>;

// No seed, roster order or team choices come from the browser. The settings
// keep the existing start envelope compatible with retries and stored drafts.
export const randomBracketStart = Object.freeze({
  type: 'start', assignment: 'random', style: 'linear', seconds: 0, deadline: null, autoFinish: true,
} as const satisfies Start);

// The standalone rehearsal runs without a server. Reject the uneven tail of
// the byte range to give every available slot exactly the same probability.
function browserDraw(upperExclusive: number): number {
  const max = 256 - 256 % upperExclusive;
  const sample = new Uint8Array(1);
  do { globalThis.crypto.getRandomValues(sample); } while (sample[0] >= max);
  return sample[0] % upperExclusive;
}

/** One complete deal, stored in the same frozen slot ownership ledger used by
 * drafted brackets. The server calls this only for an authorized, full lobby
 * inside its start transaction, with a trusted random integer source. */
export function assignBracket(mode: SeasonDraftMode, members: readonly SeasonDrafter[], command: Start,
  now: number, draw: (upperExclusive: number) => number = browserDraw): SeasonDraft {
  const { planRevision, ...drawSettings } = command;
  if (mode !== 'bracket' || (planRevision !== undefined && (!Number.isSafeInteger(planRevision) || planRevision < 0))
    || Object.keys(drawSettings).length !== Object.keys(randomBracketStart).length
    || Object.entries(randomBracketStart).some(([key, value]) => command[key as keyof Start] !== value)) {
    throw new SeasonDraftError('Random assignment is only available for a bracket without a pick clock or deadline.');
  }
  const { assignment, ...settings } = randomBracketStart;
  const draft = startSeasonDraft(mode, members, settings, now);
  const slots = draft.assets.map(asset => asset.id);
  // Fisher–Yates changes ownership only. The regional draw and the pool's
  // original order remain identical for every season and scoring rule.
  for (let i = slots.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) throw new SeasonDraftError('The draw failed. Try again.');
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  return {
    ...draft, assignment, status: 'complete',
    picks: slots.map((assetId, index) => ({
      assetId, memberId: seasonDraftMemberAt(draft, index)!, at: now, source: 'random',
    })),
  };
}
