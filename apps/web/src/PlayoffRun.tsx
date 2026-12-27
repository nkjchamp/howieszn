import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Play, RotateCcw, Trophy } from 'lucide-react';
import {
  computeMatchup, eligibleSlots, nflAlive, roundLineup, scorePlayer, SLOTS,
  type LeagueState, type Matchup, type Team,
} from '@howieszn/domain';
import { Button, Modal, Panel, PositionBadge } from './controls';
import { ChampionshipRun, InheritedStarters } from './PlayoffImpact';
import { inheritedStarters } from './playoffImpactModel';
import type { Group, Season } from './leagueDirectory';
import { slotAbsence } from './lineupPlan';
import {
  changeLineup, finishRound, nextRound, openPlayoffs, playHalf, reviewLineups, rounds, transfers, winter,
  type LineupSuggestion,
} from './playoffRunModel';
import './playoffRun.css';

// Held by DraftPreview across navigation. Defer the draft until this league is opened.
export function usePlayoffRun(initial?: LeagueState, matchup?: string) {
  const [state, save] = useState(initial);
  const [selected, select] = useState(matchup);
  const season: Season = {
    id: winter.id + '-' + winter.year, leagueId: winter.id, mode: 'playoffs', year: winter.year,
    name: 'Fantasy Playoff Absorption', playoffRound: state?.round ?? 1, count: 4, capacity: 4, phase: state?.phase ?? 'active',
  };
  const group: Group = { id: winter.id, name: winter.name, seasons: [season] };
  return { state, save, selected, select, season, group };
}

const teamById = (state: LeagueState, id: string) => state.teams.find(t => t.id === id)!;
const mine = (state: LeagueState, id: string) => teamById(state, id).managerId === state.managers[0].id;
const points = (value: number) => value.toFixed(2);

function matchups(state: LeagueState, round: number) {
  const featured = (match: Matchup) => match.teamIds.some(id => mine(state, id));
  return state.matchups.filter(m => m.round === round).sort((a, b) => Number(featured(b)) - Number(featured(a)));
}

function firstMatch(state: LeagueState, round: number) {
  const all = matchups(state, round);
  return all.find(m => m.winnerTeamId && mine(state, m.winnerTeamId)) ?? all[0];
}

function Absorption({ state, match }: { state: LeagueState; match: Matchup }) {
  const winner = teamById(state, match.winnerTeamId!);
  const lost = match.teamIds.findIndex(id => id !== winner.id);
  const loser = teamById(state, match.teamIds[lost]);
  const starting = Object.values(match.lineupsAtSettlement![lost]);
  const captured = transfers(state, match);
  const available = captured.filter(t => t.available).length;
  const tied = match.scoreAtSettlement![0] === match.scoreAtSettlement![1];
  const last = match.round === 4;
  const reason = match.manualResolution ? match.settlementReason : tied ? 'More surviving starters broke the tie.' : '';
  return <div className="pr-transfer">
    <h3>{winner.name} absorbed {captured.length} players</h3>
    <p>{reason} The winner takes {loser.name}’s entire roster, including the bench.
      {!last && <> {available} can play next round.</>}</p>
    {!last && <InheritedStarters impact={inheritedStarters(state, match, winner)} />}
    <details open={!last}>
      <summary>Transferred players</summary>
      <div className="pr-players">
        {captured.map(({ player, available }) => <div key={player.id}>
          <PositionBadge position={player.position} />
          <span><b>{player.name}</b><small>{player.nflTeam} · {starting.includes(player.id) ? 'Starter' : 'Bench'}</small></span>
          {!last && <span className={available ? 'tag' : 'small'}>{available ? 'Available' : 'Eliminated'}</span>}
        </div>)}
      </div>
    </details>
  </div>;
}

