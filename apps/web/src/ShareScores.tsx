import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Share } from 'lucide-react';
import type { BracketGame, LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { matchupUrl } from './matchupLinks';
import { scoreMessage } from './scoreShareModel';
import './share-scores.css';

interface ShareProps {
  state: LeagueState;
  games: BracketGame[];
  roundSummary?: boolean;
}

type Action = 'sharing' | 'copying' | 'copied' | 'manual' | 'failed' | 'canceled';

function ScorePreview({ state, games, roundSummary, title, close }: ShareProps & { title: string; close: () => void }) {
  const [first] = games;
  const url = matchupUrl(state.id, first.round, roundSummary ? undefined : first.number);
  const message = scoreMessage(state, games, url, !!roundSummary);
  const { text } = message;
  const [initial] = useState(text);
  const [action, setAction] = useState<{ text: string; status: Action }>();
  // Live scores can change while the OS share sheet is open. Feedback
  // belongs only to the message actually handed off or copied.
  const status = action?.text === text ? action.status : undefined;
  const busy = action?.status === 'sharing' || action?.status === 'copying';
  const canShare = typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare({ text }));

  async function copy() {
    setAction({ text, status: 'copying' });
    try {
      await navigator.clipboard.writeText(text);
      setAction({ text, status: 'copied' });
    } catch {
      setAction({ text, status: 'manual' });
    }
  }

  async function share() {
    setAction({ text, status: 'sharing' });
    try {
      await navigator.share({ text });
      setAction(undefined);
    } catch (error) {
      setAction({ text, status: error instanceof Error && error.name === 'AbortError' ? 'canceled' : 'failed' });
    }
  }

  return <Modal title={title} className="share-scores-dialog" onClose={close}>
    <div className="modal-body">
      <p className="share-scores-hint">
        {roundSummary && games.length > 1 && <b>All {games.length} matchups included. </b>}
        Only signed-in league members can open the link.
      </p>
      {status === 'manual' ? <textarea className="share-scores-message" readOnly autoFocus
        aria-label="Select and copy this message" value={text} onFocus={event => event.target.select()} /> :
        <div className="share-scores-message" tabIndex={0} role="group" aria-label="Message preview">
          <strong>{message.title}</strong>{'\n'}<b>{message.subtitle}</b>{'\n\n'}
          {message.lines.join('\n')}{'\n\n'}<span>{url}</span>
        </div>}
      <p className="share-scores-feedback" role="status">
        {status === 'manual' ? 'Copy the selected message using your device’s Copy command.'
          : status === 'copied' ? 'Message copied with the league link.'
          : status === 'failed' ? 'Sharing is unavailable. You can copy the message instead.'
          : status === 'canceled' ? 'Sharing canceled.'
          : initial !== text ? 'Scores changed. The preview is up to date.' : ''}
      </p>
    </div>
    <div className="modal-actions">
      <Button variant={canShare ? 'secondary' : 'primary'} disabled={busy} onClick={copy}>
        {status === 'copied' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        {status === 'copied' ? 'Copied' : 'Copy message'}
      </Button>
      {canShare && <Button variant="primary" disabled={busy} onClick={share}>
        <Share size={16} aria-hidden />Share
      </Button>}
    </div>
  </Modal>;
}

export function ShareScores({ state, games, roundSummary = false }: ShareProps) {
  const [opened, setOpened] = useState(false);
  const title = roundSummary ? 'Share round scores' : 'Share matchup';
  useEffect(() => {
    if (!opened) return;
    const close = () => setOpened(false);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [opened]);
  if (!games.length) return null;
  return <>
    <button type="button" className="share-scores-open" aria-label={title} title={title}
      aria-haspopup="dialog" onClick={() => setOpened(true)}>
      <Share size={18} aria-hidden />{roundSummary && <span>Share round</span>}
    </button>
    {opened && createPortal(<ScorePreview title={title} state={state} games={games}
      roundSummary={roundSummary} close={() => setOpened(false)} />, document.body)}
  </>;
}
