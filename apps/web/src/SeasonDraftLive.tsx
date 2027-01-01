import { useCallback, useEffect, useRef, useState } from 'react';
import type { SampleResult, SampleRules, SeasonDraft, SeasonDraftCommand, SeasonDraftPlan, SeasonDrafter } from '@howieszn/domain';
import { Button } from './controls';
import { message, platform, Rejected, type Season } from './leagueDirectory';
import { SeasonDraftRoom } from './SeasonDraftRoom';

type Room = { plan?: SeasonDraftPlan; draft: SeasonDraft | null; memberId: string | null; now: number; members?: SeasonDrafter[];
  rules?: SampleRules; results?: SampleResult[] };
type Submission = { command: SeasonDraftCommand | (SampleResult & { type: 'result'; rules: SampleRules; revision: number }); commandId: string };

export function SeasonDraftLive({ groupName, season }: { groupName: string; season: Season }) {
  const managing = season.organizer && new URLSearchParams(location.search).has('manage');
  const [room, setRoom] = useState<Room>();
  const [failure, setFailure] = useState('');
  const [disconnected, setDisconnected] = useState(false);
  const [savedRevision, setSavedRevision] = useState<number>();
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState<Submission>();
  const [time, setTime] = useState(Date.now);
  const offset = useRef(0);
  const request = useRef(0);
  const reading = useRef(false);
  const pending = useRef<Submission | undefined>(undefined);
  const denied = useRef(false);

  // Invalidate any older poll before submitting. A late read must never undo
  // a confirmation, and an uncertain write retries with its original ID.
  const sync = useCallback(async (submission?: Submission) => {
    if (denied.current || pending.current && submission !== pending.current) return;
    if (!submission && (reading.current || document.hidden)) return;
    if (submission) {
      pending.current = submission;
      setSaving(true);
      setFailure('');
    }
    const id = ++request.current;
    reading.current = !submission;
    try {
      const view = await platform<Room>({ action: 'draft', seasonId: season.id, ...(managing && { manage: true }), ...submission });
      if (request.current !== id) return;
      pending.current = undefined;
      setUncertain(undefined);
      offset.current = view.now - Date.now();
      setTime(view.now);
      setRoom(view);
      if (submission?.command.type === 'plan') setSavedRevision(view.plan?.revision);
      setDisconnected(false);
    } catch (error) {
      if (request.current !== id) return;
      if (error instanceof Rejected) {
        pending.current = undefined;
        setUncertain(undefined);
        if (!submission || error.status === 401 || error.status === 403 || error.code === 'VIEWER_CHANGED') {
          denied.current = true;
          setRoom(undefined);
        }
        setFailure(message(error, 'Reopen the season to check your access.'));
      } else if (submission) {
        setUncertain(submission);
      } else {
        setDisconnected(true);
      }
    } finally {
      if (request.current === id) {
        reading.current = false;
        setSaving(false);
      }
    }
  }, [season.id, managing]);

  useEffect(() => {
    const read = () => { void sync(); };
    read();
    const poll = window.setInterval(read, 2500);
    const tick = window.setInterval(() => setTime(Date.now() + offset.current), 1000);
    window.addEventListener('online', read);
    document.addEventListener('visibilitychange', read);
    const guard = (e: BeforeUnloadEvent) => {
      if (pending.current) { e.preventDefault(); e.returnValue = true; }
    };
    window.addEventListener('beforeunload', guard);
    return () => {
      request.current++;
      reading.current = false;
      window.clearInterval(tick);
      window.clearInterval(poll);
      window.removeEventListener('online', read);
      document.removeEventListener('visibilitychange', read);
      window.removeEventListener('beforeunload', guard);
    };
  }, [sync]);

  const exit = () => location.assign('/leagues.html');
  if (!room) return <div className="ld-stack">
    <p role="status">{failure || (disconnected ? 'Reconnecting to the draft…' : 'Opening draft…')}</p>
    <Button onClick={exit}>My leagues</Button>
  </div>;
  if (uncertain) return <div className="inline-error ld-stack" role="alert">
      We lost the response. Retry this same action to check the result. It can only count once.
      <Button disabled={saving} onClick={() => void sync(uncertain)}>{saving ? 'Checking…' : 'Retry safely'}</Button>
      <a href="/leagues.html">My leagues</a>
    </div>;
  return <>
    {disconnected && <p className="inline-error" role="alert">Reconnecting… Showing the last saved board. <a href="/leagues.html">My leagues</a></p>}
    {season.organizer && <div className="ld-switch-view">
      <span>{managing ? 'Commissioner view' : 'Manager view'}</span>
      <Button disabled={saving || disconnected} onClick={() => location.assign('/leagues.html?draft=' + encodeURIComponent(season.id)
        + (managing ? '' : '&manage=1'))}>{managing ? 'Play as manager' : 'Commissioner tools'}</Button>
    </div>}
    <SeasonDraftRoom key={room.memberId ?? 'commissioner'} groupName={groupName}
      season={{ ...season, members: room.members ?? season.members }} draft={room.draft} memberId={room.memberId}
      plan={room.plan} savedRevision={savedRevision}
      rules={room.rules} results={room.results}
      onRecord={room.memberId === null && room.draft?.status === 'complete' ? (result, rules) => {
        void sync({ command: { ...result, rules, type: 'result', revision: room.draft!.revision }, commandId: crypto.randomUUID() });
      } : undefined}
      now={time} error={failure} busy={saving || disconnected}
      onCommand={command => void sync({ command, commandId: crypto.randomUUID() })} onExit={exit} />
  </>;
}
