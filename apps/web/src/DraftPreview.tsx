// Entry for the standalone review file only. No service calls, cookies or saved accounts.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  actSeasonDraft, advanceSeasonDraft, seasonDraftView, seasonDraftTurn, startSeasonDraft,
  type SeasonDraft, type SeasonDraftCommand, type SeasonDraftMode,
} from '@howieszn/domain';
import { CalendarDays, ChevronRight, GitFork, RotateCcw } from 'lucide-react';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './navigation.css';
import './leagues.css';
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
function fresh(): Drafts {
  return Object.fromEntries(rooms.map(r => [r.id, startSeasonDraft(r.mode, r.members,
    { type: 'start', style: 'snake', seconds: 0, deadline: null, autoFinish: true }, Date.now())]));
}

function Preview() {
  const [all, setAll] = useState(fresh);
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
    const timer = window.setInterval(() => {
      const now = Date.now();
      time(now);
      setAll(previous => Object.fromEntries(Object.entries(previous)
        .map(([id, d]) => [id, d && advanceSeasonDraft(d, now)])));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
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
        <span className="ld-user">{room ? role : 'Offline preview'}</span>
      </div>
    </header>
    <main className="ld-main" style={{ maxWidth: 1100 }}>
      {room ? <>
        <SeasonDraftRoom key={room.id + role} groupName={groupName} season={room} memberId={member}
          draft={draft ? seasonDraftView(draft, member) : null} now={now} busy={false} error={error}
          onCommand={command} onExit={() => change()} />
        <p className="small" style={{ marginTop: 20 }}>Offline preview · {admin ? 'Use Autopick to advance a turn.' :
          'Other managers pick automatically while you’re here.'} Return to the league to switch views.</p>
      </> : <>
        <section className="ld-banner">
          <div>
            <h1>My leagues</h1>
            <p>1 league · {choices.length} {choices.length === 1 ? 'season' : 'seasons'}</p>
            <div className="ld-links">
              <Button variant="accent" onClick={() => change(choices[0])}>Open bracket draft <ChevronRight size={16} /></Button>
            </div>
          </div>
          <svg viewBox="0 0 420 184" aria-hidden><Trophy /></svg>
        </section>
        <div className="ld-controls">
          <h2>View as</h2>
          <select aria-label="View as" value={role} onChange={e => setRole(e.target.value)}>
            <option value="Lee">Lee · Manager</option>
            <option value="Morgan">Morgan · Guest</option>
            <option>Commissioner</option>
          </select>
        </div>
        <Panel title={groupName} className="ld-group">
          {choices.map(r => {
            const d = all[r.id];
            const yours = d?.status === 'running' && seasonDraftTurn(d) === r.id + '-' + role;
            const Icon = r.mode === 'bracket' ? GitFork : CalendarDays;
            return <button key={r.id} className="ld-season" onClick={() => change(r)}>
              <span className="ld-icon"><Icon size={21} /></span>
              <span className="ld-season-name"><strong>{r.name}</strong><small>{r.year} · {games[r.mode]}</small></span>
              <span className="ld-count">{r.capacity} managers</span>
              <span className={yours ? 'tag ld-turn' : 'tag'}>{!d ? 'Setup' : d.status === 'running'
                ? yours ? 'Your pick' : 'Drafting'
                : d.status === 'paused' ? 'Paused' : 'View rosters'}</span><ChevronRight size={18} />
            </button>;
          })}
        </Panel>
        <div className="ld-stack" style={{ margin: '20px 0', maxWidth: 570 }}>
          <p>{admin ? 'Use Autopick to advance turns, or reset a draft to try the clock and deadline settings.'
            : role === 'Morgan' ? 'Morgan joined just the bracket. The other managers will pick automatically.'
              : 'Choose a tournament team or draft a football player. Other managers pick automatically. Switch views here to try the guest and commissioner roles.'}</p>
          {admin && rooms.map(r => <Button key={r.id} onClick={() => {
            if (confirm('Clear the sample picks in ' + r.name + ' and return to setup?')) {
              setAll({ ...all, [r.id]: null });
              change(r);
            }
          }}><RotateCcw size={16} />Reset {r.name}</Button>)}
          <p className="small">This file runs entirely in your browser. It uses fictional data. Reload to restart both drafts.</p>
        </div>
      </>}
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
