import { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronRight } from 'lucide-react';
import type { BracketGame, LeagueState } from '@howieszn/domain';
import { scoreChanges, type ScoreChange } from './scoreChangesModel';
import './score-changes.css';

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export function useScoreChanges(state: LeagueState, rounds: BracketGame[][]) {
  const previous = useRef<{ state: LeagueState; rounds: BracketGame[][] }>(undefined);
  const [changes, setChanges] = useState<ScoreChange[]>([]);
  useEffect(() => {
    const prior = previous.current;
    if (!rounds.length || !prior || prior.state.id !== state.id || prior.state.draft.resetRevision !== state.draft.resetRevision) {
      if (prior) setChanges([]);
    } else {
      const updates = scoreChanges(prior, { state, rounds }, Date.now());
      if (updates.length) setChanges(current => [...updates, ...current].slice(0, 32));
    }
    previous.current = rounds.length ? { state, rounds } : undefined;
  }, [state, rounds]);
  return changes;
}

export function ScoreChanges({ changes, open }: { changes: ScoreChange[]; open?: (game: { round: number; number: number }) => void }) {
  if (!changes.length) return null;
  const [latest] = changes;
  const headline = !open && latest.player ? latest.label + ' · ' + latest.player : latest.title;
  return <details className="sc-watch">
    <summary><Activity size={17} aria-hidden /><span>
      <span>While watching · {changes.length} {changes.length === 1 ? 'update' : 'updates'}</span>
      <strong role="status">{headline}</strong>
    </span><ChevronDown size={16} aria-hidden /></summary>
    <ol tabIndex={0} aria-label="Recent score changes">
      {changes.map(change => {
        const content = <span>
          <span>{open && 'Game ' + change.number + ' · '}<time dateTime={new Date(change.at).toISOString()}>{time.format(change.at)}</time></span>
          <strong>{change.title}</strong>
          <span>{change.score}</span>
          {change.player && <b>Biggest move · {change.player}</b>}
        </span>;
        return <li key={change.id}>{open ? <button type="button" onClick={() => open({ round: change.round, number: change.number })}>
          {content}<ChevronRight size={16} aria-hidden />
        </button> : <div>{content}</div>}</li>;
      })}
    </ol>
    <p>Score changes received while Matchups is open. One update may include multiple plays or a stat correction.</p>
  </details>;
}
