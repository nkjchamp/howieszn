import { useEffect, useReducer } from 'react';
import { DRAFT_CLOCK_SECONDS, draftClockCountdown, draftClockLabel, type DraftClockSeconds } from '@howieszn/domain';

interface SettingsProps {
  seconds: DraftClockSeconds;
  paused: boolean;
  writable: boolean;
  pooled?: boolean;
  onChange?: (seconds: DraftClockSeconds) => void;
}

export function PickClockSettings({ seconds, paused, writable, pooled, onChange }: SettingsProps) {
  return <div className="dr-clock-settings">
    <div className="dr-clock-choice">
      {onChange ? <>
        <label htmlFor="pick-clock">Pick clock</label>
        <select id="pick-clock" value={seconds} disabled={!writable} aria-describedby="pick-clock-help"
          onChange={event => {
            const next = DRAFT_CLOCK_SECONDS.find(option => String(option) === event.target.value);
            if (next !== undefined && next !== seconds) onChange(next);
          }}>
          {DRAFT_CLOCK_SECONDS.map(value =>
            <option key={value} value={value}>{draftClockLabel(value)}{value === 3600 && ' (slow draft)'}</option>)}
        </select>
      </> : <><span>Pick clock</span><strong>{draftClockLabel(seconds)}</strong></>}
    </div>
    <div id="pick-clock-help">
      {paused && onChange && <p><strong>Changing the limit resets this pick.</strong> Resume without changes to keep the remaining time.</p>}
      {Boolean(seconds) && <p>At zero, autopick uses the first eligible player in the {pooled ? 'manager’s' : 'team’s'} queue, then draft rank. The clock keeps running when you leave.</p>}
    </div>
  </div>;
}

// Derive the display from an absolute deadline. Only the small timer needs
// second-by-second updates. The rest of the room only wakes at expiration.
function useRemainingMs(deadline: number | null, tick: boolean) {
  const [, refresh] = useReducer(value => value + 1, 0);
  const left = deadline === null ? null : Math.max(0, deadline - Date.now());
  useEffect(() => {
    if (deadline === null || !left) return;
    const nextBoundary = tick ? (Math.ceil(left / 1000) - 1) * 1000 : 0;
    const delay = deadline - Date.now() - nextBoundary;
    const timer = window.setTimeout(refresh, Math.max(0, Math.ceil(delay)));
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [deadline, left, tick]);
  return left;
}

export function usePickExpired(deadline: number | null) {
  return useRemainingMs(deadline, false) === 0;
}

export function PickClock({ deadline, remainingMs }: { deadline: number | null; remainingMs: number | null }) {
  const live = useRemainingMs(deadline, true);
  const paused = deadline === null;
  const seconds = Math.ceil((live ?? remainingMs ?? 0) / 1000);
  const label = paused ? 'Paused' : seconds === 0 ? 'Resolving' : 'Time left';
  return <div className="dr-clock" data-tone={paused ? 'paused' : seconds <= 10 ? 'urgent' : 'normal'}>
    <span>{label}</span>
    <strong role="timer" aria-label={`${seconds} seconds remaining${paused ? ', paused' : ''}`}>
      {draftClockCountdown(seconds)}
    </strong>
  </div>;
}
