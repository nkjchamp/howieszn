import { memo, useMemo } from 'react';
import type { SeasonDraftSetup } from '@howieszn/domain';
import { AlarmClock, Moon, TriangleAlert } from 'lucide-react';
import { slowSeconds } from '../../../packages/domain/src/draft-time.mjs';
import {
  draftTypes, finishEstimate, localZone, pickLabel, standardTimes, timeZones,
  type DraftForm, type timingErrors,
} from './seasonDraftSettings';

export function deadlineLabel(time: number) {
  return new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}
const zoneLabel = (zone: string) => zone.replaceAll('_', ' ');
const ZoneOptions = memo(function ZoneOptions({ selected }: { selected: string }) {
  const zones = timeZones.includes(selected) ? timeZones : [selected, ...timeZones];
  return <>{zones.map(zone => <option key={zone} value={zone}>{zoneLabel(zone)}</option>)}</>;
});

export function DraftReview({ settings, picks }: { settings: SeasonDraftSetup; picks: number }) {
  const { quietHours, scheduledAt, deadline, autoFinish } = settings;
  return <dl className="sd-review">
    <div><dt>Draft</dt><dd>{pickLabel(settings)}</dd></div>
    <div><dt>Order</dt><dd>{settings.style === 'snake' ? 'Snake' : 'Linear'} · {picks} picks</dd></div>
    {settings.seasonFormat === 'lineup' && <div><dt>Pickups</dt><dd>{settings.pickups === 'free' ? 'Immediate' : 'Off'}</dd></div>}
    {quietHours && <div><dt>Auto-pause</dt><dd>{quietHours.start}–{quietHours.end} · {zoneLabel(quietHours.timeZone)}</dd></div>}
    <div><dt>Draft time</dt><dd>{scheduledAt == null ? 'On demand' : deadlineLabel(scheduledAt)}</dd></div>
    {deadline != null && <div><dt>{autoFinish ? 'Auto-finish' : 'Deadline'}</dt><dd>{deadlineLabel(deadline)}</dd></div>}
  </dl>;
}

export function Projection({ start, picks, settings }: { start: number; picks: number; settings: SeasonDraftSetup }) {
  const { seconds, deadline, quietHours, autoFinish } = settings;
  const end = useMemo(() => finishEstimate(start, picks, seconds, quietHours), [start, picks, seconds, quietHours]);
  if (end == null) return null;
  const long = !Number.isFinite(end);
  const tight = deadline != null && end >= deadline;
  const Icon = tight || long ? TriangleAlert : AlarmClock;
  return <div className={'sd-estimate' + (tight || long ? ' sd-tight' : '')}>
    <Icon size={19} aria-hidden />
    <div><strong>{long ? 'This draft could take over a year' : 'Latest finish · ' + deadlineLabel(end)}</strong>
      <p>{picks} picks at full time{quietHours ? ' with daily pauses' : ''}. {tight
        ? autoFinish ? 'The deadline could trigger automatic picks. Shorten the clock or move the deadline.'
          : 'The draft may close with empty spots. Shorten the clock or move the deadline.'
        : 'Earlier picks shorten the draft.'}</p>
    </div>
  </div>;
}

