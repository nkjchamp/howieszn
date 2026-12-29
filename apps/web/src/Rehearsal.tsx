import { useContext, useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronRight, FastForward, Play } from 'lucide-react';
import { computeMatchup, type Command, type LeagueState } from '@howieszn/domain';
import { Button, Modal, RecoveryContext } from './controls';
import { draftProgress, lineupCheckIn, rehearsalStage, rounds } from './rehearsalModel';
import type { GamePosition, Page } from './usePages';
import './rehearsal.css';

type Props = {
  state: LeagueState;
  viewerId: string;
  commissioner: boolean;
  writable: boolean;
  pending: boolean;
  send: (command: Command, revision: number) => Promise<void>;
  notify: (text: string) => void;
  dirty: boolean;
  navigate: (page: Page) => void;
  openGame: (game: GamePosition) => void;
  visible: boolean;
  open: boolean;
  onOpen: () => void;
  close: () => void;
};

const picks = (count: number) => count + (count === 1 ? ' pick' : ' picks');
const heading = {
  lobby: 'Draft lobby', running: 'Draft in progress', paused: 'Draft paused',
  lineups: 'Set lineups', halftime: 'Halftime', results: 'Final scores', tie: 'Tie to resolve',
  advance: 'Results confirmed', champion: 'Champion', pending: 'Checking results',
};
const actions = {
  lobby: 'Open draft', running: 'Fast forward', paused: 'Open draft',
  lineups: 'Start games', halftime: 'Finish games', results: 'Review results', tie: 'Resolve tie',
  advance: 'Next round', champion: 'View bracket', pending: 'View scores',
};

export function Rehearsal(props: Props) {
  const { state, viewerId, commissioner, visible, open, onOpen, navigate } = props;
  const stage = rehearsalStage(state);
  if (!stage || (!visible && !open)) return null;
  const { entrants, ready, mine } = lineupCheckIn(state, viewerId);
  const draft = state.draft.status !== 'complete';
  const lineup = stage === 'lineups';
  const label = draft ? picks(state.draft.picks.length) : lineup ? ready + ' of ' + entrants.length +
    (entrants.length === 1 ? ' manager ready' : ' managers ready') : 'Simulated scores';
  const action = stage === 'advance' && state.round === 4 ? 'Crown champion' : actions[stage];
  function shortcut() {
    if (stage === 'lobby' || stage === 'paused' || (draft && !commissioner)) navigate('draft');
    else if (stage === 'champion') navigate('matchups');
    else if (!commissioner && lineup && mine) navigate('teams');
    else if (!commissioner) navigate('matchups/scores');
    else onOpen();
  }
  return <>
    {visible && <div className="rh-summary">
      <Play size={17} fill="currentColor" aria-hidden />
      <div>
        <strong>{draft || stage === 'champion' ? 'Rehearsal' : rounds[state.round - 1]} · {heading[stage]}</strong>
        <span>{label}</span>
      </div>
      <Button onClick={shortcut}>
        {commissioner || stage === 'champion' ? action : draft ? 'Open draft' : lineup && mine ? 'My teams' : 'Scores'}
        <ChevronRight size={15} aria-hidden />
      </Button>
    </div>}
    {open && <Controls {...props} />}
  </>;
}

