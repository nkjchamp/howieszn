import { useContext, useState } from 'react';
import { ArrowLeftRight, Undo2 } from 'lucide-react';
import {
  bracketCodes, bracketOrderIssue, bracketSections, defaultBracketOrder, playoffBracket, teamMarker,
  type Command, type LeagueState,
} from '@howieszn/domain';
import { Button, Modal, RecoveryContext } from './controls';
import { drawKey, openingOrder, swapOptions } from './bracketEditorModel';
import './bracket-editor.css';

interface Props {
  state: LeagueState;
  writable: boolean;
  pending: boolean;
  send: (command: Command, revision?: number) => Promise<void>;
  notify: (message: string) => void;
  close: () => void;
}

export function BracketEditor({ state, writable, pending, send, notify, close }: Props) {
  const title = state.liveWeek ? 'Week 16 matchups' : 'Wild Card matchups';
  const recovery = useContext(RecoveryContext);
  const [baseline, setBaseline] = useState(state);
  const [history, setHistory] = useState(() => [openingOrder(state)]);
  const [selected, setSelected] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const order = history.at(-1)!;
  const balanced = defaultBracketOrder(baseline);
  const custom = order.some((id, i) => id !== balanced[i]);
  const dirty = order.some((id, i) => id !== history[0][i]);
  const stale = !saving && drawKey(baseline) !== drawKey(state);
  const locked = state.draft.status !== 'lobby';
  const blocked = locked || stale || pending || saving || recovery.uncertain;
  const issue = bracketOrderIssue(baseline, order);
  const teams = new Map(baseline.teams.map(team => [team.id, team]));
  const codes = bracketCodes(playoffBracket(baseline));
  const options = selected === null ? null : swapOptions(baseline, order, selected);

  function update(plans: string[][], message: string) {
    setHistory(plans);
    setSelected(null);
    setNotice(message);
    setError('');
  }
  function choose(slot: number) {
    if (blocked) return;
    if (selected === null || selected === slot) {
      setSelected(selected === null ? slot : null);
      setNotice('');
    } else if (options && !options[slot].issue) {
      update([...history, options[slot].teamIds],
        'Swapped ' + codes.get(order[selected]) + ' and ' + codes.get(order[slot]) + '.');
    }
  }
  function dismiss() {
    if (saving) return;
    if (dirty && !locked) setDiscard(!discard);
    else close();
  }
  async function save() {
    if (blocked || issue || !dirty || selected !== null) return;
    setSaving(true);
    setError('');
    try {
      await send({ type: 'bracket.set', teamIds: order }, state.revision);
      notify(title + ' saved for everyone.');
      close();
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : 'Could not save matchups. Try again.');
    }
  }
  function teamButton(slot: number) {
    const team = teams.get(order[slot])!;
    const reason = options?.[slot].issue;
    return <button type="button" data-slot={slot + 1} disabled={blocked || !!reason}
      aria-pressed={selected === slot} data-moved={order[slot] !== history[0][slot]}
      aria-label={'Matchup ' + (Math.floor(slot / 2) + 1) + ' · ' + codes.get(team.id) + ' · ' + team.name + (reason ? '. ' + reason : '')}
      title={reason || team.name} onClick={() => choose(slot)}>
      <b>{codes.get(team.id)}</b><span>{teamMarker(team).name}</span>
    </button>;
  }

  return <Modal title={title} className="bracket-editor" onClose={dismiss}>
    {discard ? <div className="be-discard">
      <h3>Discard your matchup changes?</h3>
      <div className="modal-actions">
        <Button autoFocus onClick={() => setDiscard(false)}>Keep editing</Button>
        <Button variant="danger" onClick={close}>Discard changes</Button>
      </div>
    </div> : <>
      <div className="be-tools">
        <strong>{custom ? 'Custom' : 'Balanced'}</strong>
        <Button variant="quiet" disabled={history.length === 1 || blocked}
          onClick={() => update(history.slice(0, -1), 'Last change undone.')}>
          <Undo2 size={15} aria-hidden />Undo
        </Button>
        <Button variant="quiet" disabled={!custom || blocked}
          onClick={() => update([...history, balanced], 'Balanced matchups restored.')}>Reset to balanced</Button>
      </div>
      <div className="be-hint" data-picking={selected !== null}>
        <ArrowLeftRight aria-hidden size={18} />
        <div role="status">
          {selected !== null ? <><strong>Swap {codes.get(order[selected])} with another team.</strong>
            <span>{options?.some(o => o.issue) ? 'Dimmed swaps would pair teams with the same manager.' : 'Choose any other spot in the bracket.'}</span></>
            : <><strong>{notice || 'Select two teams to swap their spots.'}</strong>
              <span>{state.liveWeek ? 'Each team plays one Week 16 matchup.' : 'Winners in each section meet in the next round.'}</span></>}
        </div>
        {selected !== null && <Button variant="quiet" onClick={() => setSelected(null)}>Clear</Button>}
      </div>
      <div className="be-grid" data-picking={selected !== null}>
        {bracketSections.slice(0, 4).map((section, i) => <section key={section} aria-label={'Section ' + section}>
          <h3>Section {section}<span>Matchups {i * 2 + 1}–{i * 2 + 2}</span></h3>
          {[0, 2].map(offset => <div className="be-pair" key={offset}>
            {teamButton(i * 4 + offset)}<span>vs</span>{teamButton(i * 4 + offset + 1)}
          </div>)}
        </section>)}
      </div>
      {locked ? <p role="alert" className="be-warning">The draft started. Matchups are locked.</p>
        : stale ? <div role="alert" className="be-warning">
          <span>Teams or matchups changed. Reload to replace your edits with the saved bracket.</span>
          <Button onClick={() => {
            setBaseline(state);
            update([openingOrder(state)], 'Latest matchups loaded.');
          }}>Reload saved</Button>
        </div>
        : (issue || error) && <p role="alert" className="be-warning">{issue || error}</p>}
      <div className="modal-actions">
        <Button disabled={saving} onClick={dismiss}>{locked ? 'Close' : 'Cancel'}</Button>
        <Button variant="primary" disabled={!writable || blocked || !!issue || !dirty || selected !== null}
          onClick={save}>{saving ? 'Saving…' : 'Save matchups'}</Button>
      </div>
    </>}
  </Modal>;
}
