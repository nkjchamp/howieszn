import { useEffect, useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, LockKeyhole, PencilLine, Timer } from 'lucide-react';
import { DRAFT_CLOCK_SECONDS, type Command, type LeagueRules, type ManagerCount } from '@howieszn/domain';
import { DraftOrderEditor, DraftOrderSummary } from './DraftOrder';
import type { ProposedPractice } from './practiceOrder';
import type { Seating } from './draftOrderModel';
import { ScoringReview } from './SetupScoring';

export type Configuration = Extract<Command, { type: 'league.configure' }> & { draftOrder: string[] };
export const STEPS = ['League details', 'Rosters & Draft', 'Managers', 'Timing', 'Scoring & Ties', 'See a round', 'Review'];
export const clockText = (seconds: number) => seconds ? seconds + ' seconds per pick' : 'No pick clock';
export const allocation = (count: number) => (16 / count) + (count === 16 ? ' team' : ' teams') + ' and ' + (96 / count) + ' picks each';
const seats = [2, 4, 8, 16] as const;
const slots = [
  ['SFLEX', 'QB, RB, WR or TE'], ['WR', 'Wide receiver'], ['RB', 'Running back'],
  ['TE', 'Tight end'], ['DEF/K', 'Defense or kicker'], ['FLEX', 'RB, WR or TE'],
];

function Trophy() {
  const id = useId();
  return <svg className="su-trophy" aria-hidden="true" viewBox="0 0 208 166" fill="none">
    <defs>
      <linearGradient id={id} x1="0" y1="0.3" x2="0.95" y2="0.4">
        <stop stopColor="#87b2a3"/><stop offset=".36" stopColor="#fff"/><stop offset=".54" stopColor="#e8fcf1"/>
        <stop offset=".55" stopColor="#73978b"/><stop offset=".88" stopColor="#c5e6db"/><stop offset="1" stopColor="#83968f"/>
      </linearGradient>
    </defs>
    {[false, true].map(flip => <g key={String(flip)} transform={flip ? 'translate(208 0) scale(-1 1)' : ''}>
      <g stroke="#ffffff" strokeOpacity=".25" strokeWidth="1.3">
        {[20, 56, 92, 128].map(y => <path key={y} d={`M4 ${y}h22v18H4`} />)}
        <path d="M26 29h18v36H26m0 36h18v36H26M44 47h19v72H44"/>
      </g>
      <path d="M4 20h22v9h18v18h19v36h15" stroke="var(--lime)" strokeWidth="1.4" />
      <circle cx="63" cy="83" r="2.4" fill="var(--lime)"/>
    </g>)}
    <ellipse cx="104" cy="144" rx="33" ry="3" fill="#000" opacity=".22"/>
    <path d="M101 54h6l12 80H89z" fill={`url(#${id})`} />
    <path d="M101 60l8 1 1 12-11-3z" fill="#142b27" opacity=".3"/>
    <path d="M87 133h34l3 10H84z" fill={`url(#${id})`} />
    <path d="M88 134h32" stroke="white"/>
    <g transform="translate(104 43) rotate(-34)">
      <path d="M-39 0Q0-45 39 0Q0 45-39 0Z" fill={`url(#${id})`} />
      <path d="M-39 0Q0 45 39 0Q8 19-39 0" fill="#446c60" opacity=".52"/>
      <path d="M-39 0Q0-45 39 0Q0-32-39 0" fill="white" opacity=".74"/>
      <path d="M-39 0Q0 -11 39 0" stroke="#57736b"/>
      <path d="M-12-8v6m4-7v6m4-6v6m4-6v6m4-6v6m4-6v6m4-5v6" stroke="#426658" strokeWidth="1.25"/>
    </g>
    <path d="m131 12 1.8 7.2 7.2 1.8-7.2 1.8L131 30l-1.8-7.2L122 21l7.2-1.8Z" fill="var(--lime)"/>
  </svg>;
}

export function LeagueIdentity({ name, shared, onChange, children }: {
  name: string; shared: boolean; onChange: (name: string) => void; children?: ReactNode;
}) {
  return <div className="su-identity">
    <label htmlFor="league-name">League name</label>
    <input id="league-name" className="hz-input" value={name} maxLength={80} placeholder="Name your league" autoComplete="off"
      onChange={event => onChange(event.target.value)} aria-invalid={!name.trim()} />
    {children}
    <div className="su-format">
      <div>
        <div className="eyebrow">NFL playoffs</div>
        <h2>Playoff absorption</h2>
        <p>{shared ? 'Win a matchup to add the losing team’s starters to your shared bench.' :
          'Win a matchup, inherit the losing roster and set your next lineup.'}</p>
      </div>
      <Trophy />
      <ol aria-label="Teams remaining by round">{['Wild Card', 'Divisional', 'Conference', 'Super Bowl', 'Champion'].map((label, i) =>
        <li key={label}><strong>{16 >> i}</strong><span>{label}</span>{i < 4 && <ChevronRight size={14} aria-hidden="true" />}</li>)}</ol>
    </div>
  </div>;
}

