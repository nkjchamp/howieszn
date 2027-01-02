import { useEffect, useRef, useState } from 'react';
import {
  SEASON_WEEKS, SLOTS, autoSeasonAsset, eligibleSeasonAssets, randomBracketStart, seasonDraftMemberAt, seasonDraftTurn,
  type DraftAsset, type SeasonDraft, type SeasonDraftPlan, type SeasonDraftCommand, type SampleResult, type SampleRules,
} from '@howieszn/domain';
import { ArrowDown, ArrowUp, Check, ChevronLeft, Clock3, ListPlus, LockKeyhole, Moon, Pause, Play, Search, Shuffle, X } from 'lucide-react';
import { Button, Modal, Panel } from './controls';
import { LeagueTabs } from './LeagueTabs';
import { SampleGames } from './SampleGames';
import { LineupSeason } from './LineupSeason';
import { activeMs, quietEnd, validQuietHours } from '../../../packages/domain/src/draft-time.mjs';
import { draftSettings, initialDraftForm, pickLabel, timingErrors, type DraftForm } from './seasonDraftSettings';
import { DraftReview, DraftTiming, Projection, deadlineLabel } from './SeasonDraftTiming';
import './seasonDraft.css';

type Props = {
  groupName: string;
  season: { id: string; name: string; mode: string; year: number | null; capacity: number; members?: { id: string; name: string }[] };
  draft: SeasonDraft | null;
  plan?: SeasonDraftPlan;
  savedRevision?: number;
  memberId: string | null;
  now: number;
  busy: boolean;
  error: string;
  onCommand: (cmd: SeasonDraftCommand) => void;
  results?: SampleResult[];
  rules?: SampleRules;
  onRecord?: (result: SampleResult, rules: SampleRules) => void;
  solo?: boolean;
  onExit: () => void;
};

const sources = { manual: 'Picked', queue: 'Queue', auto: 'Auto', commissioner: 'Commissioner', random: 'Random' };
const lineupSlots = SLOTS.join(' · ');
const game = (season: Props['season']) => season.mode === 'bracket' ? 'Fantasy Bracket' : 'Season Long';
function clock(ms: number) {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
}
export function SeasonDraftRoom(props: Props) {
  const { season, draft, groupName, error, onRecord, busy } = props;
  const [history, setHistory] = useState(false);
  const [dirty, setDirty] = useState(false);
  const started = !!draft;
  const finished = draft?.status === 'complete';
  const random = draft?.assignment === 'random';
  // Setup and long player lists can leave a phone scrolled past the next turn.
  useEffect(() => { if (started) window.scrollTo(0, 0); }, [started, finished]);
  function confirmChange() {
    return !dirty || window.confirm('Discard the score you edited?');
  }
  return <section className="sd-room">
    <div className="sd-header">
      <p className="eyebrow">{groupName && groupName + ' · '}{game(season)} {season.year}</p>
      <h1>{season.name} <span className="tag">Rehearsal</span></h1>
    </div>
    {error && <div className="inline-error" role="alert">{error}</div>}
    {finished && <div className="sd-bar">
      <Back {...props} onExit={() => { if (!props.solo || confirmChange()) props.onExit(); }} />
      <Button disabled={busy} onClick={() => {
        if (confirmChange()) { setDirty(false); setHistory(!history); }
      }}>{history ? 'View matchups' : random ? 'Assignment recap' : 'Draft recap'}</Button>
    </div>}
    {random && !history && <p className="sd-assigned"><Shuffle size={16} aria-hidden />
      <span>Random assignment · {draft.rounds} {draft.rounds === 1 ? 'slot' : 'slots'} per manager. Original assignments are locked.</span>
    </p>}
    {finished && !history
      ? draft.seasonFormat === 'lineup'
        ? <LineupSeason draft={draft} memberId={props.memberId} busy={busy} solo={!!props.solo} onCommand={props.onCommand} />
        : <SampleGames draft={draft} memberId={props.memberId} results={props.results ?? []}
          rules={props.rules ?? (draft.mode === 'bracket' ? 'spread' : 'outright')} onDirty={setDirty}
          busy={busy} canRecord={!!onRecord} onRecord={(result, rules) => onRecord?.(result, rules)} />
      : draft ? <Board {...props} draft={draft} /> : <Setup key={props.savedRevision ?? 0} {...props} />}
  </section>;
}

