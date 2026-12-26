// Entry for the standalone review file only. No service calls, cookies or saved accounts.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  actSeasonDraft, advanceSeasonDraft, recordSampleResult, seasonDraftView, seasonDraftTurn, startSeasonDraft,
  type SeasonDraft, type SeasonDraftCommand, type SeasonDraftMode, type SampleResult, type SampleRules,
} from '@howieszn/domain';
import { CalendarDays, GitFork, RotateCcw } from 'lucide-react';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './navigation.css';
import './leagues.css';
import './draftPreview.css';
import { Brand } from './Brand';
import { Trophy } from './TrophyArt';
import { Button, Panel } from './controls';
import { SeasonDraftRoom } from './SeasonDraftRoom';
import { games } from './leagueDirectory';

const groupName = 'Fourth & Friends';
const people = ['Lee', 'Morgan', 'Jordan', 'Casey', 'Alex', 'Drew', 'Robin', 'Avery', 'Riley', 'Taylor', 'Jamie', 'Sky', 'Chris'];
function sample(mode: SeasonDraftMode, name: string) {
  const names = mode === 'bracket' ? people.slice(0, 4) : people.filter(n => n !== 'Morgan');
  const members = names.map(name => ({ name, id: mode + '-' + name }));
  return { id: mode, mode, year: 2027, name, members, capacity: members.length };
}
const rooms = [sample('bracket', 'Spring Invitational'), sample('season-long', 'Fall football')];
type Room = typeof rooms[number];
type Drafts = Record<string, SeasonDraft | null>;
type Scores = Partial<Record<SeasonDraftMode, { results: SampleResult[]; rules: SampleRules }>>;
function start(r: Room) {
  return startSeasonDraft(r.mode, r.members,
    { type: 'start', style: 'snake', seconds: 0, deadline: null, autoFinish: true }, Date.now());
}
function finish(draft: SeasonDraft) {
  let next = advanceSeasonDraft(draft, Date.now());
  while (next.status === 'running') {
    next = actSeasonDraft(next, { type: 'auto', revision: next.revision }, null, Date.now());
  }
  return next;
}
function fresh(): Drafts {
  return Object.fromEntries(rooms.map(r => [r.id, finish(start(r))]));
}

