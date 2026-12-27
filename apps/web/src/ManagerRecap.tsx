import { useState } from 'react';
import { ArrowLeftRight, ArrowRight, ChevronDown, ChevronRight, ListOrdered, Trophy } from 'lucide-react';
import { canArrangePool, matchLabel, SLOTS, type LeagueState, type Player } from '@howieszn/domain';
import { Button, Modal, PositionBadge } from './controls';
import { ChampionshipRun, InheritedStarters } from './PlayoffImpact';
import { inheritedStarters } from './playoffImpactModel';
import type { LineupPlan } from './lineupPlan';
import { draftReport, managerResults, roundReport, savedLineups, teamLabel, type Results } from './managerRecapModel';
import './manager-recap.css';

interface Props {
  state: LeagueState;
  viewerId: string;
  now: number;
  onTeam: (teamId: string) => void;
  onSwaps?: (teamId: string, plan: LineupPlan) => void;
  onArrange?: () => void;
  dirty?: boolean;
}

function PlayerRow({ player, note, warning }: { player: Player; note: string; warning?: boolean }) {
  return <li>
    <PositionBadge position={player.position} />
    <div>{player.name} <small>{player.nflTeam}</small></div>
    <span data-warning={warning}>{note}</span>
  </li>;
}

function DraftSummary({ state, viewerId, results, now }: Props & { results: Results }) {
  const { teams } = results;
  const { picks, first, leader, manual, players, auto, passes, nflTeams } = draftReport(state, viewerId, teams);
  const firstLeads = leader && first?.player.id === leader.player.id;
  const groups = teams.map(team => ({ label: teamLabel(team), rows: picks.filter(pick => pick.teamId === team.id) }));
  const unassigned = picks.filter(pick => !pick.teamId);
  if (unassigned.length) groups.push({
    label: state.rules.benchAllocation === 'manager' ? 'Shared bench' : 'Draft pool', rows: unassigned,
  });
  return <>
    <header className="mr-lead">
      <h3>{players} picks · {nflTeams} NFL {nflTeams === 1 ? 'team' : 'teams'}</h3>
      <p>{!manual ? 'All picks were automatic' : !auto ? 'You made every pick' : manual + ' by you · ' + auto + ' automatic'}
        {passes > 0 && ' · ' + passes + ' passed'}</p>
    </header>
    {first && <div className="mr-highlights">
      <div><small>First pick · {first.label}</small><strong>{first.player.name}</strong>
        <span>{first.player.position} · {first.player.nflTeam}
          {firstLeads && ' · Top average · ' + leader.rate.toFixed(1) + ' FPPG'}</span></div>
      {leader && !firstLeads && <div><small>Highest FPPG · {leader.label}</small><strong>{leader.player.name}</strong>
        <span>{leader.rate.toFixed(1)} FPPG</span></div>}
    </div>}
    {leader && <p className="small">FPPG uses available regular-season stats and league scoring.</p>}
    <h3 className="mr-section">{state.rules.draftDestination === 'pool'
      ? state.draft.arrangedBy?.includes(viewerId) || !canArrangePool(state, viewerId, now) ? 'Draft pool split' : 'Suggested split'
      : 'Your picks'}</h3>
    {groups.map(({ label, rows }) => <details className="mr-group" key={label}>
      <summary><strong>{label}</strong><span>{rows.length} drafted</span><ChevronDown size={16} aria-hidden /></summary>
      <ul>{rows.map(({ player, label, source }) => <PlayerRow key={player.id} player={player}
        note={(source === 'Manager' ? 'Pick ' : 'Auto ') + label} />)}</ul>
    </details>)}
  </>;
}