function Back({ busy, onExit }: Props) {
  return <Button variant="quiet" disabled={busy} onClick={onExit}><ChevronLeft size={16} />My leagues</Button>;
}

function Setup(props: Props) {
  const { season, onCommand, memberId, now, busy, plan, savedRevision } = props;
  const admin = memberId === null;
  const bracket = season.mode === 'bracket';
  const [tab, setTab] = useState(admin ? 'settings' : 'league');
  const [changes, setChanges] = useState<DraftForm>();
  const form = changes ?? initialDraftForm(bracket, plan);
  const edit = (patch: Partial<DraftForm>) => setChanges({ ...form, ...patch });
  const random = form.method === 'random';
  const lineup = form.method === 'lineup';
  const settings = draftSettings(form, plan);
  const errors = timingErrors(settings, form.schedule, now);
  const picks = bracket ? 64 : season.capacity * (lineup ? 8 : 3);
  const [review, setReview] = useState<{ seats: string[]; revision: number }>();
  const leaving = useRef(false);
  const members = season.members ?? [];
  const full = season.capacity === members.length;
  const slots = 64 / season.capacity;
  const share = slots + (slots === 1 ? ' slot' : ' slots');
  const sameSeats = full && review?.seats.length === members.length && review.seats.every((id, index) => members[index]?.id === id);
  const outdated = form.revision !== (plan?.revision ?? 0);
  const blocked = busy || outdated || (!random && errors.invalid);
  const dirty = !!changes;
  const format = bracket ? random ? 'Random assignment' : 'Draft teams' : lineup ? 'Full lineup' : 'Quick draft';
  const about = bracket ? '64 fictional tournament slots · ' + share + ' each'
    : lineup ? 'Eight players each · Six starters, two reserves' : 'Three players each · Enter team scores manually';
  const canStart = full && !blocked;
  function start() {
    if (!review || !sameSeats || !canStart || review.revision !== form.revision) return;
    const revision = plan ? { planRevision: plan.revision } : {};
    setReview(undefined);
    onCommand(random ? { ...randomBracketStart, ...revision } : {
      type: 'start', ...settings, ...revision, ...(settings.autopick && { confirmAutopick: true }),
    });
  }
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
  return <>
    <Back {...props} onExit={() => {
      if (dirty && !window.confirm('Discard your draft settings?')) return;
      leaving.current = true;
      props.onExit();
    }} />
    {admin && <LeagueTabs active={tab} onSelect={setTab} items={[
      { id: 'league', label: 'League' }, { id: 'settings', label: 'Settings' },
    ]} />}
    <div className="sd-grid">
      {tab === 'league' ? <Panel title={bracket ? 'Tournament' : 'Season'}>
        <div className="panel-body sd-fields">
          {plan || changes ? <>
            <div><h3>{format}{dirty && ' · Unsaved'}</h3><p className="small">{about}</p></div>
            {!random && <>
              <DraftReview settings={settings} picks={picks} />
              {errors.invalid && admin && <p role="alert">Review the draft schedule in Settings.</p>}
            </>}
          </> : <p>{bracket ? 'The commissioner can open a draft or assign ' + share + ' each at random.'
            : 'The commissioner will choose the roster format.'}</p>}
          <p className="small">{full ? 'Everyone has joined.' : 'Waiting for all ' + season.capacity + ' managers.'} The commissioner starts play.</p>
          {admin && <Button onClick={() => setTab('settings')}>Draft settings</Button>}
        </div>
      </Panel> : <form className="sd-setup" onSubmit={e => {
        e.preventDefault();
        if (blocked || errors.past || random || (!changes && plan)) return;
        onCommand({ type: 'plan', revision: form.revision, ...settings });
      }}>
        <Panel title={bracket ? 'Bracket setup' : 'Draft setup'} accessory={<span className="tag">{members.length} of {season.capacity} joined</span>}>
          <div className="panel-body">
            <div className="sd-section">
              <h3>{bracket ? 'Team allocation' : 'Roster format'}</h3>
              <div className="sd-method" role="group" aria-label={bracket ? 'Team allocation' : 'Roster format'}>
                <button type="button" disabled={busy} aria-pressed={form.method === 'draft' || lineup}
                  onClick={() => edit({ method: bracket ? 'draft' : 'lineup' })}>{bracket ? 'Draft teams' : 'Full lineup'}</button>
                <button type="button" disabled={busy} aria-pressed={random || form.method === 'quick'}
                  onClick={() => edit({ method: bracket ? 'random' : 'quick' })}>{bracket ? 'Random assignment' : 'Quick draft'}</button>
              </div>
              {random ? <>
                <div className="sd-deal">
                  <Shuffle size={24} aria-hidden />
                  <div><strong>{share} per manager</strong>
                    <p>All 64 fictional slots are shuffled once. Every manager has the same chance of receiving each team.</p>
                  </div>
                </div>
                <p className="small">Play-in winners keep their slot’s owner. Choose spread or outright scoring before the first final.</p>
              </> : <>
                <p className="small">{about}</p>
                {lineup && <label className="sd-check sd-switch">Immediate free agency
                  <input type="checkbox" role="switch" checked={form.pickups === 'free'} disabled={busy}
                    onChange={e => edit({ pickups: e.target.checked ? 'free' : 'off' })} />
                </label>}
                {lineup && <details><summary>Lineup and schedule</summary><p className="small">{lineupSlots} · Simulate {SEASON_WEEKS} weeks.
                  {form.pickups === 'free' ? ' Managers can add and drop players until the last week locks. Dropped players are immediately available.'
                    : ' Managers can swap starters and reserves only.'} You can change pickup rules in Players.</p></details>}
              </>}
            </div>
            {!random && <DraftTiming form={form} edit={edit} busy={busy} settings={settings} errors={errors} now={now} picks={picks} />}
          </div>
        </Panel>
        <div className="sd-save">
          {outdated ? <div role="alert">Settings changed elsewhere. <Button variant="quiet" disabled={busy}
            onClick={() => setChanges(undefined)}>Load latest settings</Button></div> : <>
            <p className="small" role="status">
              {!dirty && savedRevision === plan?.revision && plan && <strong>Settings saved. </strong>}
              {!full ? 'All ' + season.capacity + ' spots must be filled to start.'
                : random ? 'Assignment locks the draw.' : errors.invalid ? 'Check the draft times.' : settings.autopick ? 'Autopick fills all rosters at once.' : pickLabel(settings)}
            </p>
            <div>
              {!random && <Button type="submit" variant={full ? 'secondary' : 'primary'}
                disabled={blocked || errors.past || (!dirty && !!plan)}>Save settings</Button>}
              <Button variant="primary" disabled={!canStart} onClick={() => setReview({ seats: members.map(m => m.id), revision: form.revision })}>
                {random ? <><Shuffle size={16} />Assign teams</> : 'Review & start'}
              </Button>
            </div>
          </>}
        </div>
      </form>}
      <aside className="sd-plan-aside">
        {tab === 'settings' && !random && <Panel className="sd-plan-review" title="Draft summary"
          accessory={dirty && <span className="tag">Unsaved</span>}>
          <div className="panel-body">
            {errors.invalid ? <p className="small">Check the draft times.</p> : <DraftReview settings={settings} picks={picks} />}
          </div>
        </Panel>}
        <Panel title={random || memberId !== null ? 'Managers' : 'First round'} accessory={<span className="tag">{members.length} of {season.capacity}</span>}>
          {!members.length && <p className="empty-state">Waiting for managers to join.</p>}
          {members.map((m, i) => <div key={m.id} className="sd-row">
            {!random && <span className="sd-rank">{i+1}</span>}<strong>{m.name}</strong>
            {random && <span className="small">{share}</span>}{m.id === memberId && <span className="tag">You</span>}
          </div>)}
        </Panel>
      </aside>
    </div>
    {review && <Modal title={random ? 'Assign teams at random?' : 'Review draft'} className="ld-modal" onClose={() => setReview(undefined)}>
      <div className="modal-body sd-fields">
        <div><h2>{season.name}</h2><p className="small">{format} · {season.capacity} managers</p></div>
        {random ? <p>Assign 64 slots, <b>{share} each</b>. This closes invitations. You can’t redraw or switch to drafting in this rehearsal.</p> : <>
          <DraftReview settings={settings} picks={picks} />
          {!errors.invalid && <Projection start={Math.ceil(now / 60_000) * 60_000} picks={picks} settings={settings} />}
          {settings.scheduledAt != null && settings.scheduledAt > now && <p className="field-warning">You’re starting before the scheduled meeting.</p>}
          <p>{settings.autopick && 'Autopick will draft for everyone immediately. '}Starting locks the order and closes invitations. You can run one draft per rehearsal.</p>
        </>}
        {!sameSeats || outdated || review.revision !== form.revision ? <p role="alert" className="inline-error">Managers or settings changed. Cancel and review them again.</p>
          : !random && errors.invalid && <p role="alert" className="inline-error">Check the deadline before starting.</p>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setReview(undefined)}>Cancel</Button>
        <Button variant="primary" disabled={!canStart || !sameSeats || review.revision !== form.revision} onClick={start}>
          {random ? 'Confirm assignment' : settings.autopick ? 'Confirm autopick' : 'Start draft'}
        </Button>
      </div>
    </Modal>}
  </>;
}

