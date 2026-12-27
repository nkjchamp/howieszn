// Entry for the standalone review file only. No service calls, cookies or saved accounts.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  actSeasonDraft, advanceSeasonDraft, assignBracket, lineupResults, changeArchive, friendHistory, type LeagueArchive, type ArchiveChange, recordSampleResult, seasonDraftView, seasonDraftTurn, startSeasonDraft,
  type SeasonDraftCommand, type SampleResult, type SampleRules,
} from '@howieszn/domain';
import { CalendarDays, GitFork, RotateCcw, Trophy } from 'lucide-react';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './navigation.css';
import './leagues.css';
import './draftPreview.css';
import { Brand } from './Brand';
import { Button } from './controls';
import { SeasonDraftRoom } from './SeasonDraftRoom';
import { SeasonArchive } from './SeasonArchive';
import { PlayoffRun, usePlayoffRun } from './PlayoffRun';
import { LeagueHome } from './LeagueHome';
import { Rejected, type Season } from './leagueDirectory';
import {
  examples, finish, fresh, groupName, opening, pastScores, people, sampleHistory, start, summer,
  type Room, type Scores,
} from './sampleLeagues';

function Preview() {
  const playoffs = usePlayoffRun();
  const [winter, setWinter] = useState(false);
  const [all, setAll] = useState(fresh);
  const [scores, setScores] = useState<Scores>(pastScores);
  const [rooms, setRooms] = useState(examples);
  const [sharing, setSharing] = useState([0, 2, 3, 4, 5, 6]);
  const [role, setRole] = useState('Lee');
  const [room, setRoom] = useState<Room>();
  const [archive, showArchive] = useState<Season>();
  const [saved, save] = useState<Record<string, LeagueArchive>>({});
  const current = archive && saved[archive.leagueId];
  async function editArchive(update: ArchiveChange) {
    if (!archive) return false;
    try {
      const next = changeArchive(current ?? { revision: 0, batches: [] }, update);
      save({ ...saved, [archive.leagueId]: next });
      report('');
      return true;
    } catch (e) {
      report(e instanceof Error ? e.message : 'Check the import.');
      return false;
    }
  }
  const [now, time] = useState(Date.now);
  const [error, report] = useState('');
  const admin = role === 'Commissioner';
  const player = people.indexOf(role);
  const choices = rooms.filter(r => admin || r.members.some(m => m.player === player));
  const member = room?.members.find(m => m.player === player)?.id ?? null;
  const joined = sharing.includes(player);
  const history = useMemo(() => !room && (admin || joined) ? sampleHistory(rooms, all, scores, sharing) : friendHistory([]),
    [room, admin, joined, rooms, all, scores, sharing]);
  const feature = history.all.rivalries[0];
  const available = joined && !rooms.some(r => r.id === opening.id);
  const season = (r: Room): Season => {
    const d = all[r.id];
    return { ...r, count: r.capacity, phase: r.year < 2027 ? 'archived' : d?.status ?? 'setup',
      friendName: role, finals: scores[r.id]?.results.length ?? 0,
      format: d ? d.assignment ?? d.seasonFormat ?? (d.mode === 'bracket' ? 'draft' : 'quick') : undefined,
      picks: d?.picks.length, rounds: d?.rounds,
      yourPick: d?.status === 'running' && r.members.some(m => m.player === player && m.id === seasonDraftTurn(d)) };
  };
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
    setWinter(false);
    setRoom(next);
    window.scrollTo(0, 0);
  }
  function openSeason(id: string) {
    change(choices.find(r => r.id === id));
    if (id === playoffs.season.id && role !== 'Morgan') setWinter(true);
  }
  function newDraft(r: Room) {
    if ((scores[r.id]?.results.length || all[r.id]?.assignment || all[r.id]?.lineupSeason || all[r.id]?.picks.some(p => p.source === 'manual')) &&
      !window.confirm('Reset all picks, assignments, lineups and scores for ' + r.name + '?')) return;
    setAll({ ...all, [r.id]: admin ? null : start(r) });
    setScores({ ...scores, [r.id]: undefined });
    change(r);
  }
  function record(result: SampleResult, rules: SampleRules) {
    if (!room || !draft || draft.seasonFormat === 'lineup' || room.year < 2027) return;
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
      const next = cmd.type === 'start'
        ? cmd.assignment ? assignBracket(room.mode, room.members, cmd, at) : startSeasonDraft(room.mode, room.members, cmd, at)
        : actSeasonDraft(all[room.id]!, cmd, cmd.type === 'simulate' ? null : member, at);
      if (cmd.type === 'simulate') setScores({ ...scores, [room.id]: { rules: 'outright', results: lineupResults(next) } });
      setAll({ ...all, [room.id]: next });
      time(at);
      report('');
    } catch (e) { report(e instanceof Error ? e.message : 'Check the board.'); }
  }
  return <>
    <header className="app-header">
      <div className="header-content ld-head">
        <span className="wordmark on-dark"><Brand /></span>
        <span className="ld-user">{room ? role + ' · ' : ''}Solo rehearsal</span>
      </div>
    </header>
    <main className="ld-main demo-main" style={{ maxWidth: 1100 }}>
      {admin && archive ? <SeasonArchive key={archive.leagueId} leagueName={archive.name} batches={current?.batches ?? []}
        demo busy={false} error={error} onImport={rows => editArchive({rows})} onUndo={batchId => editArchive({batchId})}
        onExit={() => { showArchive(undefined); report(''); window.scrollTo(0,0); }} />
      : winter ? <PlayoffRun run={playoffs} onExit={() => change()} />
      : room ? <>
        <SeasonDraftRoom key={room.id + role} groupName={room.social ? groupName : ''} season={room} memberId={member}
          draft={draft ? seasonDraftView(draft, member) : null} now={now} busy={false} error={error}
          solo results={scores[room.id]?.results} rules={scores[room.id]?.rules} onRecord={room.year < 2027 ? undefined : record}
          onCommand={command} onExit={() => change()} />
        {draft?.status === 'running' && <div className="demo-finish">
          <p>{admin ? 'Use Autopick to advance a turn.' : 'Other managers pick automatically while you’re here.'}</p>
          <Button onClick={() => { setAll({ ...all, [room.id]: finish(draft) }); window.scrollTo(0,0); }}>Finish draft automatically</Button>
        </div>}
        <p className="small demo-note">Sample data · Return to the league to switch views. Reloading restarts the preview.</p>
      </> : <>
        <LeagueHome key={role} directory={{
          role: admin ? 'commissioner' : role === 'Lee' ? 'manager' : 'guest', name: role,
          groups: [
            ...(role !== 'Morgan' ? [playoffs.group] : []),
            { id: 'friends', name: groupName, social: true, joined, friendName: joined ? role : undefined,
              seasons: choices.filter(r => r.social).map(season) },
            ...choices.filter(r => !r.social).map(r => ({ id: r.id, name: r.name, seasons: [season(r)] })),
          ],
          openings: available ? [opening] : [],
        }}
          actions={<div className="demo-games">
            {role !== 'Morgan' && <button onClick={() => openSeason(playoffs.season.id)}><Trophy size={17} />Playoffs</button>}
            <button onClick={() => openSeason('spring-2027')}><GitFork size={17} />Bracket</button>
            {role !== 'Morgan' && <button onClick={() => openSeason('fall-2027')}><CalendarDays size={17} />Season Long</button>}
          </div>}
          toolbar={<select aria-label="View as" value={role} onChange={e => setRole(e.target.value)}>
            <option value="Lee">Lee · Manager</option>
            <option value="Morgan">Morgan · Bracket guest</option>
            <option>Commissioner</option>
          </select>}
          open={openSeason}
          archive={s => { showArchive(s); report(''); window.scrollTo(0,0); }}
          extra={s => s.mode !== 'playoffs' && s.phase !== 'archived' && <Button variant="quiet" onClick={() => newDraft(choices.find(r => r.id === s.id)!)}
            aria-label={'Start new draft for ' + s.name}><RotateCcw size={15} />New draft</Button>}
          spotlight={feature && feature.a.name + ' vs ' + feature.b.name + '  ·  ' + feature.aWins + '–' + feature.bWins
            + (feature.ties ? '–' + feature.ties : '') + ' in ' + feature.meetings.length + ' meetings'}
          history={history}
          follow={async () => setSharing(joined ? sharing.filter(id => id !== player) : [...sharing, player])}
          enroll={async (_, name) => {
            if (!available || !name || people.slice(2,5).some(n => n.toLowerCase() === name.toLowerCase()))
              throw new Rejected('Choose a different display name.', 409);
            const added = summer(player, name);
            setRooms([...rooms, added]);
            setAll({ ...all, [added.id]: finish(start(added)) });
            change(added);
          }} />
        <div className="ld-stack demo-hint">
          <p>{admin ? 'Choose New draft in Spring Invitational to assign teams at random. Open League history in Fall Football to try an import.'
            : role === 'Morgan' && !joined ? 'Morgan joined only the bracket. Try Groups to see what changes when a guest opts in.'
              : 'Play a week of Fall Football or score a bracket game, then open Groups to see how the rivalry changes.'}</p>
          <p className="small">Solo rehearsal with fictional data. Changes stay in this tab until you reload.</p>
        </div>
      </>}
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