function RoundSummary({ state, results, round }: { state: LeagueState; results: Results; round: number }) {
  const games = roundReport(state, results, round);
  const wins = games.filter(game => game.won);
  const inherited = wins.reduce((sum, game) => sum + game.inherited.length, 0);
  const pending = games.some(game => game.match.status === 'review');
  const final = round === 4;
  const next = round === 3 ? 'the Super Bowl' : 'the ' + matchLabel(round + 1) + ' round';
  const shared = state.rules.benchAllocation === 'manager';
  return <>
    <header className="mr-lead">
      <h3>{!wins.length ? matchLabel(round) + ' results' : final ? 'You won the league!'
        : wins.length + (wins.length === 1 ? ' team advanced' : ' teams advanced')}</h3>
      {inherited > 0 && !final && <p>{inherited} {inherited === 1 ? 'player' : 'players'} joined {shared
        ? 'your shared bench.' : wins.length === 1 ? 'your winning team.' : 'your winning teams.'}</p>}
      {pending && <p>Published results shown. A correction is under review.</p>}
    </header>
    {games.map(({ mine, opponent, match, scores, won, inherited, inPlay, nextRound }) =>
      <section className="mr-result" key={match.id}>
        <div className="mr-score"><h3>{teamLabel(mine)}</h3>
          <strong data-win={won}>{won ? 'Won' : 'Lost'} {scores}</strong>
        </div>
        <p className="small">vs {opponent.name}{match.status === 'review' ? ' · Under review' : ''}</p>
        {!(won && final && state.phase === 'archived') && <InheritedStarters impact={inheritedStarters(state, match, mine)} />}
        {!!inherited.length && nextRound && <details className="mr-group" open={wins.length === 1 && inherited.length <= 8}>
          <summary>
            <strong>{inherited.length} inherited</strong><span>{inPlay} in play</span>
            <ChevronDown size={16} aria-hidden />
          </summary>
          <ul>{inherited.map(({ player, reason }) => <PlayerRow key={player.id} player={player}
            note={reason ?? (player.inactive ? 'Inactive last game' : 'In play')}
            warning={!!reason || !!player.inactive} />)}</ul>
        </details>}
      </section>)}
    {!final && !!wins.length && round === state.round &&
      <p className="mr-note">Set your starters when the commissioner opens {next}.</p>}
  </>;
}

function NextLineups({ state, viewerId, results, now, onSwaps, onArrange, onTeam, dirty }: Props & { results: Results }) {
  const lineups = savedLineups(state, results.teams, now);
  if (!lineups.length) return null;
  const pool = results.teams.length > 1 && canArrangePool(state, viewerId, now);
  return <>
    <div className="mr-heading">
      <h3>{state.liveWeek ? 'Week 16' : matchLabel(state.round)} lineups</h3>
      {pool && onArrange && !dirty && <Button variant="quiet" onClick={onArrange}>
        <ArrowLeftRight size={15} aria-hidden />Arrange teams
      </Button>}
    </div>
    <p className="small">{dirty ? 'Showing saved lineups. Save or discard your edits before reviewing swaps.'
      : pool && !state.draft.arrangedBy?.includes(viewerId) ? 'You can adjust the suggested split in Teams before the first game.'
      : 'Only saved starters score.'}</p>
    {lineups.map(({ team, gaps, plan }) => {
      const review = plan && !dirty && onSwaps;
      return <button type="button" className="mr-lineup" key={team.id}
        onClick={() => review ? review(team.id, plan) : onTeam(team.id)}>
        <span><strong>{teamLabel(team)}</strong>
          {gaps.length ? <small>{gaps.map(({ player, reason, slot }) => (player?.name ?? slot) + ' · ' + reason).join(' / ')}</small>
            : <small>{SLOTS.length} starters in play</small>}
        </span>
        <b>{review ? 'Review swaps' : 'View lineup'} <ChevronRight size={15} aria-hidden /></b>
      </button>;
    })}
  </>;
}

export function ManagerRecap(props: Props) {
  const { state, viewerId, onArrange, onSwaps } = props;
  const [selected, setSelected] = useState<number | null>(null);
  const results = managerResults(state, viewerId);
  const { latest, rounds, summary } = results;
  if (!results.teams.length || state.draft.status !== 'complete') return null;
  const complete = !state.liveWeek && state.phase === 'archived';
  const label = (round: number) => (round ? matchLabel(round) : 'Your draft') + ' recap';
  const current = selected !== null && rounds.includes(selected) ? selected : latest;
  const Icon = latest ? Trophy : ListOrdered;
  const close = () => setSelected(null);
  return <>
    <button type="button" className="mr-open" onClick={() => setSelected(latest)} aria-haspopup="dialog">
      <Icon size={18} aria-hidden />
      <span><strong>{complete ? 'Playoff recap' : label(latest)}</strong>
        <small>{summary}{complete && ' · Road to the title'}</small></span>
      <ArrowRight size={18} aria-hidden />
    </button>
    {selected !== null && <Modal title={label(current)} className="mr-modal" onClose={close}>
      {rounds.length > 1 && <div className="mr-select">
        <select aria-label="Choose recap" value={current} onChange={e => setSelected(Number(e.target.value))}>
          {rounds.map(round => <option key={round} value={round}>{round === 0 ? 'Draft' : matchLabel(round)}</option>)}
        </select>
      </div>}
      <div className="modal-body" key={current}>
        {current ? <RoundSummary state={state} results={results} round={current} />
          : <DraftSummary {...props} results={results} />}
        {complete && current === latest && <ChampionshipRun state={state} />}
        {current === latest && <NextLineups {...props} results={results}
          onTeam={id => { close(); props.onTeam(id); }}
          onArrange={onArrange && (() => { close(); onArrange(); })}
          onSwaps={onSwaps && ((id, plan) => { close(); onSwaps(id, plan); })} />}
      </div>
    </Modal>}
  </>;
}
