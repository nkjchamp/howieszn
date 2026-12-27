import { useId, useState, type KeyboardEvent } from 'react';
import type { SampleBoard, SampleGame, SeasonDraft } from '@howieszn/domain';
import { ArrowRightLeft, Check, ChevronDown, ChevronRight, Trophy } from 'lucide-react';
import { Button } from './controls';
import {
  managerSchedule, previewMatches, previewOutcome, previewScores, regions, stages, tournamentModel,
  type PreviewMatch, type TreeMatch,
} from './tournamentModel';
import './tournamentTree.css';

type Props = {
  board: SampleBoard;
  draft: SeasonDraft;
  memberId: string | null;
  selected: string;
  busy: boolean;
  onOpen: (game: SampleGame) => void;
};

const pairs = ['64 & 32', '32 & 16', '16 & 8'];
const count = (n: number) => n === 1 ? '1 team' : n + ' teams';

type PreviewProps = Omit<Props, 'selected'> & {
  matches: PreviewMatch[];
  initial: PreviewMatch;
  name: (id: string) => string;
};

function ScorePreview({ board, draft, memberId, busy, onOpen, matches, initial, name }: PreviewProps) {
  const [choice, choose] = useState<{ id: string; scores?: [string, string] }>();
  const match = matches.find(m => m.id === choice?.id) ?? initial;
  const { game, id } = match;
  const presets = previewScores(game.line);
  const scores = choice?.id === id ? choice.scores : undefined;
  const [left, right] = scores ?? [presets[0][1], presets[0][2]];
  const outcome = previewOutcome(draft, board, match, left, right);
  const points = Math.abs(game.line ?? 0);
  function ruling() {
    if (typeof outcome === 'string') return <p className="tt-preview-error">{outcome}</p>;
    const { margin, advancing, reason, next, opponent } = outcome;
    const owner = name(advancing.memberId);
    const gap = margin + (margin === 1 ? ' point' : ' points');
    const transfer = reason === 'transfer';
    const title = !next ? owner + ' wins the title with ' + advancing.name
      : owner + (transfer ? ' takes ' : ' keeps ') + advancing.name;
    const detail = transfer ? advancing.name + ' wins by ' + margin + ', short of the ' + points + '-point spread. ' + name(game.home.memberId) + ' loses control.'
      : reason === 'same-owner' ? owner + ' controls both teams. ' + advancing.name + ' wins by ' + gap + '.'
      : reason === 'outright' ? 'Outright scoring keeps the winning team with its manager.'
      : reason === 'push' ? 'Push. A win by exactly ' + points + ' keeps control with ' + owner + '.'
      : advancing.id === game.away.id ? 'The underdog wins by ' + gap + ' and keeps its manager.'
      : 'A win by ' + gap + ' covers the ' + points + '-point spread.';
    return <>
      <h3>{title}</h3>
      <p>{detail}</p>
      {opponent && <p className="tt-next"><strong>Next · Game {next}</strong><br />
        {'awaiting' in opponent ? 'Awaiting ' + opponent.awaiting
          : 'vs ' + opponent.side.name + ' · ' + name(opponent.side.memberId)}
      </p>}
    </>;
  }
  return <div className="tt-preview-body">
    <div>
      <label className="tt-fixture">Matchup · Preview scores aren’t saved
        <select value={id} disabled={busy} aria-label="Matchup to preview" onChange={e => choose({ id: e.target.value })}>
          {matches.map(m => <option key={m.id} value={m.id}>
            Game {m.number} · {m.game.home.name} vs {m.game.away.name}
          </option>)}
        </select>
      </label>
      {[game.home, game.away].map((side, i) => <label className="tt-score" key={side.id}>
        <span><strong>{side.name}</strong>{game.line !== null && <b>{i ? '+' : '−'}{points}</b>}
          <small>{i ? 'Away' : 'Home'} · {name(side.memberId)}{side.memberId === memberId && ' · You'}</small>
        </span>
        <input type="text" inputMode="numeric" maxLength={3} disabled={busy} value={i ? right : left}
          aria-label={'Preview score for ' + side.name} aria-invalid={typeof outcome === 'string'}
          onFocus={e => e.target.select()}
          onChange={e => choose({ id, scores: i ? [left, e.target.value] : [e.target.value, right] })} />
      </label>)}
      <div className="tt-choices" role="group" aria-label="Score examples">
        {presets.map(([label, a, b]) => <Button key={label} disabled={busy} aria-pressed={left === a && right === b}
          onClick={() => choose({ id, scores: [a, b] })}>{label}</Button>)}
      </div>
    </div>
    <div className="tt-prediction">
      <div className="eyebrow">Preview · {stages[game.round - 1]}</div>
      <div role="status" aria-atomic="true">{ruling()}</div>
      <Button variant="quiet" disabled={busy} onClick={() => onOpen(game)}>View matchup <ChevronRight size={15} aria-hidden /></Button>
    </div>
  </div>;
}