const modes = [
  { id: 'team', label: 'Team bench' },
  { id: 'manager', label: 'Shared manager bench' },
  { id: 'pool', label: 'Draft pool' },
] as const;

export function rosterMode(rules: LeagueRules) {
  const selected = rules.draftDestination === 'pool' ? 'pool' : rules.benchAllocation;
  return modes.find(mode => mode.id === selected)!;
}

export function RosterStep({ rules, count, onChange }: {
  rules: LeagueRules; count: ManagerCount; onChange: (value: LeagueRules) => void;
}) {
  const selected = rosterMode(rules).id;
  const descriptions = {
    team: 'Draft by team. The winner inherits the losing roster, bench included.',
    manager: 'Draft by team. Share the losing starters across all your teams after a win.',
    pool: count === 16
      ? 'With one team per manager, all six picks go straight to that team. Each team keeps its own bench.'
      : `Draft ${96 / count} players first. Then build ${16 / count} teams with separate benches.`,
  };
  return <>
    <fieldset className="su-choices su-modes">
      <legend>How will managers build their teams?</legend>
      <div>{modes.map(({ id, label }) => <label key={id}>
        <input className="hz-radio" name="bench" type="radio" value={id} checked={selected === id}
          aria-label={label} aria-describedby={'mode-' + id}
          onChange={() => onChange({ ...rules, draftDestination: id === 'pool' ? 'pool' : 'team',
            benchAllocation: id === 'manager' ? 'manager' : 'team' })} />
        <strong>{label}</strong>
        <span id={'mode-' + id}>{descriptions[id]}</span>
      </label>)}</div>
    </fieldset>
    {selected === 'pool' && count < 16 && <p className="su-split" role="status">
      <LockKeyhole size={16} aria-hidden="true" />
      Each manager can adjust their suggested teams until the first playoff kickoff.
    </p>}
    <details className="su-roster">
      <summary>Six starters per team <ChevronDown size={18} aria-hidden="true" /></summary>
      <div className="su-slots">{slots.map(([label, description]) => <div key={label}><b>{label}</b><span>{description}</span></div>)}</div>
      <p className="su-note">Six snake rounds fill the starting slots. Benches start empty. Only starters score.</p>
    </details>
  </>;
}

interface Access { inviteExpiresAt: number | null; sessionExpiresAt: number | null }
function useSeatCheck(enabled: boolean) {
  const [status, setStatus] = useState<'checking' | 'open' | 'busy' | 'unknown'>('checking');
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    // The server repeats this check under the same lock as invitation writes.
    fetch('/api/managers', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const { access }: { access: Access[] } = await response.json();
        const busy = access.some(row => row.inviteExpiresAt || row.sessionExpiresAt);
        if (!controller.signal.aborted) setStatus(busy ? 'busy' : 'open');
      }).catch(() => { if (!controller.signal.aborted) setStatus('unknown'); });
    return () => controller.abort();
  }, [enabled]);
  return enabled ? status : 'open';
}

export function ManagersStep({ fixed, count, savedCount, pooled, active, privateRun, onChange, seating, onOrder, editorRevision, onPractice }: {
  onPractice: (plan: ProposedPractice) => void;
  pooled: boolean;
  editorRevision: number; seating: Seating; onOrder: (order: string[]) => void;
  fixed?: boolean; count: ManagerCount; savedCount: number; active: boolean; privateRun: boolean; onChange: (count: ManagerCount) => void;
}) {
  const check = useSeatCheck(active && !privateRun && !fixed);
  return <>
    {fixed ? <p className="su-info">The manager count is fixed. Friends can fill open spots with your group link.</p> : <fieldset className="su-choices su-count">
      <legend>How many managers will play?</legend>
      <div>{seats.map(n => <label key={n}>
        <input type="radio" name="count" value={n} aria-label={n + ' managers'} checked={count === n}
          disabled={check === 'busy' && n !== savedCount} onChange={() => onChange(n)} />
        <strong>{n}</strong>
      </label>)}</div>
    </fieldset>}
    <div className="su-share" aria-live="polite">
      <b>{count} managers · 16 teams</b>
      <strong>{allocation(count)}</strong>
    </div>
    <DraftOrderEditor pooled={pooled} onPractice={onPractice} key={count + '-' + editorRevision} seating={seating} onChange={onOrder} />
    {check === 'busy' ? <p className="su-warning" role="status">A manager has an active invitation or session. You can still change the order. To change the manager count, review Manager access on League home.</p> :
      !fixed && !privateRun && <p className="su-info">Save the manager count before inviting people from League home. Active links, sessions and saved queues lock the count. {check === 'unknown' && 'Access will be checked on save.'}</p>}
  </>;
}

