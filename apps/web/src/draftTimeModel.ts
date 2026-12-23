export interface DraftFields { date: string; time: string }

export function draftFields(at?: number | null): DraftFields {
  if (at == null) return { date: '', time: '' };
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

export function localDraftTime(at: number) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(at);
}

// Preserve the original instant when editing other settings, including the
// second occurrence of a local time when daylight saving ends.
export function readDraftTime(fields: DraftFields, saved: number | null | undefined, now: number, cutoff: number | null, liveWeek?: 16) {
  const { date, time } = fields;
  if (!date && !time) return { at: null };
  const previous = draftFields(saved);
  if (date === previous.date && time === previous.time) return { at: saved ?? null };
  if (!date || !time) return { at: null, issue: 'Choose both a date and a time, or clear the draft time.' };
  const at = Date.parse(date + 'T' + time);
  if (!Number.isFinite(at) || date.length !== 10 || at >= Date.UTC(10000, 0, 1)) {
    return { at: null, issue: 'Enter a valid draft date and time.' };
  }
  // A browser silently shifts a missing hour forward at the spring transition.
  const local = draftFields(at);
  if (local.date !== date || local.time !== time) return { at: null, issue: 'That time doesn’t exist in your time zone. Choose another time.' };
  if (at <= now) return { at: null, issue: 'Choose a future date and time.' };
  const round = liveWeek ? 'Week 16' : 'playoff';
  if (cutoff !== null && at >= cutoff) return {
    at: null, issue: cutoff <= now ? 'The first ' + round + ' game has started. Clear the draft time.'
      : 'Choose a time before the first ' + round + ' kickoff on ' + localDraftTime(cutoff) + '.',
  };
  return { at };
}

export function draftCountdown(at: number, now: number) {
  if (at <= now) return 'Waiting for start';
  const minutes = Math.ceil((at - now) / 60_000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return 'In ' + Math.floor(hours / 24) + 'd' + (hours % 24 ? ' ' + hours % 24 + 'h' : '');
  if (hours) return 'In ' + hours + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : '');
  return 'In ' + minutes + ' min';
}

interface DraftEvent { id: string; name: string; revision: number; at: number; origin: string }

// Never copy a join link, the current query, a hash or credentials into a calendar.
function draftRoom({ id, origin }: DraftEvent) {
  const room = new URL('/draft', new URL(origin).origin);
  if (id !== 'demo-league') room.searchParams.set('league', id);
  return room;
}

export function draftMessage(event: DraftEvent) {
  return [event.name + ' · Howieszn draft', localDraftTime(event.at),
    'Open the draft room in your signed-in browser', draftRoom(event).href].join('\n');
}

function stamp(at: number) {
  return new Date(at).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

// RFC 5545 content lines are folded at 75 octets, including continuation spaces.
function foldLine(line: string) {
  const encoder = new TextEncoder();
  let result = '', size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      result += '\r\n ';
      size = 1;
    }
    result += char;
    size += bytes;
  }
  return result;
}

export function draftCalendar(event: DraftEvent, now: number) {
  const room = draftRoom(event);
  const title = event.name.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[\\;,]/g, '\\$&') + ' · Howieszn draft';
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Howieszn//Draft//EN', 'BEGIN:VEVENT',
    'UID:draft-' + encodeURIComponent(event.id) + '@' + room.hostname, 'SEQUENCE:' + event.revision,
    'DTSTAMP:' + stamp(now), 'DTSTART:' + stamp(event.at), 'DURATION:PT1H',
    'CLASS:PRIVATE', 'SUMMARY:' + title, 'URL:' + room.href,
    'DESCRIPTION:The commissioner starts the draft. Allow at least an hour. Open the draft room in your signed-in browser.\\n' + room.href,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:Draft in 15 minutes',
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldLine).join('\r\n');
}