export function TournamentTree({ board, draft, memberId, selected, busy, onOpen }: Props) {
  const { rounds, remaining } = tournamentModel(board);
  const chosen = rounds.flat().find(m => m.id === selected)!;
  const [view, setView] = useState<{ selected: string; region: number; pair: number }>();
  const { region, pair } = view?.selected === selected ? view : {
    region: chosen.region, pair: Math.min(2, chosen.game!.round - 1),
  };
  const [managers, showManagers] = useState(false);
  const [following, follow] = useState(memberId ?? '');
  const uid = useId();
  const final = region === 4;
  const columns = final ? rounds.slice(4) : rounds.slice(0, 4).map(list => list.filter(m => m.region === region));
  const names = new Map(draft.members.map(m => [m.id, m.name]));
  const owners = new Map(draft.picks.map(p => [p.assetId, p.memberId]));
  const name = (id: string) => names.get(id) ?? 'Unknown manager';
  const completed = columns.flat().filter(m => m.advancing).length;
  const schedule = following ? managerSchedule(rounds, board.playIns, following) : [];
  const [preview, setPreview] = useState(false);
  const matches = previewMatches(rounds, board.playIns);
  const initial = matches.find(m => m.id === selected)
    ?? matches.find(m => m.game.home.memberId === following || m.game.away.memberId === following)
    ?? matches[0];
  const held = schedule.reduce((total, game) => total + game.teams.length, 0);
  const mine = following === memberId;
  const manager = mine ? 'My teams' : name(following) + '’s teams';
  const ready = schedule.filter(g => g.status === 'ready').length;
  const playIns = schedule.filter(g => g.status === 'play-in').length;
  const waiting = schedule.filter(g => g.status === 'waiting').length;
  const summary = board.champion ? 'Champion' : [
    ready && ready + ' ready', playIns && playIns + (playIns === 1 ? ' play-in' : ' play-ins'),
    waiting && waiting + ' waiting',
  ].filter(Boolean).join(' · ');
  function go(index: number) {
    setView({ selected, region: index, pair: 0 });
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const next = { ArrowRight: (region + 1) % regions.length, ArrowLeft: (region + regions.length - 1) % regions.length,
      Home: 0, End: regions.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    go(next);
    event.currentTarget.querySelectorAll('button')[next].focus();
  }

  function card(match: TreeMatch) {
    const { game, advancing } = match;
    const transfer = game?.reason === 'transfer';
    const playIn = board.playIns?.some(p => p.matchupId === match.id && !p.result);
    const status = transfer ? 'Transfer' : game?.reason === 'push' ? 'Push'
      : advancing ? 'Final' : playIn ? 'Play-in' : game ? 'Ready' : 'Waiting';
    const title = 'Game ' + match.number + ' · ' + match.slots.map(s => 'side' in s
      ? s.side.name + ' (' + name(s.side.memberId) + ')' : s.awaiting).join(' vs ') + ' · ' + status
      + (advancing ? ' · ' + game!.result!.homeScore + '–' + game!.result!.awayScore + ' · '
        + advancing.name + (match.number === 63 ? ' wins with ' : ' advances with ') + name(advancing.memberId) : '');
    return <div className="tt-node" key={match.id}>
      <button type="button" className="tt-game" aria-label={title}
        aria-current={selected === match.id ? 'true' : undefined} disabled={!game || busy}
        onClick={() => game && onOpen(game)}>
        <span className="tt-meta" data-transfer={transfer}>
          <span>Game {match.number}</span>
          <b>{transfer && <ArrowRightLeft size={12} aria-hidden />}{status}</b>
        </span>
        {match.slots.map((slot, i) => {
          if ('awaiting' in slot) return <span className="tt-side tt-wait" key={i}>{slot.awaiting}</span>;
          const { side } = slot;
          const winner = advancing?.id === side.id;
          const owner = name(side.memberId);
          const score = game?.result ? (i ? game.result.awayScore : game.result.homeScore) : null;
          const original = owners.get(side.id);
          const seed = side.detail.match(/^No\. (\d+)/)?.[1];
          return <span key={side.id} className="tt-side" data-follow={following === side.memberId}
            title={side.name + ' · ' + owner + (original && original !== side.memberId ? (draft.assignment ? ' · Assigned to ' : ' · Drafted by ') + name(original) : '')}>
            <span className="tt-entry">
              <b>{managers ? owner : side.name}</b>
              <small>{seed && '#' + seed + ' · '}{managers ? side.name : owner}</small>
            </span>
            {score !== null && <strong>{winner && <Check size={14} aria-label="Won" />}{score}</strong>}
          </span>;
        })}
        {transfer && advancing && <span className="tt-transfer">{name(advancing.memberId)} takes control</span>}
      </button>
    </div>;
  }

  return <section className="tt panel" aria-label="Tournament bracket">
    <div className="tt-heading">
      <div>
        <p className="eyebrow">Fantasy Bracket · {board.games[0].line === null ? 'Outright' : 'Spread'}</p>
        <h2>{board.champion ? <><Trophy aria-hidden size={24} /> {name(board.champion.memberId)} wins with {board.champion.name}</>
          : count(remaining.length) + ' left'}</h2>
      </div>
      <div className="tt-follow">
        <select value={following} aria-label="Follow manager" onChange={e => follow(e.target.value)}>
          <option value="">All managers</option>
          {draft.members.map(m => <option key={m.id} value={m.id}>{m.name}{m.id === memberId && ' · You'}</option>)}
        </select>
        {following && <span role="status">{count(held)} left</span>}
      </div>
    </div>
    {following && (held ? <details className="tt-schedule">
      <summary>
        <strong>{manager}</strong>
        <span>{summary}</span>
        <ChevronDown aria-hidden size={17} />
      </summary>
      <div className="tt-rows">
        {schedule.map(({ number, round, teams, opponent, status, open }) => {
          const step = status === 'waiting' ? 'Last result' : status === 'champion' ? 'Final score'
            : status === 'play-in' ? 'Open play-in' : 'Game ' + number;
          const matchup = status === 'champion' ? 'Tournament champion'
            : !opponent ? 'Both teams have the same manager'
            : 'awaiting' in opponent ? 'Awaiting ' + opponent.awaiting
            : 'vs ' + opponent.side.name + ' · ' + name(opponent.side.memberId);
          return <button type="button" key={number} disabled={busy} onClick={() => onOpen(open)}>
            <span className="tt-summary">
              <small>{stages[round - 1]} · {teams.map(t => t.detail).join(' / ')}</small>
              <b>{teams.map(t => t.name).join(' vs ')}</b>
              <span>{matchup}</span>
              {teams.map(t => {
                const original = owners.get(t.id);
                if (!original || original === following) return null;
                return <span key={t.id} className="tt-origin">
                  <ArrowRightLeft size={12} aria-hidden />
                  {teams.length > 1 && t.name + ' · '}Transferred · {draft.assignment ? 'Assigned to ' : 'Drafted by '}{name(original)}
                </span>;
              })}
            </span>
            <span className="tt-open">{step}<ChevronRight size={14} aria-hidden /></span>
          </button>;
        })}
      </div>
    </details> : <p className="tt-out">{mine ? 'You have' : name(following) + ' has'} no teams left. Follow another manager to see their games.</p>)}
    {initial && <details className="tt-preview" onToggle={e => setPreview(e.currentTarget.open)}>
      <summary>
        <strong>Who controls the winner?</strong>
        <span>Try a score</span>
        <ChevronDown aria-hidden size={17} />
      </summary>
      {preview && <ScorePreview key={selected} matches={matches} initial={initial} name={name}
        board={board} draft={draft} memberId={memberId} busy={busy} onOpen={onOpen} />}
    </details>}
    <div className="tt-tools">
      <div role="tablist" aria-label="Bracket region" className="tt-regions" onKeyDown={navigate}>
        {regions.map((label, i) => <button key={label} type="button" role="tab" id={uid + i}
          aria-controls={uid} aria-selected={region === i} tabIndex={region === i ? 0 : -1} onClick={() => go(i)}>
          {label}
        </button>)}
      </div>
      <div className="tt-toggle" role="group" aria-label="Bracket labels">
        <button type="button" aria-pressed={!managers} onClick={() => showManagers(false)}>Teams</button>
        <button type="button" aria-pressed={managers} onClick={() => showManagers(true)}>Managers</button>
      </div>
    </div>
    <div id={uid} role="tabpanel" aria-labelledby={uid + region}>
      <div className="tt-caption">
        <b>{completed} of {final ? 3 : 15} final</b>
        <span>Open a matchup for scores and control changes.</span>
      </div>
      {!final && <div className="tt-toggle tt-pairs" role="group" aria-label="Rounds to show">
        {pairs.map((label, i) => <button key={i} type="button" aria-pressed={pair === i} onClick={() => setView({ selected, region, pair: i })}>
          {label}
        </button>)}
      </div>}
      <div className={final ? 'tt-tree tt-final' : 'tt-tree'}>
        {columns.map((list, i) => <div className="tt-column" key={i} data-compact={final || i === pair || i === pair + 1}
          data-start={i === pair}>
          <h3>{stages[final ? 4 + i : i]}</h3>
          {list.map(card)}
        </div>)}
      </div>
    </div>
  </section>;
}