export function TimingStep({ value, change }: { value: Configuration; change: (patch: Partial<Configuration>) => void }) {
  const { rules, seconds } = value;
  const pooled = rules.draftDestination === 'pool';
  return <>
    <fieldset className="su-choices su-count su-timer">
      <legend><Timer aria-hidden="true" size={17} />Pick clock</legend>
      <div>{DRAFT_CLOCK_SECONDS.map(n => <label key={n}>
        <input type="radio" name="seconds" aria-label={n ? n + ' seconds' : 'Off'} checked={seconds === n}
          onChange={() => change({ seconds: n })} />
        <strong>{n ? n + 's' : 'Off'}</strong>
      </label>)}</div>
    </fieldset>
    <p className="su-note">{seconds ? (pooled ? 'At zero, we pick the first eligible player in the manager’s queue.' : 'At zero, we pick the first eligible player in the team’s queue.')
      + ' Otherwise we take the highest-ranked eligible player. The clock keeps running with every tab closed.'
      : 'Managers pick at their own pace. You can turn on the clock in the draft lobby or while paused.'}</p>
    <div className="su-rule">
      <h2><LockKeyhole aria-hidden="true" size={17} />Lineup locks</h2>
      {pooled && value.managerCount < 16 && <p><strong>Split the pool before the first playoff kickoff.</strong> Open Teams and choose Arrange teams to adjust the suggested split. After kickoff, each team keeps its roster and bench for the playoffs.</p>}
      <p>Players lock at their own NFL kickoff. Publishing a result locks both lineups.</p>
    </div>
    {rules.benchAllocation === 'manager' ? <fieldset className="su-choices">
      <legend>Assign shared reserves until</legend>
      <div>{(['round-start', 'player-kickoff'] as const).map(lock => <label key={lock}>
        <input className="hz-radio" type="radio" name="deadline" checked={rules.assignmentLock === lock}
          onChange={() => change({ rules: { ...rules, assignmentLock: lock } })} />
        <strong>{lock === 'round-start' ? 'First kickoff of the round' : 'Each player’s kickoff'}</strong>
        <span>{lock === 'round-start' ? 'Decide which teams use reserves before the first game starts.' : 'An unstarted reserve can join a team later in the round.'}</span>
      </label>)}</div>
    </fieldset> : <p className="su-info">Even after Saturday’s kickoff, you can still swap Sunday players on the same team.</p>}
  </>;
}

export function Review({ value, edit, complete, seating }: { seating: Seating; value: Configuration; edit?: (step: number) => void; complete?: boolean }) {
  const { name, rules, managerCount, seconds } = value;
  const pooled = rules.draftDestination === 'pool';
  const shared = rules.benchAllocation === 'manager';
  function row(index: number, title: string, content: ReactNode) {
    return <section>
      <div><h2>{title}</h2>{edit && <button type="button" className="link-button" aria-label={'Edit ' + title} onClick={() => edit(index)}><PencilLine aria-hidden="true" size={14} />Edit</button>}</div>
      {content}
    </section>;
  }
  return <div className="su-review">
    {row(0, name.trim(), <p>Playoff absorption · 16 teams · 4 rounds</p>)}
    {row(1, 'Rosters & Draft', <>
      <p><strong>{rosterMode(rules).label}</strong> · {pooled && managerCount < 16
        ? `One private queue per manager. Split ${96 / managerCount} picks across ${16 / managerCount} teams after the draft.`
        : 'Draft six players per team.'}</p>
      <p>Six snake rounds · SFLEX, WR, RB, TE, DEF/K, FLEX</p>
      <p>{shared ? 'Defeated starters join the winner’s shared manager bench.' : 'The winner inherits the entire losing roster, including its bench.'}</p>
    </>)}
    {row(2, 'Managers', <>
      <p>{managerCount} managers · {allocation(managerCount)}</p>
      <DraftOrderSummary seating={seating} pooled={pooled} />
    </>)}
    {row(3, 'Timing', <>
      <p>{!complete && clockText(seconds) + ' · '}Players lock at their NFL kickoff.</p>
      {pooled && managerCount < 16 && <p>Managers can adjust their suggested teams until the first playoff kickoff.</p>}
      {shared && <p>Shared bench assignment closes at {rules.assignmentLock === 'round-start' ? 'the round’s first kickoff.' : 'each player’s kickoff.'}</p>}
    </>)}
    {row(4, 'Scoring & Ties', <ScoringReview rules={rules} />)}
  </div>;
}