function Controls({ state, viewerId, commissioner, dirty, writable, pending, send, notify, navigate, openGame, close }: Props) {
  const [snapshot, setReview] = useState(state);
  // Managers may check in while the commissioner watches. Only keep a preview
  // pinned when the pick, action or set of results being confirmed can change.
  const follow = state.round === snapshot.round && rehearsalStage(snapshot) === 'lineups' && rehearsalStage(state) === 'lineups';
  const review = follow ? state : snapshot;
  const [through, setThrough] = useState<'round' | 'end'>('round');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const recovery = useContext(RecoveryContext);
  useEffect(() => { if (recovery.confirmed) setError(''); }, [recovery.confirmed]);
  const stale = review.revision !== state.revision;
  const stage = rehearsalStage(review)!;
  const { ready, entrants, mine } = lineupCheckIn(review, viewerId);
  const draft = draftProgress(review);
  const isDraft = review.draft.status !== 'complete';
  const current = rounds[review.round - 1];
  const matches = review.matchups.filter(m => m.round === review.round);
  const decisions = matches.filter(m => m.status === 'ready').map(m => ({ ...m, ...computeMatchup(review, m.id) }));
  const ties = matches.filter(m => m.status === 'tied');
  const last = review.round === 4;
  const champion = review.teams.find(t => !t.eliminatedRound);
  const blocked = !writable || submitting || stale;
  function go(page: Page) { close(); navigate(page); }

  async function act(command: Command, message: string, page?: Page) {
    if (blocked) return;
    setSubmitting(true);
    try {
      await send(command, review.revision);
      close();
      notify(message);
      if (page) navigate(page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please check the latest league status.');
    } finally { setSubmitting(false); }
  }

  function next() {
    if (stage === 'champion') return <Button variant="primary" onClick={() => go('matchups')}>View bracket</Button>;
    if (isDraft && (stage !== 'running' || !commissioner)) {
      return <Button variant="primary" onClick={() => go('draft')}>Open draft</Button>;
    }
    if (!commissioner || stage === 'pending') return <Button variant="primary" onClick={() =>
      go(stage === 'lineups' && mine ? 'teams' : 'matchups/scores')}>{stage === 'lineups' && mine ? 'My teams' : 'View scores'}</Button>;
    if (stage === 'tie') return <Button variant="primary" onClick={() => {
      close(); openGame({ round: review.round, number: matches.indexOf(ties[0]) + 1 });
    }}>Review tie</Button>;
    if (stage === 'running') {
      const finish = through === 'end' || draft.left === draft.inRound;
      return <Button variant="primary" disabled={blocked} onClick={() => void act(
        { type: 'rehearsal.draft', through: finish ? 'end' : 'round' },
        finish ? 'Draft complete. Review your lineups.' : 'Round ' + draft.number + ' complete.', finish ? 'teams' : 'draft'
      )}><FastForward size={16} aria-hidden />{finish ? 'Finish draft' : 'Finish round'}</Button>;
    }
    if (stage === 'lineups') return <Button variant="primary" disabled={blocked || dirty} onClick={() => void act(
      { type: 'rehearsal.play', stage: 'halftime' }, current + ' lineups locked. Halftime scores are in.', 'matchups/scores'
    )}>Play to halftime</Button>;
    if (stage === 'halftime') return <Button variant="primary" disabled={blocked} onClick={() => void act(
      { type: 'rehearsal.play', stage: 'final' }, 'Final scores are in. Review the results.', 'matchups/scores'
    )}>Finish games</Button>;
    if (stage === 'results') return <Button variant="primary" disabled={blocked} onClick={() => void act(
      { type: 'rehearsal.settle' }, 'Results confirmed. Winning rosters updated.', 'matchups/scores'
    )}>Confirm {decisions.length === 1 ? 'result' : decisions.length + ' results'}</Button>;
    return <Button variant="primary" disabled={blocked} onClick={() => void act(
      { type: 'round.advance' }, last ? 'Rehearsal complete.' : rounds[review.round] + ' lineups are open.', last ? 'matchups' : 'home'
    )}>{last ? 'Crown champion' : 'Open ' + rounds[review.round]}</Button>;
  }

  return <Modal title={isDraft ? 'Rehearsal draft' : stage === 'champion' ? 'Rehearsal complete' : current + ' rehearsal'}
    onClose={() => { if (!submitting) close(); }} className="rh-dialog">
    <div className="modal-body">
      {review.liveWeek ? <p className="eyebrow">Week 16 · Real NFL scores</p> : <div className="rh-stepper" aria-hidden>
        {['Draft', 'Wild Card', 'Divisional', 'Conf.', 'Final'].map((item, i) => {
          const index = isDraft ? 0 : review.round;
          return <span key={item} data-status={i < index || stage === 'champion' ? 'done' : i === index ? 'current' : 'next'}>{item}</span>;
        })}
      </div>}
      {stage === 'lobby' && <>
        <h3>Play a whole season together</h3>
        <p>Invite friends from the League tab, check in and draft from a fixed NFL player pool. The commissioner can finish picks and simulate each round. This league is separate from the live playoffs.</p>
      </>}
      {stage === 'paused' && <p>The draft is paused. The commissioner can resume it from the draft room.</p>}
      {stage === 'running' && <>
        <h3>Round {draft.number} · {draft.made} of {draft.total} picked</h3>
        {commissioner ? <>
          <p>Autopick uses each manager’s queue first, then the highest-ranked eligible player. This makes picks for everyone. {review.draft.clock && 'The clock keeps running while you decide.'}</p>
          {draft.left > draft.inRound && <fieldset className="rh-range">
            <legend className="sr-only">How far to autopick</legend>
            {(['round', 'end'] as const).map(option => <label key={option}>
              <input type="radio" name="through" checked={through === option} onChange={() => setThrough(option)} />
              <b>{option === 'round' ? 'This round' : 'Entire draft'}</b>
              <span>{picks(option === 'round' ? draft.inRound : draft.left)}</span>
            </label>)}
          </fieldset>}
          {(through === 'end' || draft.left === draft.inRound) && <p className="rh-warning">This confirms the remaining {picks(draft.left)}. Everyone can set their lineups next.</p>}
        </> : <p>Draft on your turn. If the commissioner finishes a round early, your queue gets priority.</p>}
      </>}
      {stage === 'lineups' && <>
        <h3 role="status">{ready} of {entrants.length} {entrants.length === 1 ? 'manager' : 'managers'} ready</h3>
        <p>All lineups lock when the commissioner starts the simulated games.{review.round === 1 && review.rules.draftDestination === 'pool' && ' This also locks the split across your teams.'}</p>
        <ul className="rh-people">{entrants.map(person => <li key={person.id}>
          <b>{person.name}{person.id === viewerId && ' (you)'}</b>
          <span data-ready={person.ready}>{person.ready && <Check size={15} aria-hidden />}{person.ready ? 'Ready' : 'Waiting'}</span>
        </li>)}</ul>
        {mine && <Button className="rh-review" onClick={() => go('teams')}>Review my lineups <ArrowRight size={15} aria-hidden /></Button>}
        {commissioner && dirty ? <p className="rh-warning">Save or discard your edits in Teams first.</p> :
          commissioner && ready < entrants.length && <p className="rh-warning">You can start without everyone. Managers who haven’t checked in will play with their last saved lineups.</p>}
      </>}
      {stage === 'halftime' && <>
        <h3>Halftime · Lineups locked</h3>
        <p>Scores are simulated and still provisional. Check player stats in Matchups before the commissioner finishes the games.</p>
      </>}
      {stage === 'results' && <>
        <h3>Review the winners</h3>
        <p>Confirming advances the winners and transfers players under your league rules. These simulated results are final.</p>
        <ol className="rh-decisions">{decisions.map(m => <li key={m.id}>
          {m.teamIds.map((id, i) => <div key={id} data-won={m.winnerTeamId === id}>
            <span>{m.winnerTeamId === id && <Check size={15} aria-label="Winner" />}{review.teams.find(t => t.id === id)?.name}</span>
            <strong>{m.scores[i].toFixed(2)}</strong>
          </div>)}
        </li>)}</ol>
        {ties.length > 0 && <p className="rh-warning">Tied games stay open for a separate decision.</p>}
      </>}
      {stage === 'tie' && <p>A tie remains after counting surviving starters. The commissioner must choose the advancing team and record a reason.</p>}
      {stage === 'advance' && <>
        <h3>{last ? champion?.name + ' won the final' : current + ' complete'}</h3>
        <p>{last ? 'Crowning the champion archives the rehearsal. Draft picks, lineups and scores stay available.' :
          'Winning teams have received their players. Open the next round so managers can set starters and check in again.'}</p>
      </>}
      {stage === 'champion' && <><h3>{champion?.name}</h3><p>League champion · All 15 matchups complete. You can review every pick and score.</p></>}
      {stage === 'pending' && <p>Review the outstanding results in Matchups.</p>}
      {stale && !submitting && <p className="rh-warning" role="alert">The league changed. Review the latest update before continuing.</p>}
      {error && !stale && <p className="inline-error" role="alert">{error}</p>}
    </div>
    <div className="modal-actions">
      <Button disabled={submitting} onClick={close}>Close</Button>
      {stale && !submitting ? <Button variant="primary" onClick={() => {
        setReview(state); setThrough('round'); setError('');
      }}>Review update</Button> : submitting || pending ? <Button disabled>Saving…</Button> : next()}
    </div>
  </Modal>;
}

export function LineupReady({ state, viewerId, dirty, writable, send, notify }: Pick<Props,
  'state' | 'viewerId' | 'dirty' | 'writable' | 'send' | 'notify'>) {
  const { entrants, ready, mine } = lineupCheckIn(state, viewerId);
  if (!mine) return null;
  return <div className="rh-summary rh-check">
    <div>
      <strong>{mine.ready ? 'Checked in' : 'Lineup check-in'} · {ready}/{entrants.length} ready</strong>
      <span>{dirty ? 'Save or discard your lineup changes first.' :
        mine.ready ? 'Saving changes clears your check-in.' : mine.empty
          ? mine.empty + (mine.empty === 1 ? ' starting slot has' : ' starting slots have') + ' no player in action.'
          : mine.teams === 1 ? 'All six starters have a game.' : 'All starters on your ' + mine.teams + ' teams have a game.'}</span>
    </div>
    <Button disabled={!writable || (dirty && !mine.ready)} variant={mine.ready ? 'secondary' : 'primary'} onClick={() => {
      void send({ type: 'rehearsal.ready', ready: !mine.ready }, state.revision)
        .then(() => notify(mine.ready ? 'Check-in cleared.' : 'You’re ready. You can still make changes before kickoff.'))
        .catch(() => { /* The league error includes the matching recovery action. */ });
    }}>{mine.ready ? 'Not ready' : 'I’m ready'}</Button>
  </div>;
}
