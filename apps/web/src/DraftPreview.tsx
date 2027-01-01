// Entry for the standalone review file only. No service calls, cookies or saved accounts.
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  actSeasonDraft, advanceSeasonDraft, sampleFinalCount, assignBracket, lineupResults, changeArchive, friendHistory, type LeagueArchive, type ArchiveChange, recordSampleResult, seasonDraftView, seasonDraftTurn, startSeasonDraft,
  validateSeasonDraftSetup, type SeasonDraftCommand, type SampleResult, type SampleRules,
} from '@howieszn/domain';
import { RotateCcw } from 'lucide-react';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './navigation.css';
import './leagues.css';
import './draftPreview.css';
import { Brand } from './Brand';
import { Button, Modal } from './controls';
import { SeasonDraftRoom } from './SeasonDraftRoom';
import { SeasonArchive } from './SeasonArchive';
import { PlayoffRun, usePlayoffRun } from './PlayoffRun';
import { LeagueHome } from './LeagueHome';
import { initialLeagueView } from './leagueList';
import { Rejected, type Season } from './leagueDirectory';
import {
  finish, groupName, opening, people, sampleHistory, start, summer,
  type Room,
} from './sampleLeagues';

import { advanceClocks, loadProgress, progressKey, saveProgress, winterId } from './rehearsalSession';