function SwapReview({ suggestions, kickoff, round, close, apply, skip }: {
  suggestions: LineupSuggestion[]; kickoff: boolean; round: number;
  close: () => void; apply: () => void; skip: () => void;
}) {
  const added = suggestions.reduce((n, s) => n + s.added, 0);
  return <Modal title={kickoff ? 'Before kickoff' : 'Review swaps'} className="pr-review" onClose={close}>
    <div className="modal-body" role="region" aria-label="Proposed lineup changes" tabIndex={0}>
      <div className="eyebrow">{winter.name} · {rounds[round - 1]}</div>
      <p>Start {added} more {added === 1 ? 'player' : 'players'} from your bench.
        {kickoff && ' Playing the first half locks every lineup for this round.'}</p>
      {suggestions.map(({ team, changes, added, unfilled }) => <section key={team.id}>
        <div className="pr-row">
          <h3>{team.name}</h3><b>+{added} {added === 1 ? 'starter' : 'starters'}</b>
        </div>
        {changes.map(({ slot, before, after, reason, source, fromSlot }) =>
          <div key={slot} className="pr-swap">
            <b>{slot}</b>
            <span>{before?.name ?? 'Empty slot'}{before && <small>{reason ?? 'Moves to another slot'}</small>}</span>
            <ArrowRight size={15} role="img" aria-label="changes to" />
            <strong>{after?.name}<small>{fromSlot ? 'From ' + fromSlot : source ? 'Inherited from ' + source.name : 'From bench'}</small></strong>
          </div>)}
        {unfilled.length > 0 && <p className="small">No available replacement for {unfilled.join(', ')}.</p>}
      </section>)}
    </div>
    <div className="modal-actions">
      <Button onClick={kickoff ? skip : close}>{kickoff ? 'Play as set' : 'Cancel'}</Button>
      <Button variant="primary" onClick={apply}>{kickoff ? 'Apply & play' : 'Apply swaps'}</Button>
    </div>
  </Modal>;
}

type LineupProps = {
  review?: () => void;
  state: LeagueState;
  match: Matchup;
  team: Team;
  started: boolean;
  save: (lineup: Team['lineup']) => void;
};

function Lineup({ state, match, team, started, save, review }: LineupProps) {
  const index = match.teamIds.indexOf(team.id);
  // Never read today's roster to reconstruct a prior round.
  const lineup = match.lineupsAtSettlement?.[index] ?? roundLineup(team, match.round);
  const ids = match.rostersAtSettlement?.[index] ?? team.playerIds;
  const roster = state.players.filter(p => ids.includes(p.id));
  const bench = roster.filter(p => !Object.values(lineup).includes(p.id));
  const acquired = state.matchups.find(m => m.round === match.round - 1 && m.winnerTeamId === team.id)?.capturedPlayerIds;
  const alive = nflAlive(state, match.round - 1);
  const bye = new Set(state.byeTeams?.[match.round]);
  const editable = !started && mine(state, team.id);
  const player = (id?: string) => roster.find(p => p.id === id);
  const reason = (id?: string) => slotAbsence(player(id), alive, bye, true);
  const ready = SLOTS.filter(slot => !reason(lineup[slot])).length;
  return <section className="pr-lineup">
    <div className="pr-row">
      <div><h3>{team.name}</h3>
        {!started && <small>{ready} of {SLOTS.length} playing{editable ? ' · You' : ' · Auto'}</small>}</div>
      {editable && review && <Button onClick={review} aria-label={'Review swaps for ' + team.name}>Review swaps</Button>}
    </div>
    {SLOTS.map(slot => {
      const id = lineup[slot];
      const current = player(id);
      const status = reason(id);
      const options = bench.filter(p => !reason(p.id) && eligibleSlots(p).includes(slot));
      return <div key={slot} className="pr-slot">
        <b>{slot}</b>
        {editable ? <select aria-label={team.name + ' ' + slot} value={id ?? ''} onChange={event => {
          const update = { ...lineup };
          if (event.target.value) update[slot] = event.target.value;
          else delete update[slot];
          save(update);
        }}>
          <option value="">Empty slot</option>
          {current && <option value={id}>{current.name} · {current.nflTeam} {current.position}</option>}
          {options.map(p => <option key={p.id} value={p.id}>
            {acquired?.includes(p.id) ? 'New · ' : ''}{p.name} · {p.nflTeam} {p.position}
          </option>)}
        </select> : <span>{current?.name ?? '—'}<small>{current && current.nflTeam + ' · ' + current.position}</small></span>}
        {status ? <span className="status-pill warn">{status}</span>
          : started ? <b>{points(scorePlayer(state, id!, match.round).total)}</b>
          : acquired?.includes(id!) && <span className="tag">New</span>}
      </div>;
    })}
    {bench.length > 0 && <details>
      <summary>Bench · {bench.length}</summary>
      <div className="pr-players">{bench.map(p => <div key={p.id}>
        <PositionBadge position={p.position} /><span>{p.name}<small>{p.nflTeam}{acquired?.includes(p.id) && ' · New'}</small></span>
        <span className="small">{reason(p.id) ?? (started ? points(scorePlayer(state, p.id, match.round).total) : 'Available')}</span>
      </div>)}</div>
    </details>}
  </section>;
}

