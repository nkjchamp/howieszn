import { useContext, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Check, ChevronLeft, ChevronRight, Undo2 } from 'lucide-react';
import {
  canArrangePool, draftRounds, poolAssignmentDeadline, type Command, type LeagueState, type Player, type Team,
} from '@howieszn/domain';
import { Button, Modal, PositionBadge, RecoveryContext } from './controls';
import { openingAbsence, openingSummary, sameRoster, splitRows, swapInPool, type Rosters, type Transfer } from './poolSplitModel';
import './pool-split.css';

interface PoolSplitProps {
  state: LeagueState;
  viewerId: string;
  serverOffsetMs: number;
  writable: boolean;
  pending: boolean;
  send: (command: Command, expectedRevision?: number) => Promise<void>;
  selectedTeamId?: string;
  dirtyLineup?: boolean;
  practice?: boolean;
  dialog?: { open: boolean; setOpen: (open: boolean) => void };
}

const date = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

export function PoolSplit(props: PoolSplitProps) {
  const { state, viewerId } = props;
  if (state.rules.draftDestination !== 'pool' || state.phase !== 'active' || state.round !== 1) return null;
  const teams = state.teams.filter(t => t.managerId === viewerId);
  if (teams.length < 2) return null;
  return <PoolControl key={viewerId} {...props} teams={teams} />;
}