function Preview({ reset }: { reset: () => void }) {
  const [initial] = useState(() => loadProgress());
  const playoffs = usePlayoffRun(initial.playoffs, initial.matchup);
  const [winter, setWinter] = useState(initial.season === winterId);
  const [all, setAll] = useState(initial.all);
  const [plans, setPlans] = useState(initial.plans);
  const [scores, setScores] = useState(initial.scores);
  const [rooms, setRooms] = useState(initial.rooms);
  const [sharing, setSharing] = useState(initial.sharing);
  const [role, setRole] = useState(initial.role);
  const directoryView = useState(initialLeagueView);
  const [room, setRoom] = useState(() => initial.rooms.find(r => r.id === initial.season));
  const [confirmReset, confirm] = useState(false);
  const [stored, setStored] = useState(true);
  useLayoutEffect(() => {
    setStored(saveProgress({ role, sharing, all, plans, scores, rooms, season: winter ? winterId : room?.id,
      playoffs: playoffs.state, matchup: playoffs.selected }));
  }, [role, sharing, all, plans, scores, rooms, winter, room, playoffs.state, playoffs.selected]);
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
      friendName: role, finals: sampleFinalCount(scores[r.id]?.results),
      format: d ? d.assignment ?? d.seasonFormat ?? (d.mode === 'bracket' ? 'draft' : 'quick') : undefined,
      picks: d?.picks.length, rounds: d?.rounds,
      yourPick: d?.status === 'running' && r.members.some(m => m.player === player && m.id === seasonDraftTurn(d)) };
  };
  const draft = room && all[room.id];
  const key = room?.id;
  useEffect(() => {
    if (!(room && !draft) && !Object.values(all).some(d => d && ['running','paused'].includes(d.status))) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      time(now);
      setAll(previous => advanceClocks(previous, now));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [all, room, draft]);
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
    setPlans({ ...plans, [r.id]: undefined });
    setAll({ ...all, [r.id]: admin ? null : start(r) });
    setScores({ ...scores, [r.id]: undefined });
    change(r);
  }
  function record(result: SampleResult, rules: SampleRules) {
    if (!room || !draft || draft.seasonFormat === 'lineup' || room.year < 2027) return;
    try {
      const previous = scores[room.id];
      if (previous && sampleFinalCount(previous.results) && previous.rules !== rules) throw new Error('Scoring is locked after the first final.');
      const results = recordSampleResult(draft, previous?.results ?? [], rules, result);
      setScores({ ...scores, [room.id]: { rules, results } });
      report('');
    } catch (e) { report(e instanceof Error ? e.message : 'Check the final score.'); }
  }
  function command(cmd: SeasonDraftCommand) {
    if (!room) return;
    try {
      const at = Date.now();
      if (cmd.type === 'plan') {
        const plan = validateSeasonDraftSetup(room.mode, cmd, at, true);
        setPlans({ ...plans, [room.id]: { ...plan, revision: cmd.revision + 1 } });
        report('');
        return;
      }
      const next = cmd.type === 'start'
        ? cmd.assignment ? assignBracket(room.mode, room.members, cmd, at) : startSeasonDraft(room.mode, room.members, cmd, at)
        : actSeasonDraft(all[room.id]!, cmd, cmd.type === 'simulate' ? null : member, at);
      if (cmd.type === 'start') setPlans({ ...plans, [room.id]: undefined });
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
      {!stored && <p className="inline-error" role="status">Tab storage is unavailable. Reloading will reset these games.</p>}
      {admin && archive ? <SeasonArchive key={archive.leagueId} leagueName={archive.name} batches={current?.batches ?? []}
        demo busy={false} error={error} onImport={rows => editArchive({rows})} onUndo={batchId => editArchive({batchId})}
        onExit={() => { showArchive(undefined); report(''); window.scrollTo(0,0); }} />
      : winter ? <PlayoffRun run={playoffs} onExit={() => change()} />
      : room ? <>
        <SeasonDraftRoom key={room.id + role} groupName={room.social ? groupName : ''} season={room} memberId={member}
          plan={plans[room.id]} savedRevision={plans[room.id]?.revision}
          draft={draft ? seasonDraftView(draft, member) : null} now={now} busy={false} error={error}
          solo results={scores[room.id]?.results} rules={scores[room.id]?.rules} onRecord={room.year < 2027 ? undefined : record}
          onCommand={command} onExit={() => change()} />
        {draft?.status === 'running' && <div className="demo-finish">
          <p>{admin ? 'Use Autopick to advance a turn.' : 'Other managers pick automatically while you’re here.'}</p>
          <Button onClick={() => { setAll({ ...all, [room.id]: finish(draft) }); window.scrollTo(0,0); }}>Finish draft automatically</Button>
        </div>}
        <p className="small demo-note">Fictional season · Return to My leagues to switch games.</p>
      </> : <>
        <LeagueHome key={role} viewState={directoryView} directory={{
          role: admin ? 'commissioner' : role === 'Lee' ? 'manager' : 'guest', name: role,
          groups: [
            ...(role !== 'Morgan' ? [playoffs.group] : []),
            { id: 'friends', name: groupName, social: true, joined, friendName: joined ? role : undefined,
              seasons: choices.filter(r => r.social).map(season) },
            ...choices.filter(r => !r.social).map(r => ({ id: r.id, name: r.name, seasons: [season(r)] })),
          ],
          openings: available ? [opening] : [],
        }}
          toolbar={<select aria-label="View as" value={role} onChange={e => { directoryView[1](initialLeagueView()); setRole(e.target.value); }}>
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
          <p className="small">Fictional games only. {stored && 'Game progress survives a refresh in this tab. '}Archive imports clear on refresh.</p>
          <div><Button variant="quiet" onClick={() => confirm(true)}><RotateCcw size={16} />Reset rehearsal</Button></div>
          {confirmReset && <Modal title="Reset all three games?" onClose={() => confirm(false)}>
            <p className="modal-body">Clear this tab’s sample drafts, scores, lineups, group changes and history imports. Live leagues stay untouched.</p>
            <div className="modal-actions">
              <Button onClick={() => confirm(false)}>Cancel</Button>
              <Button variant="danger" onClick={reset}>Reset all games</Button>
            </div>
          </Modal>}
        </div>
      </>}
    </main>
  </>;
}
function Solo() {
  const [run, restart] = useState(0);
  return <Preview key={run} reset={() => {
    try { sessionStorage.removeItem(progressKey); } catch { /* storage disabled */ }
    restart(run + 1);
    window.scrollTo(0, 0);
  }} />;
}
createRoot(document.getElementById('root')!).render(<Solo />);