export function DraftTiming({ form, edit, busy, settings, errors, now, picks }: {
  form: DraftForm; edit: (patch: Partial<DraftForm>) => void; busy: boolean; settings: SeasonDraftSetup;
  errors: ReturnType<typeof timingErrors>; now: number; picks: number;
}) {
  const slow = form.type === 'Slow draft';
  const auto = form.type === 'Autopick';
  const { hours } = form;
  const updateHours = (patch: Partial<typeof hours>) => edit({ hours: { ...hours, ...patch } });
  const start = Math.max(Math.ceil(now / 60_000) * 60_000, settings.scheduledAt ?? 0);
  return <>
    <div className="sd-section">
      <h3>Draft type</h3>
      <div className="sd-method sd-types" role="group" aria-label="Draft type">
        {draftTypes.map(type => <button type="button" key={type} disabled={busy} aria-pressed={type === form.type}
          onClick={() => edit({ type })}>{type}</button>)}
      </div>
      {slow && <>
        <h3>Time per pick</h3>
        <div className="sd-durations" role="group" aria-label="Time per pick">
          {slowSeconds.map(s => <button type="button" key={s} disabled={busy} aria-label={s / 3600 + (s === 3600 ? ' hour' : ' hours')} aria-pressed={form.slow === s}
            onClick={() => edit({ slow: s })}>{s / 3600}h</button>)}
        </div>
        <label className="sd-check sd-switch"><Moon size={17} aria-hidden />Overnight auto-pause
          <input type="checkbox" role="switch" checked={form.pause} disabled={busy} onChange={e => edit({ pause: e.target.checked })} />
        </label>
        {form.pause && <>
          <div className="sd-pair sd-hours">
            <label>Pause from
              <input type="time" required disabled={busy} value={hours.start} onChange={e => updateHours({ start: e.target.value })} />
            </label>
            <label>Resume at
              <input type="time" required disabled={busy} value={hours.end} onChange={e => updateHours({ end: e.target.value })} />
            </label>
          </div>
          <label>League time zone
            <select value={hours.timeZone} disabled={busy} onChange={e => updateHours({ timeZone: e.target.value })}>
              <ZoneOptions selected={hours.timeZone} />
            </select>
          </label>
          {errors.hours ? <p role="alert" className="field-warning">Choose two different times and a valid time zone.</p>
            : <p className="small">Only the clock pauses. You can still pick on your turn. The next manager gets their full clock when it resumes.</p>}
        </>}
      </>}
      <div className={auto || slow ? '' : 'sd-pair'}>
        <label>Draft order
          <select value={form.style} disabled={busy} onChange={e => edit({ style: e.target.value === 'snake' ? 'snake' : 'linear' })}>
            <option value="snake">Snake</option><option value="linear">Linear</option>
          </select>
        </label>
        {!auto && !slow && <label>Pick clock
          <select value={form.standard} disabled={busy} onChange={e => edit({ standard: Number(e.target.value) })}>
            {standardTimes.map(([s, label]) => <option key={s} value={s}>{label}</option>)}
          </select>
        </label>}
      </div>
      <p className="small">Join order {form.style === 'snake' ? 'reverses each round.' : 'repeats each round.'} {auto
        ? 'Starting fills every roster immediately.' : !!settings.seconds && 'At zero, autopick checks the queue first.'}</p>
    </div>
    <div className="sd-section">
      <h3>Draft schedule</h3>
      <div className="sd-method" role="group" aria-label="Draft schedule">
        <button type="button" disabled={busy} aria-pressed={!form.schedule} onClick={() => edit({ schedule: false })}>Schedule later</button>
        <button type="button" disabled={busy} aria-pressed={form.schedule} onClick={() => edit({ schedule: true })}>Set a time</button>
      </div>
      {form.schedule && <>
        <label>Draft date and time (local)
          <input type="datetime-local" required value={form.meeting} disabled={busy} onChange={e => edit({ meeting: e.target.value })} />
        </label>
        {errors.meeting ? <p role="status" className="field-warning">Choose a valid date and time in {zoneLabel(localZone)}.</p>
          : errors.past && <p role="status" className="field-warning">This time has passed. Start now or set a new time to save.</p>}
      </>}
      <p className="small">{form.schedule ? 'Managers see this time in their own zone. You start the draft manually.' : 'Start on demand or set a time later.'}</p>
      {!auto && <>
        <label>Draft deadline (optional)
          <input type="datetime-local" disabled={busy} value={form.end} onChange={e => edit({ end: e.target.value })} />
        </label>
        {errors.end && <p role="alert" className="field-warning">Choose a deadline after the start and current time.</p>}
        {form.end && <label className="sd-check"><input type="checkbox" checked={form.autoFinish} disabled={busy}
          onChange={e => edit({ autoFinish: e.target.checked })} />Finish remaining picks automatically</label>}
      </>}
      {(form.schedule || (!auto && form.end)) && <p className="small">Dates use {zoneLabel(localZone)}.{!auto && form.end &&
        (form.autoFinish ? ' The deadline applies even during a pause.' : ' At the deadline, the draft closes with any empty spots, even during a pause.')}</p>}
      {!errors.invalid && <Projection settings={settings} start={start} picks={picks} />}
    </div>
  </>;
}