function Preview() {
  const [all, setAll] = useState(fresh);
  const [scores, setScores] = useState<Scores>({});
  const [role, setRole] = useState('Lee');
  const [room, setRoom] = useState<Room>();
  const [now, time] = useState(Date.now);
  const [error, report] = useState('');
  const admin = role === 'Commissioner';
  const choices = rooms.filter(r => admin || r.members.some(m => m.name === role));
  const member = room?.members.find(m => m.name === role)?.id ?? null;
  const draft = room && all[room.id];
  const key = room?.id;
  useEffect(() => {
    if (!Object.values(all).some(d => d && ['running','paused'].includes(d.status))) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      time(now);
      setAll(previous => Object.fromEntries(Object.entries(previous)
        .map(([id, d]) => [id, d && advanceSeasonDraft(d, now)])));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [all]);
  // Simulate the other managers while a player is in the room. Leave the
  // commissioner free to inspect or step through individual turns.
  const revision = draft?.revision;
  const play = draft?.status === 'running' && member && seasonDraftTurn(draft) !== member;
  useEffect(() => {
    if (!play || !key || !revision) return;
    const timer = window.setTimeout(() => setAll(previous => {
      const d = previous[key], now = Date.now();
      if (!d || advanceSeasonDraft(d, now).revision !== revision) return previous;
      return { ...previous, [key]: actSeasonDraft(d, { type: 'auto', revision }, null, now) };
    }), 700);
    return () => window.clearTimeout(timer);
  }, [play, key, revision]);
  function change(next?: Room) {
    report('');
    setRoom(next);
    window.scrollTo(0, 0);
  }
  function newDraft(r: Room) {
    if ((scores[r.id]?.results.length || all[r.id]?.picks.some(p => p.source === 'manual')) &&
      !window.confirm('Clear the sample picks and results for ' + r.name + '?')) return;
    setAll({ ...all, [r.id]: admin ? null : start(r) });
    setScores({ ...scores, [r.id]: undefined });
    change(r);
  }
  function record(result: SampleResult, rules: SampleRules) {
    if (!room || !draft) return;
    try {
      const previous = scores[room.id];
      if (previous && previous.rules !== rules) throw new Error('Scoring is locked after the first final.');
      const results = recordSampleResult(draft, previous?.results ?? [], rules, result);
      setScores({ ...scores, [room.id]: { rules, results } });
      report('');
    } catch (e) { report(e instanceof Error ? e.message : 'Check the final score.'); }
  }
  function command(cmd: SeasonDraftCommand) {
    if (!room) return;
    try {
      const at = Date.now();
      const next = cmd.type === 'start' ? startSeasonDraft(room.mode, room.members, cmd, at)
        : actSeasonDraft(all[room.id]!, cmd, member, at);
      setAll({ ...all, [room.id]: next });
      time(at);
      report('');
    } catch (e) { report(e instanceof Error ? e.message : 'Check the board.'); }
  }
  return <>
    <header className="app-header">
      <div className="header-content ld-head">
        <span className="wordmark on-dark"><Brand /></span>
        <span className="ld-user">{room ? role + ' · ' : ''}Private preview</span>
      </div>
    </header>
    <main className="ld-main demo-main" style={{ maxWidth: 1100 }}>
      {room ? <>
        <SeasonDraftRoom key={room.id + role} groupName={groupName} season={room} memberId={member}
          draft={draft ? seasonDraftView(draft, member) : null} now={now} busy={false} error={error}
          solo results={scores[room.id]?.results} rules={scores[room.id]?.rules} onRecord={record}
          onCommand={command} onExit={() => change()} />
        {draft?.status === 'running' && <div className="demo-finish">
          <p>{admin ? 'Use Autopick to advance a turn.' : 'Other managers pick automatically while you’re here.'}</p>
          <Button onClick={() => { setAll({ ...all, [room.id]: finish(draft) }); window.scrollTo(0,0); }}>Finish draft automatically</Button>
        </div>}
        <p className="small demo-note">Sample data · Return to the league to switch views. Reloading restarts the preview.</p>
      </> : <>
        <section className="ld-banner">
          <div>
            <h1>My leagues</h1>
            <p>{groupName} · {choices.length} {choices.length === 1 ? 'season' : 'seasons'}</p>
            <div className="ld-links">
              <Button variant="accent" onClick={() => change(choices[0])}>{all.bracket?.status === 'complete' ? 'Play a bracket game' : 'Open bracket draft'}</Button>
            </div>
          </div>
          <svg viewBox="0 0 420 184" aria-hidden><Trophy /></svg>
        </section>
        <div className="ld-controls">
          <h2>View as</h2>
          <select aria-label="View as" value={role} onChange={e => setRole(e.target.value)}>
            <option value="Lee">Lee · Manager</option>
            <option value="Morgan">Morgan · Bracket guest</option>
            <option>Commissioner</option>
          </select>
        </div>
        <Panel title="Seasons" className="ld-group">
          {choices.map(r => {
            const d = all[r.id];
            const yours = d?.status === 'running' && seasonDraftTurn(d) === r.id + '-' + role;
            const Icon = r.mode === 'bracket' ? GitFork : CalendarDays;
            const finals = scores[r.id]?.results.length ?? 0;
            return <div key={r.id} className="demo-season"><button className="ld-season" onClick={() => change(r)}>
              <span className="ld-icon"><Icon size={21} /></span>
              <span className="ld-season-name"><strong>{r.name}</strong><small>{r.year} · {games[r.mode]}</small></span>
              <span className="ld-count">{r.capacity} managers{finals > 0 && ' · ' + finals + (finals === 1 ? ' final' : ' finals')}</span>
              <span className={yours ? 'tag ld-turn' : 'tag'}>{!d ? 'Setup' : d.status === 'running'
                ? yours ? 'Your pick' : 'Drafting'
                : d.status === 'paused' ? 'Paused' : d.status === 'complete' ? 'Matchups' : 'Closed'}</span>
            </button>
            <Button variant="quiet" onClick={() => newDraft(r)} aria-label={'Start new draft for ' + r.name}>
              <RotateCcw size={15} />New draft
            </Button></div>;
          })}
        </Panel>
        <div className="ld-stack" style={{ margin: '20px 0', maxWidth: 570 }}>
          <p>{admin ? 'Use New draft to try the clock and deadline settings.'
            : role === 'Morgan' ? 'Morgan joined only the bracket. Try a score to see who takes control of the winning team.'
              : 'The sample teams are already drafted. Try a final score to see who advances, or start a new draft to make your own picks.'}</p>
          <p className="small">Solo rehearsal with fictional data. Changes stay in this tab until you reload.</p>
        </div>
      </>}
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
