import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, Eye, RotateCcw, UserRoundPlus } from 'lucide-react';
import { benchSpots, draftLayout, draftOrderIssue, draftScheduleCutoff, fixtureSeats, maxBenchSpots, type LeagueState, type ManagerCount } from '@howieszn/domain';
import { Button, Modal, RecoveryContext } from './controls';
import { ScheduleEditor, useDraftNow } from './DraftTime';
import { draftFields, localDraftTime, readDraftTime } from './draftTimeModel';
import type { ProposedPractice } from './practiceOrder';
import { SetupRound } from './SetupRound';
import { withoutDuplicateOffRules } from './scoringOverrides';
import { SetupScoring, scoringIssue } from './SetupScoring';
import { clockText, LeagueIdentity, ManagersStep, Review, rosterMode, RosterStep, STEPS, TimingStep, type Configuration } from './SetupSteps';
import './setup.css';

interface Props {
  state: LeagueState;
  commissioner: boolean;
  writable: boolean;
  pending: boolean;
  active: boolean;
  setupPage?: 'setup/rosters' | 'setup/order' | 'setup/timing' | 'setup/scoring';
  serverOffsetMs: number;
  openTools: () => void;
  onInvite: () => void;
  onPractice: (plan: ProposedPractice) => void;
  send: (command: Configuration, revision: number) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  navigate: (view: 'home' | 'draft') => void;
}

function readConfiguration(state: LeagueState): Configuration {
  return {
    type: 'league.configure', name: state.name, managerCount: state.managers.length as ManagerCount,
    draftOrder: state.draft.order, seconds: state.draft.clock?.seconds ?? 0,
    rules: { ...state.rules, draftStyle: state.rules.draftStyle ?? 'snake', draftAt: state.rules.draftAt ?? null, draftDestination: state.rules.draftDestination ?? 'team', benchSpots: benchSpots(state.rules),
      scoring: withoutDuplicateOffRules(state.rules.scoring) },
  };
}

// A PostgreSQL snapshot can return the same scoring rules in a different key order.
function fingerprint(config: Configuration) {
  return JSON.stringify(config, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    : value);
}

