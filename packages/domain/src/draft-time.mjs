// All dates are absolute milliseconds. Quiet hours follow the league's local
// clock, even when the commissioner's device is in a different time zone.
export const slowSeconds = Object.freeze([1, 2, 4, 8, 12, 24].map(h => h * 3600));
const minute = 60_000, day = 1440 * minute;
const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
const timeOfDay = s => (Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))) * minute;
const zones = new Map();

function formatter(timeZone) {
  let fmt = zones.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
    if (zones.size >= 64) zones.delete(zones.keys().next().value);
    zones.set(timeZone, fmt);
  }
  return fmt;
}

export function validQuietHours(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== 3 || !['start','end','timeZone'].every(k => Object.hasOwn(value,k)) ||
      typeof value.start !== 'string' || typeof value.end !== 'string' ||
      !hhmm.test(value.start) || !hhmm.test(value.end) || value.start === value.end ||
      typeof value.timeZone !== 'string' || value.timeZone.length > 80 || !/^[A-Za-z][A-Za-z0-9_+./-]*$/.test(value.timeZone)) return false;
  try { formatter(value.timeZone); return true; } catch { return false; }
}

function localMs(at, q) {
  return timeOfDay(formatter(q.timeZone).format(at)) + ((at % minute) + minute) % minute;
}
function sleeping(t, q) {
  const from = timeOfDay(q.start), to = timeOfDay(q.end);
  return from < to ? t >= from && t < to : t >= from || t < to;
}
export function isQuiet(now, q) {
  return !!q && sleeping(localMs(now, q), q);
}

// Split a period at the next start, end or UTC offset change, whichever
// comes first. The latter can skip a local time or repeat an hour. Search
// only on transition days. Each span is shorter than a day.
function span(at, q, limit = Infinity) {
  const local = localMs(at, q), quiet = sleeping(local, q);
  const until = (timeOfDay(quiet ? q.end : q.start) - local + day) % day;
  if (!until) throw new RangeError('Pause and resume times must differ');
  let end = Math.min(at + until, limit);
  const shifted = t => localMs(t, q) !== (local + (t - at)) % day;
  if (shifted(end)) {
    let low = Math.floor(at / minute), high = Math.floor(end / minute);
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (shifted(mid * minute)) high = mid;
      else low = mid;
    }
    end = high * minute;
  }
  return { quiet, end };
}

export function quietEnd(now, q) {
  if (!isQuiet(now, q)) return null;
  do { now = span(now, q).end; } while (isQuiet(now, q));
  return now;
}

export function activeMs(start, end, q) {
  if (!q) return Math.max(0, end - start);
  let active = 0;
  while (start < end) {
    const part = span(start, q, end);
    if (!part.quiet) active += part.end - start;
    start = part.end;
  }
  return active;
}

// A turn expiring exactly at the quiet boundary waits until the clock
// reopens. Explicit league deadlines are applied separately by each game.
export function clockEnd(start, duration, q) {
  if (!Number.isFinite(duration)) throw new RangeError('Expected a finite duration');
  if (!q) return start + Math.max(0, duration);
  if (duration <= 0) return quietEnd(start, q) ?? start;
  while (duration > 0) {
    const part = span(start, q);
    if (!part.quiet) {
      const available = part.end - start;
      if (duration < available) return start + duration;
      duration -= available;
    }
    start = part.end;
  }
  return quietEnd(start, q) ?? start;
}
