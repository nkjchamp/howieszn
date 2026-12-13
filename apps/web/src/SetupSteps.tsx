import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createFixtureLeague, DRAFT_CLOCK_SECONDS, type Command, type LeagueRules, type ManagerCount } from '@howieszn/domain';
import { ScoringReview } from './SetupScoring';

export type Configuration = Extract<Command, { type: 'league.configure' }>;
export const STEPS = ['Set Up', 'Rosters & Draft', 'Managers', 'Timing', 'Scoring & Ties', 'See a round', 'Review'];
export const clockText = (seconds: number) => seconds ? seconds + ' seconds per pick' : 'No pick clock';
export const allocation = (count: number) => (16 / count) + (count === 16 ? ' team' : ' teams') + ' and ' + (96 / count) + ' picks each';
const seats = [2, 4, 8, 16] as const;
const slots = [
  ['SFLEX', 'QB, RB, WR or TE'], ['WR', 'Wide receiver'], ['RB', 'Running back'],
  ['TE', 'Tight end'], ['DEF/K', 'Defense or kicker'], ['FLEX', 'RB, WR or TE'],
];

export function LeagueIdentity({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  return <div className="su-identity">
    <label htmlFor="league-name">League name</label>
    <input id="league-name" value={name} maxLength={80} placeholder="Name your league" autoComplete="off"
      onChange={event => onChange(event.target.value)} aria-invalid={!name.trim()} />
    <div className="su-format">
      <div>
        <div className="eyebrow">Football · Postseason</div>
        <h2>Playoff absorption</h2>
        <p>Beat a team, inherit its players and set a new lineup for the next round.</p>
      </div>
      <svg className="su-trophy" aria-hidden="true" viewBox="0 0 200 180" fill="none">
        <g stroke="#a5d98e" opacity=".42" strokeWidth="1.5">
          <path d="M-15 20H27V60H-15M27 40H49V134H27M-15 112H27V156H-15M49 87H77"/>
          <path d="M215 20H173V60H215M173 40H151V134H173M215 112H173V156H215M151 87H123"/>
        </g>
        <path d="M62 57H42Q45 97 80 99M138 57H158Q155 97 120 99" stroke="#b7da8b" strokeWidth="7"/>
        <path d="M59 47H141Q141 102 108 109L106 126H119L124 136H76L81 126H94L92 109Q59 102 59 47Z" fill="#def3b9"/>
        <path d="M135 47Q132 94 105 107L103 126H113L117 136H124L119 126H106L108 109Q141 101 141 47Z" fill="#9bc875"/>
        <path d="M60 47H140M73 138H127" stroke="#edffd7" strokeWidth="6" strokeLinecap="round"/>
        <path d="M100 60L105 71L117 72L108 81L110 93L100 87L90 93L92 81L83 72L95 71Z" fill="#245844"/>
        <path d="M130 19V34M123 26H137M61 12V25M54 18H68M153 116V129M147 122H159" stroke="#d9f6ab" strokeWidth="2.2" strokeLinecap="round"/>
      </svg>
      <ol aria-label="Teams remaining by round">{['Wild Card', 'Divisional', 'Conference', 'Super Bowl', 'Champion'].map((label, i) =>
        <li key={label}><strong>{16 >> i}</strong><span>{label}</span></li>)}</ol>
    </div>
  </div>;
}

export function RosterStep({ rules, onChange }: { rules: LeagueRules; onChange: (value: LeagueRules) => void }) {
  return <>
    <p className="su-lead">Draft six starters per team over six snake rounds. Every team has its own picks and starts with an empty bench.</p>
    <div className="su-slots">{slots.map(([label, description]) => <div key={label}><b>{label}</b><span>{description}</span></div>)}</div>
    <fieldset className="su-choices">
      <legend>Where do reserves go?</legend>
      <div>{(['team', 'manager'] as const).map(value => <label key={value}>
        <input name="bench" type="radio" value={value} checked={rules.benchAllocation === value}
          onChange={() => onChange({ ...rules, benchAllocation: value })} />
        <strong>{value === 'team' ? 'Team bench' : 'Shared manager bench'}</strong>
        <span>{value === 'team' ? 'The winning team takes the entire defeated roster, including reserves.'
          : 'Only the defeated starters transfer. They join the winner’s shared bench for use across teams.'}</span>
      </label>)}</div>
    </fieldset>
    <p className="su-note">You can leave a starting slot empty. Only starters earn points.</p>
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

export function ManagersStep({ count, savedCount, active, privateRun, onChange }: {
  count: ManagerCount; savedCount: number; active: boolean; privateRun: boolean; onChange: (count: ManagerCount) => void;
}) {
  const check = useSeatCheck(active && !privateRun);
  const sample = useMemo(() => createFixtureLeague({ managerCount: count, now: 0 }), [count]);
  const [selected, setSelected] = useState(0);
  const current = Math.min(selected, count - 1);
  const manager = sample.managers[current];
  const ownedSeats = sample.teams.map((team, index) => team.managerId === manager.id ? index + 1 : null).filter(Boolean);
  return <>
    <fieldset className="su-choices su-count">
      <legend>How many managers will play?</legend>
      <div>{seats.map(n => <label key={n}>
        <input type="radio" name="count" value={n} aria-label={n + ' managers'} checked={count === n}
          disabled={check === 'busy' && n !== savedCount} onChange={() => { setSelected(0); onChange(n); }} />
        <strong>{n}</strong>
      </label>)}</div>
    </fieldset>
    <div className="su-share" aria-live="polite">
      <b>{count} managers · 16 teams</b>
      <strong>{allocation(count)}</strong>
    </div>
    <label className="su-caption" htmlFor="seat-preview">Preview a manager’s draft seats</label>
    <select id="seat-preview" value={current} onChange={e => setSelected(Number(e.target.value))}>
      {sample.managers.map((person, i) => <option key={person.id} value={i}>{person.name}{i === 0 ? ' · Commissioner' : ''}</option>)}
    </select>
    <ol className="su-seats" aria-label={manager.name + ' has seats ' + ownedSeats.join(', ')}>
      {sample.teams.map((team, i) => <li key={team.id} className={team.managerId === manager.id ? 'selected' : ''}>{i + 1}</li>)}
    </ol>
    <p className="su-note">{manager.name} drafts from {ownedSeats.length > 1 ? 'seats' : 'seat'} {ownedSeats.join(', ')}. The order reverses every round.</p>
    {check === 'busy' ? <p className="su-warning" role="status">A manager has an active invitation or session. Keep {savedCount} managers or review Manager access on League home.</p> :
      !privateRun && <p className="su-info">Save the manager count before inviting people from League home. Active links, sessions and saved queues lock the count. {check === 'unknown' && 'Access will be checked on save.'}</p>}
  </>;
}

export function TimingStep({ value, change }: { value: Configuration; change: (patch: Partial<Configuration>) => void }) {
  const { rules, seconds } = value;
  return <>
    <fieldset className="su-choices su-count su-timer">
      <legend>Pick clock</legend>
      <div>{DRAFT_CLOCK_SECONDS.map(n => <label key={n}>
        <input type="radio" name="seconds" aria-label={n ? n + ' seconds' : 'Off'} checked={seconds === n}
          onChange={() => change({ seconds: n })} />
        <strong>{n ? n + 's' : 'Off'}</strong>
      </label>)}</div>
    </fieldset>
    <p className="su-note">{seconds ? 'At zero, the first eligible queued player joins the team. If none fit, the best eligible rank wins. The clock runs even with every tab closed.'
      : 'Managers pick at their own pace. You can turn on the clock in the draft lobby or while paused.'}</p>
    <div className="su-rule">
      <h2>Lineup locks</h2>
      <p>Each starter locks at their NFL kickoff. You can still swap players whose games haven’t started. Publishing the matchup result locks both lineups.</p>
    </div>
    {rules.benchAllocation === 'manager' ? <fieldset className="su-choices">
      <legend>Assign shared reserves until</legend>
      <div>{(['round-start', 'player-kickoff'] as const).map(lock => <label key={lock}>
        <input type="radio" name="deadline" checked={rules.assignmentLock === lock}
          onChange={() => change({ rules: { ...rules, assignmentLock: lock } })} />
        <strong>{lock === 'round-start' ? 'First kickoff of the round' : 'Each player’s kickoff'}</strong>
        <span>{lock === 'round-start' ? 'Decide which teams use reserves before the first game starts.' : 'An unstarted reserve can join a team later in the round.'}</span>
      </label>)}</div>
    </fieldset> : <p className="su-info">Reserves stay with their team. If a Saturday game starts, Sunday players on that team can still switch slots.</p>}
  </>;
}

export function Review({ value, edit, complete }: { value: Configuration; edit?: (step: number) => void; complete?: boolean }) {
  const { name, rules, managerCount, seconds } = value;
  const shared = rules.benchAllocation === 'manager';
  function row(index: number, title: string, content: ReactNode) {
    return <section>
      <div><h2>{title}</h2>{edit && <button type="button" className="link-button" aria-label={'Edit ' + title} onClick={() => edit(index)}>Edit</button>}</div>
      {content}
    </section>;
  }
  return <div className="su-review">
    {row(0, name.trim(), <p>Playoff absorption · 16 teams · 4 rounds</p>)}
    {row(1, 'Rosters & Draft', <>
      <p>Six snake rounds · SFLEX, WR, RB, TE, DEF/K, FLEX</p>
      <p>{shared ? 'Defeated starters join the winner’s shared manager bench.' : 'The winner inherits the entire losing roster on its own team bench.'}</p>
    </>)}
    {row(2, 'Managers', <p>{managerCount} managers · {allocation(managerCount)}</p>)}
    {row(3, 'Timing', <>
      <p>{!complete && clockText(seconds) + ' · '}Players lock at their NFL kickoff.</p>
      {shared && <p>Shared bench assignment closes at {rules.assignmentLock === 'round-start' ? 'the round’s first kickoff.' : 'each player’s kickoff.'}</p>}
    </>)}
    {row(4, 'Scoring & Ties', <ScoringReview rules={rules} />)}
  </div>;
}