const last = STEPS.length - 1;
const shortTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function Setup({ state, openTools, commissioner, writable, pending, active, setupPage, serverOffsetMs = 0, onInvite, onPractice, send, onDirty, navigate }: Props) {
  const saved = useMemo(() => readConfiguration(state), [state]);
  const [base, setBase] = useState(saved);
  const [draft, setDraft] = useState(saved);
  const [fields, setFields] = useState(() => draftFields(saved.rules.draftAt));
  const cutoff = state.phase === 'setup' ? draftScheduleCutoff(state) : null;
  const now = useDraftNow(active ? Date.parse(fields.date + 'T' + fields.time) || null : null, serverOffsetMs, active ? cutoff : null);
  const deadline = cutoff === null ? undefined : now >= cutoff ? 'Draft closed at kickoff' : 'Draft before ' + localDraftTime(cutoff);
  const timing = readDraftTime(fields, base.rules.draftAt, now, cutoff, state.liveWeek);
  // Keep intentional opt-outs in the draft if the commissioner briefly toggles
  // Base off and back on. Review and save only the effective settings.
  const value = useMemo(() => {
    const rules = { ...draft.rules, draftAt: timing.at, scoring: withoutDuplicateOffRules(draft.rules.scoring) };
    // Keep the shared bench deadline in the editor in case the commissioner switches back.
    if (rules.benchAllocation === 'team') {
      rules.assignmentLock = rules.draftDestination === 'pool' ? 'round-start' : base.rules.assignmentLock;
    }
    return { ...draft, rules };
  }, [draft, base.rules.assignmentLock, timing.at]);
  const [numeric, setNumeric] = useState<Record<string, string>>({});
  const orders = useRef(new Map<ManagerCount, string[]>());
  const [editorRevision, setEditorRevision] = useState(0);
  const linkedStep = setupPage === 'setup/rosters' ? 1 : setupPage === 'setup/order' ? 2 : setupPage === 'setup/timing' ? 3 : setupPage === 'setup/scoring' ? 4 : undefined;
  const [step, setStep] = useState(linkedStep ?? 0);
  const [trial, setTrial] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState('');
  const recovery = useContext(RecoveryContext);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(0);
  const saving = useRef(false);
  const awaitingReceipt = useRef(false);
  const live = commissioner && state.phase === 'setup' && state.draft.status === 'lobby';
  const seating = useMemo(() => {
    const { teams, managers } = value.managerCount === state.managers.length ? state : fixtureSeats(value.managerCount);
    return { teams, managers, order: value.draftOrder };
  }, [value.managerCount, value.draftOrder, state.teams, state.managers]);
  const orderError = draftOrderIssue(seating.order, seating.teams, seating.managers);
  const layout = draftLayout({ ...seating, rules: value.rules, draft: { order: seating.order } });
  const spots = benchSpots(value.rules);
  const limit = maxBenchSpots(state.players);
  const invalidBench = spots > limit;
  const invalidName = !value.name.trim();
  const scoreError = scoringIssue(value.rules, numeric);
  const currentKey = useMemo(() => fingerprint(value), [value]);
  const baseKey = useMemo(() => fingerprint(base), [base]);
  const savedKey = useMemo(() => fingerprint(saved), [saved]);
  const dirty = !!scoreError || !!timing.issue || currentKey !== baseKey;
  const isPrivate = trial || (!live && dirty);
  const conflict = !isPrivate && dirty && savedKey !== baseKey && currentKey !== savedKey;
  const blocked = !isPrivate && (pending || recovery.uncertain);
  const mode = rosterMode(value.rules);
  const pooled = mode.id === 'pool';
  const queueChange = value.managerCount < 16 && pooled !== (base.rules.draftDestination === 'pool');
  const changes = [
    value.name.trim() !== base.name && 'name',
    value.managerCount !== base.managerCount && 'managers',
    value.draftOrder.some((id, i) => id !== base.draftOrder[i]) && 'draft order',
    value.rules.draftStyle !== base.rules.draftStyle && 'draft format',
    value.rules.draftAt !== base.rules.draftAt && 'draft time',
    value.seconds !== base.seconds && 'pick clock',
    mode.id !== rosterMode(base.rules).id && 'game mode',
    spots !== benchSpots(base.rules) && 'bench spots',
    value.rules.benchAllocation === 'manager' && value.rules.assignmentLock !== base.rules.assignmentLock && 'assignment deadline',
    value.rules.correctionWindowHours !== base.rules.correctionWindowHours && 'correction window',
    (value.rules.fractionalYardage !== base.rules.fractionalYardage || JSON.stringify(value.rules.scoring) !== JSON.stringify(base.rules.scoring)) && 'scoring',
  ].filter(Boolean);
  const stepNotes = [
    value.name.trim() || 'League name',
    (mode.id === 'manager' ? 'Shared bench' : mode.label) + ' · ' + spots + (spots === 1 ? ' spot' : ' spots'),
    (layout.style === 'linear' ? 'Linear' : 'Snake') + ' · ' + value.managerCount + ' managers',
    timing.issue ? 'Check draft time' : timing.at ? shortTime.format(timing.at) : clockText(value.seconds),
    (value.rules.scoring.base.receptions.enabled ? value.rules.scoring.base.receptions.value + ' PPR' : 'Non-PPR')
      + (state.liveWeek ? ' · Ties stand' : ' · ' + value.rules.correctionWindowHours + 'h corrections'),
    'Sample matchup',
    changes.length ? changes.length + (changes.length === 1 ? ' change' : ' changes') : 'League summary',
  ];

  function reset(config: Configuration) {
    orders.current.clear();
    setEditorRevision(i => i + 1);
    setBase(config);
    setDraft(config);
    setFields(draftFields(config.rules.draftAt));
    setNumeric({});
    setError('');
    setDiscard(false);
    setConfirmed(false);
  }
  // A direct link opens the editor privately if the league has already started.
  useEffect(() => {
    if (linkedStep !== undefined) {
      setStep(linkedStep);
      if (commissioner && !live) setTrial(true);
    }
  }, [linkedStep]);
  useEffect(() => {
    if (!isPrivate && !dirty && baseKey !== savedKey) reset(saved);
  }, [saved, baseKey, savedKey, isPrivate, dirty]);
  useEffect(() => {
    if (awaitingReceipt.current && recovery.confirmed) {
      awaitingReceipt.current = false;
      setError('');
      if (fingerprint({ ...value, name: value.name.trim() }) === savedKey) {
        reset(saved);
        setConfirmed(true);
      }
    }
  }, [recovery.confirmed]);
  useEffect(() => {
    onDirty(live && !trial && dirty);
    if (!live || trial || !dirty) return;
    function prompt(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener('beforeunload', prompt);
    return () => window.removeEventListener('beforeunload', prompt);
  }, [live, trial, dirty, onDirty]);
  useEffect(() => {
    if (active && previousStep.current !== step) heading.current?.focus({ preventScroll: true });
    previousStep.current = step;
  }, [step, active]);
  function top() { window.scrollTo({ top: 0, behavior: 'instant' }); }
  function change(patch: Partial<Configuration>) {
    setDraft(current => ({ ...current, ...patch }));
    setError('');
    setConfirmed(false);
  }
  function changeCount(managerCount: ManagerCount) {
    orders.current.set(value.managerCount, value.draftOrder);
    const draftOrder = orders.current.get(managerCount) ??
      (managerCount === base.managerCount ? base.draftOrder : fixtureSeats(managerCount).draft.order);
    change({ managerCount, draftOrder });
  }
  function go(next: number) {
    setError('');
    if (next > 0 && invalidName) {
      setStep(0);
      setError('Enter a league name to continue.');
    } else if (next > 1 && invalidBench) {
      setStep(1);
    } else if (next > 2 && orderError) {
      setStep(2);
      setError(orderError);
    } else if (next > 3 && timing.issue) {
      setStep(3);
    } else if (next > 4 && scoreError) {
      setStep(4);
      setError(scoreError);
    } else setStep(next);
    top();
  }
  function endTrial() {
    reset(saved);
    setStep(0);
    setTrial(false);
    top();
  }
  async function save() {
    if (saving.current || isPrivate || !live || !dirty || !writable || conflict || invalidName || invalidBench || orderError || scoreError) return;
    if (readDraftTime(fields, base.rules.draftAt, Date.now() + serverOffsetMs, cutoff, state.liveWeek).issue) return go(3);
    const command = { ...value, name: value.name.trim() };
    saving.current = true;
    awaitingReceipt.current = false;
    setError('');
    try {
      await send(command, state.revision);
      reset(command);
      setConfirmed(true);
    } catch (reason) {
      awaitingReceipt.current = reason instanceof Error && 'code' in reason && reason.code === 'UNCERTAIN_DELIVERY';
      setError(reason instanceof Error ? reason.message : 'Couldn’t save your setup. Your changes are still here.');
    } finally {
      saving.current = false;
      top();
    }
  }

  if (!commissioner || (!live && !isPrivate)) return <section className="su-readonly panel">
    <div className="eyebrow">{state.phase === 'setup' ? 'Before the draft' : 'Rules in use'}</div>
    <h1>League rules</h1>
    {commissioner && <div className="su-info">
      <p>The draft has started, so these settings are locked. You can try a different setup without changing the league.</p>
      <Button onClick={openTools}>Commissioner tools</Button>{' '}
      <Button onClick={() => { reset(saved); setTrial(true); setStep(0); top(); }}>Try setup privately</Button>
    </div>}
    <Review liveWeek={state.liveWeek} rehearsal={state.rehearsal} value={saved} seating={{ teams: state.teams, managers: state.managers, order: state.draft.order }} layout={draftLayout(state)} complete={state.draft.status === 'complete'} />
  </section>;

  return <div className="su-layout">
    <aside className="su-navigation">
      <div className="eyebrow">{isPrivate ? 'Private preview' : 'Commissioner'}</div>
      <h2>League setup</h2>
      <nav aria-label="Setup steps">
        {STEPS.map((label, index) => <button key={label} type="button" aria-current={step === index ? 'step' : undefined}
          aria-label={label} aria-description={stepNotes[index]} disabled={blocked} onClick={() => go(index)}>
          <span className="su-step-index" aria-hidden="true">{index + 1}</span>
          <span className="su-step-name">{label}<small>{stepNotes[index]}</small></span>
          {step === index && <ChevronRight size={16} aria-hidden="true" />}
        </button>)}
      </nav>
      <div className="su-mobile-step">
        <strong>{isPrivate ? 'Private preview' : 'League setup'}</strong>
        <label htmlFor="setup-step">
          Step {step + 1} of {STEPS.length} <ChevronDown size={16} aria-hidden="true" />
          <select id="setup-step" value={step} disabled={blocked} onChange={e => go(Number(e.target.value))}>
            {STEPS.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className="su-progress" aria-hidden="true">{STEPS.map((name, i) => <i key={name} className={step >= i ? 'filled' : ''} />)}</div>
    </aside>
    <section className="su-body panel" data-step={step + 1}>
      <div className="su-main">
        <div className="su-top">
          <div>
            <div className="eyebrow">Step {step + 1} of {STEPS.length}</div>
            <h1 ref={heading} tabIndex={-1}>{STEPS[step]}</h1>
          </div>
          {isPrivate ? <button type="button" className="link-button" onClick={endTrial}><Eye aria-hidden="true" size={15} />Exit preview</button> :
            dirty ? <button type="button" className="link-button" disabled={blocked} onClick={() => setDiscard(true)}><RotateCcw aria-hidden="true" size={15} />Discard changes</button> :
            <span><Check aria-hidden="true" size={16} /> Saved</span>}
        </div>
        {isPrivate && <p className="su-warning">Your league is locked. Preview changes last until you exit.</p>}
        {state.draft.status === 'running' && state.draft.clock && <p className="su-warning" role="status">
          The draft clock is running. <button type="button" className="link-button" onClick={() => navigate('draft')}>Return to draft</button>
        </p>}
        {conflict && <div className="su-warning" role="alert">
          Another session changed the saved settings. Your edits are still here. Load the latest setup before editing again.{' '}
          <button type="button" className="link-button" onClick={() => reset(saved)}>Load latest setup</button>
        </div>}
        {error && !recovery.uncertain && <p className="su-warning" role="alert">{error}</p>}
        {timing.issue && step > 3 && <p className="su-warning" role="alert">
          {timing.issue}{' '}<button type="button" className="link-button" onClick={() => go(3)}>Edit draft time</button>
        </p>}
        {invalidBench && <p className="su-warning" role="alert">
          The player pool changed. Reduce bench spots to {limit} or fewer per team.{' '}
          {step !== 1 && <button type="button" className="link-button" onClick={() => go(1)}>Edit bench size</button>}
        </p>}
        {confirmed && step === last && <div className="su-info" role="status">
          <strong>League setup saved.</strong> Invite managers from <button className="link-button" onClick={() => navigate('home')}>League home</button> or open{' '}
          <button className="link-button" onClick={openTools}>Commissioner tools</button> to {state.nfl ? 'refresh playoff teams and ' : ''}edit matchups.
        </div>}
        <fieldset className="su-content" disabled={blocked}>
          {step === 0 && <form onSubmit={event => { event.preventDefault(); go(1); }}>
            <LeagueIdentity liveWeek={state.liveWeek} deadline={deadline} name={value.name} shared={draft.rules.benchAllocation === 'manager'} onChange={name => change({ name })}>
              {!state.fixture && !isPrivate && !dirty && <div className="su-invite">
                <div><b>{value.managerCount} managers</b><span>{value.seconds ? value.seconds + 's per pick' : 'No pick clock'}</span></div>
                <Button onClick={onInvite}><UserRoundPlus size={16} aria-hidden="true" />Invite managers</Button>
              </div>}
            </LeagueIdentity>
          </form>}
          {step === 1 && <RosterStep liveWeek={state.liveWeek} count={value.managerCount} rules={draft.rules} layout={layout} limit={limit} onChange={rules => change({ rules })} />}
          {step === 2 && <ManagersStep rules={value.rules} layout={layout} fixed={!state.fixture && !isPrivate} onPractice={onPractice} editorRevision={editorRevision} count={value.managerCount}
            onStyle={draftStyle => change({ rules: { ...draft.rules, draftStyle } })}
            savedCount={saved.managerCount} active={active} privateRun={isPrivate} onChange={changeCount}
            seating={seating} onOrder={draftOrder => change({ draftOrder })} />}
          {step === 3 && <>
            <ScheduleEditor liveWeek={state.liveWeek} fields={fields} at={timing.at} issue={timing.issue} cutoff={cutoff} now={now}
              onChange={next => { setFields(next); setError(''); setConfirmed(false); }} />
            <TimingStep liveWeek={state.liveWeek} rehearsal={state.rehearsal} value={draft} change={change} />
          </>}
          {step === 4 && <SetupScoring liveWeek={state.liveWeek} rules={value.rules} draftRules={draft.rules} onChange={rules => change({ rules })} numeric={numeric}
            setNumeric={update => { setNumeric(update); setError(''); }} disabled={blocked} />}
          {step === 5 && <SetupRound liveWeek={state.liveWeek} draftOrder={value.draftOrder} managerCount={value.managerCount} rules={value.rules} />}
          {step === last && <>
            {changes.length > 0 && <p className="su-diff">Changed settings · {changes.join(', ')}</p>}
            {queueChange && !isPrivate && <p className="su-note">{pooled
              ? 'Saving combines each manager’s queues in team number order and removes duplicates.'
              : 'Saving copies each manager’s draft queue to each of their teams.'}</p>}
            <Review liveWeek={state.liveWeek} rehearsal={state.rehearsal} value={value} seating={seating} layout={layout} edit={go} />
            {!isPrivate && dirty && <p className="su-note">Saving updates the league for everyone. Invitations and the draft start are separate actions.</p>}
          </>}
        </fieldset>
      </div>
      <div className="su-actions">
        {step ? <Button disabled={blocked} onClick={() => go(step - 1)}><ArrowLeft size={16} aria-hidden="true" />Back</Button> : <span>16 teams · {state.liveWeek ? '1 round' : '4 rounds'}</span>}
        {(step === 1 || step === 2 || step === 3) && dirty && <button type="button" className="link-button" disabled={blocked} onClick={() => go(last)}>Review</button>}
        {step < last ? <Button variant="primary" disabled={blocked} onClick={() => go(step + 1)}>Continue <ArrowRight size={16} aria-hidden="true" /></Button>
          : isPrivate ? <Button variant="primary" onClick={endTrial}>Finish preview</Button>
          : dirty ? <Button variant="primary" disabled={!writable || conflict || blocked || invalidBench || !!orderError || !!timing.issue} onClick={() => void save()}>{pending ? 'Saving…' : 'Save setup'}</Button>
          : !state.fixture ? <Button variant="primary" onClick={onInvite}>Invite managers</Button>
          : <Button variant="primary" onClick={() => navigate('draft')}>Open draft room</Button>}
      </div>
    </section>
    {discard && <Modal title="Discard setup changes?" onClose={() => setDiscard(false)}>
      <div className="modal-body">This restores the latest saved settings for {saved.name}.</div>
      <div className="modal-actions">
        <Button onClick={() => setDiscard(false)}>Keep editing</Button>
        <Button variant="danger" onClick={() => reset(saved)}>Discard changes</Button>
      </div>
    </Modal>}
  </div>;
}