export function PlayoffRun({ run, onExit }: { run: ReturnType<typeof usePlayoffRun>; onExit: () => void }) {
  const state = useMemo(() => run.state ?? openPlayoffs(), [run.state]);
  const [restart, confirm] = useState(false);
  const [preview, previewSwaps] = useState<{ teamId?: string; kickoff?: boolean }>();
  const [updated, markUpdated] = useState<number>();
  const review = useMemo(() => reviewLineups(state), [state]);
  const plans = review?.suggestions ?? [];
  const suggestions = preview?.teamId ? plans.filter(s => s.team.id === preview.teamId) : plans;
  const match = state.matchups.find(m => m.id === run.selected) ?? firstMatch(state, state.round);
  const matches = matchups(state, match.round);
  const games = state.games.filter(g => g.round === match.round);
  const started = games.length > 0;
  const finished = !!match.winnerTeamId;
  const past = match.round < state.round;
  const champion = match.round === 4 && match.winnerTeamId;
  const remaining = state.teams.filter(t => mine(state, t.id) && !t.eliminatedRound).length;
  const teams = match.teamIds.map(id => teamById(state, id));
  const gapsFor = (m: Matchup) => started ? 0 :
    plans.reduce((count, p) => count + (m.teamIds.includes(p.team.id) ? p.added : 0), 0);
  const matchupRows = matches.map(m => {
    const gaps = gapsFor(m);
    const totals = started ? m.scoreAtSettlement ?? computeMatchup(state, m.id).scores : null;
    const names = m.teamIds.map((id, i) => teamById(state, id).name + (totals ? ' ' + points(totals[i]) : ''));
    const label = (gaps ? 'Fill ' + gaps + (gaps === 1 ? ' gap' : ' gaps') + ' · ' : '') + names.join(' vs ');
    return { m, gaps, totals, label };
  });
  const show = (round: number) => run.select(firstMatch(state, round).id);
  const stage = finished ? 'Final' : started ? 'Halftime' : 'Set lineups';
  const scores = match.scoreAtSettlement ?? computeMatchup(state, match.id).scores;
  function update(next: LeagueState) {
    markUpdated(next.revision);
    run.save(next);
  }
  function applySwaps() {
    const next = suggestions.reduce((s, plan) => changeLineup(s, plan.team.id, plan.lineup), state);
    previewSwaps(undefined);
    update(preview?.kickoff ? playHalf(next) : next);
  }
  function advance() {
    if (past) return show(state.round);
    if (!started) {
      if (plans.length) return previewSwaps({ kickoff: true });
      return run.save(playHalf(state));
    }
    const next = finished ? nextRound(state) : finishRound(state);
    run.save(next);
    const follow = finished && mine(state, match.winnerTeamId!)
      ? next.matchups.find(m => m.round === next.round && m.teamIds.includes(match.winnerTeamId!))
      : !finished ? match : undefined;
    run.select((follow ?? firstMatch(next, next.round)).id);
  }
  function reset() {
    run.save(openPlayoffs());
    run.select(undefined);
    markUpdated(undefined);
    confirm(false);
  }

  return <div className="pr">
    <div className="pr-row">
      <Button variant="quiet" onClick={onExit}><ArrowLeft size={16}/> My leagues</Button>
      {!champion && <Button variant="quiet" onClick={() => confirm(true)}><RotateCcw size={15}/> Restart playoffs</Button>}
    </div>
    <header className="pr-hero">
      <div>
        <div className="eyebrow">Fantasy Playoff Absorption · {winter.year}</div>
        <h1>{winter.name}</h1>
        <p>Manage Lee’s four teams in a 16-team bracket. Win to absorb your opponent’s entire roster.</p>
        <small>Fictional rehearsal · Simulated NFL games</small>
      </div>
      <div className="pr-turn" aria-live="polite">
        {champion ? <><Trophy size={24}/><strong>{teamById(state, champion).name} wins!</strong></>
          : <><strong>{rounds[match.round - 1]} · {stage}</strong>
            <span>{past ? 'Viewing a past round' : remaining ? remaining + ' of your 4 teams remain' : 'Your teams are out. Follow the finish.'}</span></>}
        <Button variant="accent" onClick={champion ? () => confirm(true) : advance}>
          {champion ? 'Restart playoffs' : past ? 'Back to ' + rounds[state.round - 1] : finished ? 'Next round' : started ? 'Finish round' : 'Simulate first half'}
          {!champion && (!started ? <Play size={15}/> : <ArrowRight size={16}/>)}
        </Button>
      </div>
    </header>
    <nav className="pr-rounds" aria-label="Playoff rounds">
      {rounds.map((round, i) => <button key={round} disabled={i >= state.round}
        aria-pressed={i + 1 === match.round} onClick={() => show(i + 1)}>
        <span>{state.matchups.some(m => m.round === i + 1 && m.winnerTeamId) ? <Check size={15}/> : i + 1}</span>{round}
      </button>)}
    </nav>
    {!started && <div className="pr-note">
      {review ? <>
        <div role="status">
          <strong>{updated === state.revision && 'Changes applied. '}{review.ready} of {review.slots} starters can play.</strong>
          {review.added > 0 && <> Fill {review.added} {review.added === 1 ? 'gap' : 'gaps'} from the bench.</>}
          <p>Lineups lock when you simulate the first half.{review.ready < review.slots && ' Byes, eliminated players and empty slots score zero.'}</p>
        </div>
        {plans.length > 0 && <Button onClick={() => previewSwaps({})}>Review all lineups</Button>}
      </> : <p>The remaining managers have set their lineups. Simulate both halves to see who wins.</p>}
    </div>}
    {started && !finished && <p className="pr-note">Lineups are locked. Scores are provisional until you finish the round.</p>}
    <div className="pr-content">
      <Panel title="Matchups" accessory={<span className="small">{matches.length} {matches.length === 1 ? 'game' : 'games'}</span>} className="pr-list">
        {matchupRows.map(({ m, totals, gaps }) =>
          <button key={m.id} aria-pressed={m.id === match.id} onClick={() => run.select(m.id)}>
            {m.teamIds.map((id, i) => <span key={id} className={m.winnerTeamId === id ? 'pr-won' : ''}>
              {teamById(state, id).name}{m.winnerTeamId === id && <Check size={15} aria-label="Winner"/>}
              {totals && <b>{points(totals[i])}</b>}
            </span>)}
            {gaps > 0 && <small>{gaps} {gaps === 1 ? 'gap' : 'gaps'} to fill</small>}
          </button>)}
      </Panel>
      <select className="pr-picker" aria-label="Choose matchup" value={match.id} onChange={e => run.select(e.target.value)}>
        {matchupRows.map(({ m, label }) => <option key={m.id} value={m.id}>{label}</option>)}
      </select>
      <Panel className="pr-match">
        {started && <div className="pr-score" aria-live="polite">
          {teams.map((team, i) => <div key={team.id}>
            {team.name}
            <strong>{points(scores[i])}</strong>
          </div>)}
          <span>{stage}</span>
        </div>}
        {champion && <ChampionshipRun state={state} />}
        {finished && <Absorption key={match.id} state={state} match={match}/>}
        <div className="pr-sides">
          {teams.map(team => <Lineup key={match.id + team.id} {...{ state, match, team, started }}
            review={plans.some(s => s.team.id === team.id) ? () => previewSwaps({ teamId: team.id }) : undefined}
            save={lineup => update(changeLineup(state, team.id, lineup))}/>)}
        </div>
        {started && <details className="pr-games">
          <summary>Simulated football scores</summary>
          {games.map(g => <div key={g.id}>{g.nflTeams.map((c, i) =>
            <span key={c}>{c} <b>{g.scores?.[i]}</b></span>)}</div>)}
        </details>}
      </Panel>
    </div>
    {preview && suggestions.length > 0 && <SwapReview suggestions={suggestions} round={state.round} kickoff={!!preview.kickoff}
      close={() => previewSwaps(undefined)} apply={applySwaps}
      skip={() => { previewSwaps(undefined); run.save(playHalf(state)); }} />}
    {restart && <Modal title="Restart playoffs?" onClose={() => confirm(false)}>
      <p className="modal-body">Clear this rehearsal and replay the same draft and games with fresh lineups. Your other leagues stay as they are.</p>
      <div className="modal-actions">
        <Button onClick={() => confirm(false)}>Cancel</Button>
        <Button variant="danger" onClick={reset}>Restart</Button>
      </div>
    </Modal>}
  </div>;
}
