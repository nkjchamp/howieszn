import { useState } from 'react';
import { ArrowRight, Clock3 } from 'lucide-react';
import { BackHeader } from './BackHeader';
import { Button, Modal, Panel, PositionBadge } from './controls';
import './design-system.css';

const palette = ['forest', 'green', 'lime', 'ink', 'muted', 'paper', 'soft', 'line', 'focus', 'warning', 'danger'];
const positions = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'] as const;

/** Dev-only. No league, session or live commands are used by this route. */
export function DesignSystem() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(true);
  const [clock, setClock] = useState('90');
  const [saved, setSaved] = useState('90');
  const tokens = getComputedStyle(document.documentElement);
  const close = () => setOpen(false);
  return <>
    <BackHeader onBack={() => window.location.assign('/')} />
    <main className="app-main ui-guide">
      <div className="eyebrow">Howieszn · Web</div>
      <h1>Design system</h1>
      <p>Local examples only. Changes here never reach a league.</p>
      <Panel title="Color tokens">
        <div className="panel-body ui-palette">{palette.map(key => {
          const color = tokens.getPropertyValue('--' + key).trim();
          return <div key={key}><span style={{ backgroundColor: color }} /><b>{key}</b><code>{color}</code></div>;
        })}</div>
      </Panel>
      <div className="ui-samples">
        <Panel title="Draft turn">
          <div className="ui-turn">
            <span><Clock3 size={16} aria-hidden="true" />Your turn · Pick 2.04</span>
            <strong>1:12</strong>
            <Button variant="accent" onClick={() => setOpen(true)}>Review pick <ArrowRight size={16} aria-hidden="true" /></Button>
          </div>
          <div className="panel-body ui-row">{positions.map(position => <PositionBadge key={position} position={position} />)}</div>
        </Panel>
        <Panel title="Pick clock">
          <form className="panel-body" onSubmit={e => { e.preventDefault(); setSaved(clock); }}>
            <label>Seconds per pick
              <select className="hz-select" value={clock} onChange={e => setClock(e.target.value)}>
                {[30, 60, 90, 120].map(n => <option key={n}>{n}</option>)}
              </select>
            </label>
            <div className="ui-row">
              <Button type="submit" variant="primary" disabled={clock === saved}>Save clock</Button>
              <Button variant="quiet" onClick={() => setClock(saved)}>Reset</Button>
              <span className="muted" role="status">{saved}s saved</span>
            </div>
          </form>
        </Panel>
      </div>
      <Panel title="Manager access">
        <div className="panel-body ui-row">
          <label><input className="hz-checkbox" type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} /> Allow signup</label>
          <Button variant={active ? 'danger' : 'secondary'} onClick={() => setActive(!active)}>
            {active ? 'Close link' : 'Reopen link'}
          </Button>
          <span role="status" className="muted">{active ? 'Link active' : 'Signups closed'}</span>
        </div>
      </Panel>
      {open && <Modal title="Confirm pick 2.04" onClose={close}>
        <div className="modal-body"><PositionBadge position="WR" /> Casey Rivers · Team 02</div>
        <div className="modal-actions">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={close}>Confirm pick</Button>
        </div>
      </Modal>}
    </main>
  </>;
}