type Review = { revision: number; turn: string; number: number; asset?: DraftAsset };
type Tab = 'Pool' | 'Queue' | 'Picks' | 'Rosters';

function Board(props: Props & { draft: SeasonDraft }) {
  const { draft, season, groupName, memberId, onCommand, busy, now } = props;
  const { picks, members, status, revision, assets, deadline, turnEndsAt } = draft;
  const [tab, setTab] = useState<Tab>('Pool');
  const [search, setSearch] = useState('');
  const [review, setReview] = useState<Review>();
  const admin = memberId === null;
  const paused = status === 'paused';
  const over = status === 'closed' || status === 'complete';
  const random = draft.assignment === 'random';
  const lineup = draft.seasonFormat === 'lineup';
  const late = !over && ((deadline !== null && now >= deadline) || (!paused && turnEndsAt !== null && now >= turnEndsAt));
  const blocked = busy || late;
  const turn = seasonDraftTurn(draft);
  const yours = !!turn && memberId === turn;
  // An older browser may lack a league zone in the server’s time-zone database.
  // Keep the absolute due time and allow picks rather than guessing the pause window.
  const hours = validQuietHours(draft.quietHours) ? draft.quietHours : undefined;
  const showDue = !over && !paused && !late && !!draft.quietHours && !hours && turnEndsAt !== null;
  const left = paused ? draft.remainingMs : turnEndsAt === null || showDue ? null : activeMs(now, turnEndsAt, hours);
  const resumes = over || paused || late ? null : quietEnd(now, hours);
  const name = (id: string | null) => members.find(m => m.id === id)?.name;
  const count = picks.length;
  const total = draft.rounds * members.length;
  const last = picks.at(-1);
  const ranked = new Map(assets.map(a => [a.id, a]));
  const chosen = new Set(picks.map(p => p.assetId));
  const available = assets.filter(a => !chosen.has(a.id));
  const queue = memberId ? draft.queues[memberId] ?? [] : [];
  const eligible = !admin && !over ? eligibleSeasonAssets(draft, memberId) : undefined;
  const auto = !admin && !over ? ranked.get(autoSeasonAsset(draft, memberId) ?? '') : undefined;
  const fromQueue = auto && queue.includes(auto.id);
  const slots = Array.from({ length: over ? 0 : total-count }, (_, i) => seasonDraftMemberAt(draft, count+i));
  const next = memberId && !over ? slots.indexOf(memberId, 1) : -1;
  const needle = search.trim().toLowerCase();
  const positionSearch = lineup && ['qb', 'rb', 'wr', 'te', 'k', 'def'].includes(needle);
  const shown = tab === 'Queue' ? queue.map(id => ranked.get(id)!) : !needle ? available :
    available.filter(a => positionSearch ? a.player?.position.toLowerCase() === needle :
      [a.name, a.detail].join(' ').toLowerCase().includes(needle));
  const valid = review && !over && !paused && !late && turn === review.turn && revision === review.revision &&
    (review.asset ? yours && eligible?.has(review.asset.id) : admin);
  const visible = over && (tab === 'Pool' || tab === 'Queue') ? 'Rosters' : tab;
  const poolLabel = draft.mode === 'bracket' ? 'Teams' : 'Players';
  const views = [
    { id: 'Picks', label: over ? random ? 'Assignments' : 'Picks' : 'League' },
    { id: 'Rosters', label: admin || over ? 'Rosters' : draft.mode === 'bracket' ? 'My teams' : 'Team' },
    ...(over ? [] : [{ id: 'Pool', label: poolLabel }]),
  ];
  const setQueue = (assetIds: string[]) => onCommand({ type: 'queue', revision, assetIds, expectedQueue: queue });
  function move(index: number, delta: number) {
    const updated = queue.slice();
    [updated[index], updated[index+delta]] = [updated[index+delta], updated[index]];
    setQueue(updated);
  }
  function confirm() {
    if (!review || !valid || blocked) return;
    onCommand(review.asset ? { type: 'pick', assetId: review.asset.id, revision: review.revision }
      : { type: 'auto', revision: review.revision });
    setReview(undefined);
  }
  return <>
    {status !== 'complete' && <div className="sd-bar">
      <Back {...props} />
      {admin && !over && <div className="sd-tools">
        <Button disabled={blocked} onClick={() => onCommand({ type: paused ? 'resume' : 'pause', revision })}>
          {paused ? <Play size={15} /> : <Pause size={15} />}{paused ? 'Resume' : 'Pause'}
        </Button>
        {!paused && turn && <Button disabled={blocked} onClick={() => setReview({ turn, revision, number: count+1 })}>Autopick</Button>}
      </div>}
      {!admin && !over && <small className="muted">{next > 0 ? 'Your next pick #' + (count+next+1) : yours ? 'Your final pick' : 'Your picks are in'}</small>}
    </div>}
    <div className="sd-strip">
      <div className="sd-score">
        <div aria-live="polite" aria-atomic="true">
          <div className="eyebrow">{random ? '64 slots · Random assignment' : over ? count + ' of ' + total + ' picks' :
            'Round ' + (Math.floor(count / members.length)+1) + ' of ' + draft.rounds + ' · Pick #' + (count+1)}</div>
          <h2>{random ? 'Original assignments' : over ? (status === 'complete' ? 'Draft complete' : 'Draft closed') :
            late ? 'Updating turn…' : paused ? 'Paused · ' + name(turn) : yours ? 'Your pick' : name(turn) + ' is up'}</h2>
        </div>
        {over ? <Check size={30} /> : <div className="sd-clock" role="timer" aria-label="Pick clock">
          {resumes === null ? <Clock3 size={19} aria-hidden /> : <Moon size={19} aria-hidden />}{showDue ? <span className="sd-due">Pick due {deadlineLabel(turnEndsAt)}</span> : left === null ? 'Untimed' : clock(left)}
        </div>}
      </div>
      <div className="sd-progress"><span style={{ width: (100*count/total) + '%' }} /></div>
      <div className="sd-context">
        <span>{random ? 'Starting teams are locked. See matchups for later transfers.' : last ? <>Last · {name(last.memberId)} took <b>{ranked.get(last.assetId)?.name}</b></> : 'No picks yet'}</span>
        {slots[1] && <span>Next · <b>{name(slots[1])}</b></span>}
      </div>
    </div>
    {resumes !== null && <p className="sd-assigned" role="status">
      <Moon size={17} aria-hidden /><span>Clock paused until <b>{deadlineLabel(resumes)}</b>. You can still pick on your turn.</span>
    </p>}
    {deadline !== null && <p className="small sd-deadline">{draft.autoFinish ? 'Auto-finish' : 'Draft deadline'} · {deadlineLabel(deadline)}</p>}
    <div className="sd-grid">
      <Panel className="sd-work">
        <LeagueTabs items={views} active={visible === 'Queue' ? 'Pool' : visible}
          onSelect={id => setTab(id as Tab)} />
        {!admin && (visible === 'Pool' || visible === 'Queue') &&
          <div className="sd-method" role="group" aria-label="Draft pool">
            <button type="button" aria-pressed={visible === 'Pool'} onClick={() => setTab('Pool')}>Available</button>
            <button type="button" aria-pressed={visible === 'Queue'} onClick={() => setTab('Queue')}>Queue {queue.length}</button>
          </div>}
        {visible === 'Pool' && <div className="sd-search">
          <Search size={18} /><input type="search" aria-label="Search draft pool" value={search}
            placeholder={draft.mode === 'bracket' ? 'Search teams or regions' : 'Search players or positions'}
            onChange={e => setSearch(e.target.value)} />
          <span className="small">{shown.length} left</span>
        </div>}
        {visible === 'Pool' && lineup && <p className="sd-help">Starters · {lineupSlots} · 2 reserves</p>}
        {visible === 'Queue' && <div className="sd-help">
          <LockKeyhole size={16} /><span>Only you can see this order. {auto && <>Autopick takes <b>{auto.name}</b> next if available. </>}
            {lineup && 'It skips players who no longer fit your lineup.'}</span>
        </div>}
        <div className="sd-list" key={visible + ':' + needle} tabIndex={0} role="region"
          aria-label={random && visible === 'Picks' ? 'Assignments' : visible}>
          {(visible === 'Pool' || visible === 'Queue') && <>
            {!shown.length && <p className="empty-state">{visible === 'Pool' ? 'No matches. Try a different search.' : 'Add your favorites from the pool.'}</p>}
            {shown.map((asset, index) => {
              const queued = queue.includes(asset.id);
              const unavailable = eligible !== undefined && !eligible.has(asset.id);
              return <div key={asset.id} className="sd-row">
                <span className="sd-rank">{visible === 'Queue' ? index+1 : assets.indexOf(asset)+1}</span>
                <div className="sd-item"><strong>{asset.name}</strong><small>{asset.detail}</small>
                  {unavailable && <small>Doesn’t fit your roster</small>}
                </div>
                {!admin && <div className="sd-actions">
                  {visible === 'Queue' && <>
                    <button type="button" disabled={blocked || !index} aria-label={'Move ' + asset.name + ' up'}
                      onClick={() => move(index,-1)}><ArrowUp size={17} /></button>
                    <button type="button" disabled={blocked || index === queue.length-1} aria-label={'Move ' + asset.name + ' down'}
                      onClick={() => move(index,1)}><ArrowDown size={17} /></button>
                  </>}
                  <button type="button" disabled={blocked || (unavailable && !queued)} aria-label={(queued ? 'Unqueue ' : 'Queue ') + asset.name}
                    aria-pressed={queued} title={queued ? 'Remove from queue' : 'Add to queue'}
                    onClick={() => setQueue(queued ? queue.filter(id => id !== asset.id) : [...queue, asset.id])}>
                    {visible === 'Queue' ? <X size={17}/> : queued ? <Check size={18}/> : <ListPlus size={19}/>}
                  </button>
                  {yours && !paused && turn && <Button disabled={blocked || unavailable} variant="primary" aria-label={'Pick ' + asset.name}
                    onClick={() => setReview({ revision, asset, turn, number: count+1 })}>Pick</Button>}
                </div>}
              </div>;
            })}
          </>}
          {visible === 'Picks' && <>
            {!count && <p className="empty-state">Picks appear here as they’re confirmed.</p>}
            {(random ? picks : picks.slice().reverse()).map((p,i) => <div className="sd-row" key={p.assetId}>
              <span className="sd-rank">#{random ? i+1 : count-i}</span>
              <div className="sd-item"><strong>{ranked.get(p.assetId)?.name}</strong><small>{name(p.memberId)}</small></div>
              <span className="small">{sources[p.source]}</span>
            </div>)}
          </>}
          {visible === 'Rosters' && members.slice().sort((a,b) => Number(b.id === memberId) - Number(a.id === memberId)).map(m => {
            const held = picks.filter(p => p.memberId === m.id);
            return <div className="sd-roster" key={m.id}>
              <div><b>{m.name}{m.id === memberId && ' · You'}</b><span className="small">{held.length} / {draft.rounds}</span></div>
              {held.map(p => <div key={p.assetId}><span>{ranked.get(p.assetId)?.name}</span><small>{ranked.get(p.assetId)?.detail}</small></div>)}
            </div>;
          })}
        </div>
      </Panel>
      <aside>
        {!admin && !over && auto && <Panel className="sd-private">
          <div className="eyebrow"><LockKeyhole size={13} />Your autopick</div>
          <strong>{auto.name}</strong>
          <p className="small">{auto.detail} · {fromQueue ? 'First eligible in your queue' : lineup ? 'Roster fit' : 'Highest available rank'}</p>
        </Panel>}
        {!over && <Panel title="On deck" accessory={<span className="tag">{draft.style === 'snake' ? 'Snake' : 'Linear'}</span>}>
          {slots.slice(0,5).map((id,i) => <div key={count+i} className={'sd-row' + (!i ? ' sd-current' : '')}>
            <span className="sd-rank">#{count+i+1}</span><strong>{name(id)}</strong>{memberId === id && <span className="tag">You</span>}
          </div>)}
        </Panel>}
        {random && <Panel title="Play-in slots">
          <p className="panel-body">A play-in winner takes its reserved place in the bracket with the same manager.</p>
        </Panel>}
        <p className="small">Rehearsal with fictional {draft.mode === 'bracket' ? 'tournament slots' : 'football players'}. {status === 'closed' && 'The deadline passed with spots unfilled.'}</p>
      </aside>
    </div>
    {review && <Modal title={review.asset ? 'Review pick' : 'Review autopick'} onClose={() => setReview(undefined)}>
      <div className="modal-body sd-fields">
        <div>
          <p className="eyebrow">{groupName && groupName + ' · '}{game(season)} {season.year}</p>
          <h2>{season.name}</h2>
        </div>
        <p>Pick #{review.number} for <b>{name(review.turn)}</b></p>
        {review.asset ? <div className="sd-choice"><strong>{review.asset.name}</strong><p>{review.asset.detail}</p></div>
          : <p>Use this manager’s first eligible queued choice or {lineup ? 'an available player who fits the roster' : 'the highest available rank'}.</p>}
        {!valid ? <div role="alert" className="inline-error">This turn changed or expired. Close and review the current pick.</div>
          : showDue ? <span className="small">Pick due {deadlineLabel(turnEndsAt)}</span>
          : left !== null && <span className="small">{resumes !== null ? 'Clock paused · ' : 'Time left · '}{clock(left)}</span>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setReview(undefined)}>Cancel</Button>
        <Button variant="primary" disabled={!valid || blocked} onClick={confirm}>{review.asset ? 'Confirm pick' : 'Confirm autopick'}</Button>
      </div>
    </Modal>}
  </>;
}
