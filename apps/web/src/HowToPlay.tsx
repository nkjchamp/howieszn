import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ListOrdered, Shirt, Trophy } from 'lucide-react';
import type { LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { howToPlay } from './howToPlayModel';
import { PlaybookArt } from './PlaybookArt';
import './how-to-play.css';

interface Props {
  state: LeagueState;
  viewerId: string;
  welcome: boolean;
  close: () => void;
}

export default function HowToPlay({ state, viewerId, welcome, close }: Props) {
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
  return <Modal className="how-to-play" title="How to play" onClose={close} closeLabel={last ? 'Close' : 'Skip'}
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1);
      }
    }}>
    <div className="guide-content"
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
      <PlaybookArt step={index} />
      <div ref={intro} tabIndex={-1} className="guide-page" aria-live="polite" aria-atomic="true">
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
      <Button variant="primary" onClick={() => last ? close() : move(1)}>
        {last ? welcome ? 'Enter league' : 'Done' : 'Next'}
        {last && !welcome ? <Check size={17} aria-hidden /> : <ArrowRight size={17} aria-hidden />}
      </Button>
    </div>
  </Modal>;
}