function PoolControl(props: PoolSplitProps & { teams: Team[] }) {
  const { state, viewerId, teams, practice, serverOffsetMs, dirtyLineup } = props;
  const [localOpen, setLocalOpen] = useState(false);
  const { open, setOpen } = props.dialog ?? { open: localOpen, setOpen: setLocalOpen };
  const [, tick] = useReducer(n => n + 1, 0);
  const deadline = practice ? null : poolAssignmentDeadline(state);
  const now = Date.now() + serverOffsetMs;
  const remaining = deadline === null ? 0 : deadline - now;
  useEffect(() => {
    if (remaining <= 0) return;
    // Long before the playoff schedule starts, a single timeout can overflow.
    const timer = window.setTimeout(tick, Math.min(86_400_000, Math.ceil(remaining)));
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [remaining]);
  const locked = !canArrangePool(state, viewerId, practice ? state.revision : now);
  if (locked && !open) return null;
  const saved = state.draft.arrangedBy?.includes(viewerId);
  const timing = practice ? 'Changes stay in this tab.' :
    state.rehearsal ? 'Teams lock when the commissioner starts Wild Card games.' :
    deadline === null ? 'Teams lock at the first ' + (state.liveWeek ? 'Week 16' : 'Wild Card') + ' kickoff.' : 'Teams lock ' + date.format(deadline) + '.';
  return <>
    <section className="pool-banner">
      <div role="status">
        <h2>{saved ? 'Saved split' : 'Suggested split'} · {teams.length} teams of {draftRounds(state.rules)}</h2>
        <p>{dirtyLineup ? 'Save or discard your lineup edits before moving players.' : timing}</p>
      </div>
      <Button disabled={dirtyLineup || locked} variant={saved ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>
        <ArrowLeftRight size={16} aria-hidden="true" /> Arrange teams
      </Button>
    </section>
    {open && <Arrange {...props} timing={timing} locked={locked} close={() => setOpen(false)} />}
  </>;
}

type Impact = { team: string; before: number; after: number };

function PlayerName({ player, state, impact }: { player: Player; state: LeagueState; impact: Impact[] }) {
  const absence = openingAbsence(state, player);
  return <span className="pool-name">
    <strong>{player.name}</strong>
    <span><PositionBadge position={player.position} /> {player.nflTeam}
      {absence && <em>{absence}</em>}
      {player.inactive && !absence && <em>Inactive last game</em>}
    </span>
    {!!impact.length && <span className="pool-impact">
      {impact.map(({ team, before, after }) => <small key={team} data-gain={after > before}>
        {team} {after > before ? '+' : ''}{after - before}
      </small>)}
    </span>}
  </span>;
}

function Arrange({ state, teams, viewerId, selectedTeamId, writable, send, pending, locked, timing, close }: PoolSplitProps & {
  teams: Team[]; locked: boolean; timing: string; close: () => void;
}) {
  const recovery = useContext(RecoveryContext);
  const owner = state.managers.find(m => m.id === viewerId)!;
  const label = (t: Team) => t.name.replace(owner.name + ' · ', '').replace(/^Your team /, 'Team ');
  const players = new Map(state.players.map(p => [p.id, p]));
  const saved = state.draft.arrangedBy?.includes(viewerId);
  const current: Rosters = Object.fromEntries(teams.map(t => [t.id, state.draft.assignments?.[t.id] ?? t.playerIds]));
  // Ignore unrelated feed updates and other managers' changes. Never overwrite
  // an assignment or bench edit from another device without a fresh review.
  const fingerprint = JSON.stringify([saved, current, teams.map(t => t.lineup)]);
  const [baseline, setBaseline] = useState({ fingerprint, teams });
  const [history, setHistory] = useState([current]);
  const original = history[0], plan = history[history.length - 1];
  const changed = teams.filter(t => !sameRoster(original[t.id], plan[t.id]));
  const dirty = changed.length > 0;
  const [selected, setSelected] = useState<Transfer | null>(null);
  const [activeId, setActiveId] = useState(selectedTeamId ?? '');
  const active = Math.max(0, teams.findIndex(t => t.id === activeId));
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const stale = baseline.fingerprint !== fingerprint && !saving;
  const blocked = locked || stale || pending || saving || recovery.uncertain;
  const scroll = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef('');
  const back = useRef<HTMLButtonElement>(null);
  const from = teams.find(t => t.id === selected?.teamId);
  const outgoing = selected && players.get(selected.playerId);
  const preview = baseline.teams.map(team => {
    const rows = splitRows(team, plan[team.id], players);
    return { rows, ...openingSummary(state, rows) };
  });

  function swapImpact(option: Rosters, team: Team) {
    if (!from) return [];
    return [from, team].flatMap(t => {
      const index = teams.indexOf(t);
      const before = preview[index];
      const after = openingSummary(state, splitRows(baseline.teams[index], option[t.id], players));
      if (before.inPlay === after.inPlay) return [];
      return [{ team: label(t), before: before.inPlay, after: after.inPlay }];
    });
  }

  useLayoutEffect(() => {
    if (selected) {
      back.current?.focus();
      if (scroll.current) scroll.current.scrollTop = 0;
    } else if (restoreFocus.current) {
      const target = Array.from(scroll.current?.querySelectorAll<HTMLButtonElement>('[data-player]') ?? [])
        .find(node => node.dataset.player === restoreFocus.current);
      target?.focus();
      restoreFocus.current = '';
    }
  }, [selected]);

  function exit() {
    if (saving || pending) return;
    if (selected) {
      restoreFocus.current = selected.playerId;
      setSelected(null);
    } else if (dirty && !locked) setDiscard(!discard);
    else close();
  }

  function reload() {
    setHistory([current]);
    setBaseline({ fingerprint, teams });
    setSelected(null);
    setError('');
    setNotice('Latest rosters loaded.');
  }

  function swap(team: Team, player: Player, next: Rosters) {
    if (!selected || !outgoing || !from || blocked) return;
    setHistory([...history, next]);
    setActiveId(selected.teamId);
    restoreFocus.current = player.id;
    setSelected(null);
    setNotice(player.name + ' to ' + label(from) + ' · ' + outgoing.name + ' to ' + label(team));
    setError('');
  }

  async function save() {
    if (blocked || !writable) return;
    setSaving(true);
    setError('');
    try {
      await send({ type: 'draft.assign', rosters: plan }, state.revision);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save your teams. Try again.');
      setSaving(false);
    }
  }

  return <Modal title="Arrange teams" onClose={exit} className={'pool-editor' + (teams.length === 2 ? ' pool-two' : '')}>
    {discard ? <div className="pool-discard">
      <h3>Discard unsaved swaps?</h3>
      <div className="modal-actions">
        <Button autoFocus onClick={() => setDiscard(false)}>Keep editing</Button>
        <Button variant="danger" onClick={close}>Discard swaps</Button>
      </div>
    </div> : <>
      {selected && outgoing && from ? <div className="pool-picking">
        <Button ref={back} onClick={exit} variant="quiet"><ArrowLeft size={16} aria-hidden="true" /> Back</Button>
        <div><b>Swap {outgoing.name} from {label(from)}</b><p>+1 means one more starter in play.</p></div>
      </div> : <div className="pool-intro">
        <p>Choose a player to swap. {timing}</p>
        <div className="pool-switch">
          <Button aria-label="Previous team" disabled={!active} onClick={() => setActiveId(teams[active - 1].id)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </Button>
          <select className="hz-select" aria-label="Team to arrange" value={teams[active].id} onChange={e => setActiveId(e.target.value)}>
            {teams.map((t, i) => <option key={t.id} value={t.id}>{label(t)} · {preview[i].inPlay}/6 in play</option>)}
          </select>
          <Button aria-label="Next team" disabled={active === teams.length - 1} onClick={() => setActiveId(teams[active + 1].id)}>
            <ChevronRight size={18} aria-hidden="true" />
          </Button>
        </div>
      </div>}
      <div ref={scroll} className="pool-scroll">
        <div className="pool-grid" data-picking={!!selected}>
          {teams.map((team, index) => {
            if (team.id === selected?.teamId) return null;
            const { rows: roster, inPlay, inactive } = preview[index];
            const rows = roster.map(({ player, slot }) => {
              const transfer = { teamId: team.id, playerId: player.id };
              const option = selected && swapInPool(plan, players, selected, transfer);
              if (selected && !option) return null;
              const impact = option ? swapImpact(option, team) : [];
              const moved = !original[team.id].includes(player.id);
              return <button key={player.id} type="button" className="pool-player" disabled={blocked}
                data-player={player.id} data-moved={moved} data-bench={slot === 'Bench'}
                aria-label={['Swap ' + (selected ? 'with ' : '') + player.name, label(team), slot, player.position, player.nflTeam,
                  openingAbsence(state, player) ?? (player.inactive && 'Inactive last game'),
                  ...impact.map(d => d.team + ' from ' + d.before + ' to ' + d.after + ' in play')].filter(Boolean).join(' · ')}
                onClick={() => {
                  if (option) swap(team, player, option);
                  else { setSelected(transfer); setActiveId(team.id); }
                }}>
                <span className="pool-slot">{slot}</span>
                <PlayerName state={state} player={player} impact={impact} />
                {selected ? <b>Swap</b> : <ArrowLeftRight size={15} aria-hidden="true" />}
              </button>;
            });
            return <section key={team.id} className="pool-team" data-current={index === active}>
              <h3>{label(team)}{!selected &&
                <span><Check size={14} aria-hidden="true" /> {plan[team.id].length} players</span>}</h3>
              <p className="pool-opening" data-risk={inPlay < 6 || inactive > 0} data-inactive={inactive}>
                {state.liveWeek ? 'Week 16' : 'Wild Card'} · {inPlay}/6 starters in play{inactive > 0 && <span>{inactive} inactive last game</span>}
              </p>
              {rows.some(Boolean) ? rows : <p className="pool-none">No eligible swaps</p>}
            </section>;
          })}
        </div>
      </div>
      {locked ? <p className="pool-warning" role="alert">{state.liveWeek ? 'Week 16' : 'Wild Card play'} has started. Your saved teams are locked.</p>
        : stale ? <div className="pool-warning" role="alert">
          Your teams changed on another device. Reload to replace unsaved edits with the latest lineups.
          <Button variant="quiet" onClick={reload}>Reload teams</Button>
        </div> : !recovery.uncertain && (error || (!writable && !pending && !saving)) ?
          <p className="pool-warning" role="alert">{error || 'Reconnect before saving your teams.'}</p> : null}
      {!selected && <div className="pool-actions">
        <div role="status">
          <b>{notice || (saved ? 'Saved teams' : 'Suggested teams')}</b>
          <p>{dirty ? 'Saving fills all six starting slots on changed teams.' : 'Each team keeps its own bench. Only starters score.'}</p>
        </div>
        <Button variant="quiet" disabled={history.length === 1 || blocked} onClick={() => {
          setHistory(history.slice(0, -1));
          setError('');
          setNotice(history.length === 2 ? '' : 'Last swap undone.');
        }}><Undo2 size={16} aria-hidden="true" /> Undo</Button>
        {locked || (saved && !dirty) ? <Button onClick={close}>Done</Button> :
          <Button variant="primary" disabled={blocked || !writable} onClick={save}>{saving ? 'Saving…' : 'Save teams'}</Button>}
      </div>}
    </>}
  </Modal>;
}
