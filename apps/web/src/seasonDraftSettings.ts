import { activeMs, clockEnd, slowSeconds, validQuietHours, type QuietHours } from '../../../packages/domain/src/draft-time.mjs';
import type { SeasonDraftPlan, SeasonDraftSetup } from '@howieszn/domain';

export const standardTimes = [[0, 'Untimed'], [30, '30 seconds'], [60, '1 minute'], [120, '2 minutes']] as const;
export const draftTypes = ['Standard', 'Slow draft', 'Autopick'] as const;
export type DraftForm = {
  revision: number;
  method: 'draft' | 'random' | 'quick' | 'lineup';
  pickups: 'free' | 'off';
  type: typeof draftTypes[number];
  style: SeasonDraftSetup['style'];
  standard: number;
  slow: number;
  pause: boolean;
  hours: QuietHours;
  schedule: boolean;
  meeting: string;
  end: string;
  autoFinish: boolean;
};

export const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const popular = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix',
  'America/Anchorage', 'Pacific/Honolulu', 'UTC'];
export const timeZones = [...new Set([...popular, localZone, ...(Intl.supportedValuesOf?.('timeZone') ?? [])])];

export function localInput(at?: number | null) {
  if (at == null) return '';
  return new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function initialDraftForm(bracket: boolean, plan?: SeasonDraftPlan): DraftForm {
  const slow = plan && slowSeconds.includes(plan.seconds);
  return {
    revision: plan?.revision ?? 0,
    pickups: plan?.seasonFormat ? plan.pickups ?? 'off' : 'free',
    method: bracket ? 'draft' : plan && !plan.seasonFormat ? 'quick' : 'lineup',
    type: plan?.autopick ? 'Autopick' : slow ? 'Slow draft' : 'Standard',
    style: plan?.style ?? 'snake',
    standard: plan && !slow && !plan.autopick ? plan.seconds : 60,
    slow: slow ? plan.seconds : slowSeconds[0],
    pause: !!plan?.quietHours, hours: plan?.quietHours ?? { start: '02:00', end: '10:00', timeZone: 'America/New_York' },
    schedule: plan?.scheduledAt != null, meeting: localInput(plan?.scheduledAt),
    end: localInput(plan?.deadline), autoFinish: plan?.autoFinish ?? true,
  };
}

// Preserve the original instant if an unchanged wall time falls in the repeated hour at DST end.
function instant(text: string, saved?: number | null) {
  if (!text) return null;
  if (saved != null && text === localInput(saved)) return saved;
  const at = new Date(text).getTime();
  return Number.isFinite(at) && localInput(at) === text ? at : NaN;
}

export function draftSettings(form: DraftForm, plan?: SeasonDraftPlan): SeasonDraftSetup {
  const slow = form.type === 'Slow draft';
  const auto = form.type === 'Autopick';
  return {
    style: form.style, seconds: auto ? 0 : slow ? form.slow : form.standard,
    deadline: auto ? null : instant(form.end, plan?.deadline), autoFinish: auto || !form.end || form.autoFinish,
    scheduledAt: form.schedule ? instant(form.meeting, plan?.scheduledAt) : null,
    ...(slow && form.pause && { quietHours: form.hours }),
    ...(form.method === 'lineup' && { seasonFormat: 'lineup', pickups: form.pickups }),
    ...(auto && { autopick: true }),
  };
}

export function timingErrors(settings: SeasonDraftSetup, scheduled: boolean, now: number) {
  const { quietHours, scheduledAt, deadline } = settings;
  const limit = Date.UTC(10000, 0, 1);
  const meeting = scheduled && (scheduledAt == null || !Number.isFinite(scheduledAt) || scheduledAt <= 0 || scheduledAt >= limit);
  const hours = quietHours && !validQuietHours(quietHours);
  const end = deadline != null && (!Number.isFinite(deadline) || deadline >= limit || deadline <= Math.max(now, scheduledAt ?? 0));
  return { meeting, hours, end, invalid: !!(meeting || hours || end), past: scheduledAt != null && scheduledAt <= now };
}

export function pickLabel(settings: SeasonDraftSetup) {
  if (settings.autopick) return 'Autopick';
  if (slowSeconds.includes(settings.seconds)) return 'Slow draft · ' + settings.seconds / 3600 + 'h per pick';
  const time = standardTimes.find(([s]) => s === settings.seconds)?.[1];
  return 'Standard · ' + (settings.seconds ? time + ' per pick' : 'Untimed');
}

export function finishEstimate(start: number, picks: number, seconds: number, quiet?: QuietHours) {
  if (!seconds || !Number.isFinite(start) || (quiet && !validQuietHours(quiet))) return null;
  const duration = picks * seconds * 1000;
  // Near-daylong breaks can put the last pick years away. Bound the work for each form edit.
  const horizon = start + 366 * 86_400_000;
  if (quiet && activeMs(start, horizon, quiet) < duration) return Infinity;
  return clockEnd(start, duration, quiet);
}
