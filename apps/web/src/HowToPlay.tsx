import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleCheck, ListOrdered, Shirt, Trophy } from 'lucide-react';
import type { LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { howToPlay } from './howToPlayModel';
import { PlaybookArt } from './PlaybookArt';
import './how-to-play.css';

interface Props {
  state: LeagueState;
  viewerId: string;
  enter?: () => void;
  close: () => void;
}

export default function HowToPlay({ state, viewerId, enter, close }: Props) {
  const [index, setIndex] = useState(0);
  const touch = useRef<React.Touch | null>(null);
  const pages = howToPlay(state, viewerId);
  const page = pages[index];
  const Icon = [ListOrdered, Shirt, Trophy][index];
  const last = index === pages.length - 1;
  const intro = useRef<HTMLDivElement>(null);
  // Start at the instructions, including when Back leaves the tab order.
  useEffect(() => {
    if (index === 0) intro.current?.focus({ preventScroll: true });
  }, [index]);
  function move(by: number) {
    setIndex(current => Math.max(0, Math.min(current + by, pages.length - 1)));
  }
  function advance() {
    if (!last) return move(1);
    close();
    enter?.();
  }
  const destination = state.phase === 'draft' ? 'Draft room' : 'League home';
  return <Modal className="how-to-play" title="How to play" onClose={close} closeLabel={last ? 'Close' : 'Skip'}
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1);
      }
    }}>
    <div ref={intro} tabIndex={-1} className="guide-content"
      onTouchStart={event => { touch.current = event.touches.length === 1 ? event.touches[0] : null; }}
      onTouchCancel={() => { touch.current = null; }}
      onTouchEnd={event => {
        const start = touch.current;
        touch.current = null;
        if (!start) return;
        const dx = event.changedTouches[0].clientX - start.clientX;
        const dy = event.changedTouches[0].clientY - start.clientY;
        if (Math.abs(dx) > Math.max(48, 1.5 * Math.abs(dy))) move(dx < 0 ? 1 : -1);
      }}>
      {enter && <p className="guide-joined"><CircleCheck size={17} aria-hidden />
        <span>You joined <bdi>{state.name}</bdi></span>
      </p>}
      <PlaybookArt step={index} />
      <div className="guide-page" aria-live="polite" aria-atomic="true">
        <div className="guide-progress">
          <span>{index + 1} of {pages.length}</span>
          {pages.map((item, i) => <i key={item.title} data-active={i <= index} />)}
        </div>
        <div key={index} className="guide-text">
          <h3>{page.title}</h3>
          <p>{page.body}</p>
        </div>
        <div className="guide-facts"><Icon size={17} aria-hidden />{page.facts}</div>
      </div>
    </div>
    <div className="guide-actions">
      {index > 0 && <Button onClick={() => move(-1)}><ArrowLeft size={16} aria-hidden />Back</Button>}
      <Button variant="primary" onClick={advance}>
        {last ? enter ? destination : 'Done' : 'Next'}
        {last && !enter ? <Check size={17} aria-hidden /> : <ArrowRight size={17} aria-hidden />}
      </Button>
    </div>
  </Modal>;
}
