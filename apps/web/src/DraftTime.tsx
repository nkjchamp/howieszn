import { useEffect, useReducer, useState } from 'react';
import { CalendarClock, CalendarPlus, Check, ChevronRight, Copy, PencilLine } from 'lucide-react';
import { draftScheduleCutoff, type LeagueState } from '@howieszn/domain';
import { Button } from './controls';
import { draftCalendar, draftCountdown, draftFields, draftMessage, localDraftTime, type DraftFields } from './draftTimeModel';
import './draft-time.css';

// Refresh at the next countdown boundary, including when a background tab wakes.
export function useDraftNow(at: number | null, serverOffsetMs: number, cutoff?: number | null) {
  const [, tick] = useReducer(n => n + 1, 0);
  const now = Date.now() + serverOffsetMs;
  useEffect(() => {
    const counting = at !== null && at > now && (cutoff == null || at < cutoff);
    const deadline = counting ? at : cutoff;
    if (deadline == null || deadline <= now) return;
    const delay = deadline - now;
    const timer = window.setTimeout(tick, counting ? delay % 60_000 || 60_000 : Math.min(delay, 86_400_000));
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [at, now, cutoff]);
  return now;
}

export function ScheduleEditor({ fields, at, cutoff, now, issue, liveWeek, onChange }: {
  liveWeek?: 16;
  fields: DraftFields; at: number | null; cutoff: number | null; now: number; issue?: string;
  onChange: (fields: DraftFields) => void;
}) {
  const started = at !== null && at <= now;
  const closed = cutoff !== null && cutoff <= now;
  const zone = new Intl.DateTimeFormat(undefined, { timeZoneName: 'long' }).formatToParts(now)
    .find(part => part.type === 'timeZoneName')?.value;
  return <div className="schedule-editor">
    <div>
      <h2><CalendarClock aria-hidden="true" size={17} />Draft time <span>Optional</span></h2>
      {(fields.date || fields.time) && <Button variant="quiet" aria-label="Clear draft time" onClick={() => onChange(draftFields())}>Clear</Button>}
    </div>
    <div className="schedule-fields">
      <label>Date
        <input type="date" disabled={closed} aria-label="Draft date" aria-describedby="draft-time-note" aria-invalid={!!issue}
          min={started ? undefined : draftFields(now).date}
          max={cutoff && cutoff > now ? draftFields(cutoff - 1).date : '9999-12-31'}
          value={fields.date} onChange={e => onChange({ ...fields, date: e.target.value })} />
      </label>
      <label>Time
        <input type="time" disabled={closed} aria-label="Draft time" aria-describedby="draft-time-note" aria-invalid={!!issue}
          value={fields.time} onChange={e => onChange({ ...fields, time: e.target.value })} />
      </label>
    </div>
    <p id="draft-time-note" role="status" className={issue ? 'schedule-warning' : undefined}>{issue ||
      (at ? localDraftTime(at) + (started ? ' · Time passed' : '') : zone && 'Your time zone · ' + zone)}</p>
    {closed ? <p className="schedule-warning">The first {liveWeek ? 'Week 16' : 'playoff'} game has started. The draft is closed.</p>
      : <>
        <p>Managers see their local time. You start the draft manually.</p>
        {cutoff && !issue && <p>First {liveWeek ? 'Week 16' : 'playoff'} kickoff · {localDraftTime(cutoff)}</p>}
      </>}
  </div>;
}

type Props = { state: LeagueState; serverOffsetMs: number; commissioner: boolean; onEdit: () => void };

export function DraftTime({ state, serverOffsetMs, commissioner, onEdit }: Props) {
  const at = state.phase === 'setup' ? state.rules.draftAt ?? null : null;
  const cutoff = state.phase === 'setup' ? draftScheduleCutoff(state) : null;
  const now = useDraftNow(at, serverOffsetMs, cutoff);
  if (state.phase !== 'setup') return null;
  if (cutoff !== null && cutoff <= now) return <section className="draft-time panel" aria-label="Draft schedule">
    <div className="draft-when"><CalendarClock aria-hidden="true" size={19} /><h2>Draft closed</h2></div>
    <p className="schedule-warning">The first {state.liveWeek ? 'Week 16' : 'playoff'} game has started.</p>
  </section>;
  if (!at) return commissioner ? <button type="button" className="draft-time panel draft-time-empty" onClick={onEdit}>
    <CalendarClock aria-hidden="true" size={19} />Set draft time<ChevronRight aria-hidden="true" size={17} />
  </button> : null;
  return <section className="draft-time panel" aria-label="Draft schedule">
    <ScheduledTime key={at} at={at} state={state} commissioner={commissioner} now={now}
      onEdit={onEdit} cutoff={cutoff} />
  </section>;
}

function ScheduledTime({ state, at, now, commissioner, onEdit, cutoff }: Omit<Props, 'serverOffsetMs'> & { at: number; cutoff: number | null; now: number }) {
  const [notice, setNotice] = useState<'copied' | 'manual' | 'calendar'>();
  const invalid = cutoff !== null && at >= cutoff;
  const upcoming = at > now && !invalid;
  const event = { id: state.id, name: state.liveWeek ? state.name + ' · Week 16' : state.name, revision: state.revision, at, origin: window.location.origin };
  const text = draftMessage(event);

  useEffect(() => {
    if (notice !== 'copied') return;
    const timer = window.setTimeout(() => setNotice(undefined), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('copied');
    } catch {
      setNotice('manual');
    }
  }

  function download() {
    const file = URL.createObjectURL(new Blob([draftCalendar(event, now)], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = file;
    link.download = 'Howieszn-draft.ics';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(file), 60_000);
    setNotice('calendar');
  }

  return <>
    <div className="draft-when">
      <CalendarClock aria-hidden="true" size={22} />
      <div>
        <h2>Draft time <span className={invalid ? 'status-pill warn' : 'status-pill'}>{invalid ? 'Check kickoff' : draftCountdown(at, now)}</span></h2>
        <time dateTime={new Date(at).toISOString()}>{localDraftTime(at)}</time>
      </div>
    </div>
    {(commissioner || upcoming) && <div className="draft-time-actions">
      {upcoming && <>
        <Button onClick={download}><CalendarPlus aria-hidden="true" size={16} />Add to calendar</Button>
        <Button onClick={copy}>{notice === 'copied' ? <Check aria-hidden="true" size={16} /> : <Copy aria-hidden="true" size={16} />}
          {notice === 'copied' ? 'Copied' : 'Copy details'}</Button>
      </>}
      {commissioner && <Button variant="quiet" aria-label="Edit draft time" onClick={onEdit}>
        <PencilLine aria-hidden="true" size={15} />Edit</Button>}
    </div>}
    <div className="draft-time-note" role="status">
      {invalid ? <p className="schedule-warning">{commissioner ? 'Reschedule' : 'The commissioner needs to reschedule'} before {state.liveWeek ? 'Week 16' : 'playoff'} kickoff on {localDraftTime(cutoff)}.</p>
        : !upcoming ? <p>{commissioner ? 'Start the draft in the lobby when everyone is ready.' : 'The commissioner will start the draft in the lobby.'}</p>
        : notice === 'copied' ? <p>Copied the time and room link. New managers still need an invitation.</p>
        : notice === 'calendar' ? <p>The calendar file reserves one hour. If the time changes, update your calendar.</p>
        : notice === 'manual' && <label>Copy these details for managers who have joined.
          <textarea readOnly autoFocus onFocus={e => e.target.select()} value={text} /></label>}
    </div>
  </>;
}
