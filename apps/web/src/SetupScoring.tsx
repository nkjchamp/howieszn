import { useState, type Dispatch, type SetStateAction } from 'react';
import { STAT_DEFINITIONS, type LeagueRules, type Position, type ScoringRule, type StatKey } from '@howieszn/domain';
import { setPositionRule } from './scoringOverrides';
import './setup-scoring.css';

const SCOPES = ['BASE', 'QB', 'RB', 'WR', 'TE', 'K', 'DEF'] as const;
type Scope = 'BASE' | Position;
type Numeric = Record<string, string>;
const GROUPS: { name: string; keys: StatKey[] }[] = [
  { name: 'Passing', keys: ['passingYards', 'passingTouchdowns', 'interceptions'] },
  { name: 'Rushing', keys: ['rushingYards', 'rushingTouchdowns'] },
  { name: 'Receiving', keys: ['receptions', 'receivingYards', 'receivingTouchdowns'] },
  { name: 'Kicking', keys: ['extraPoints', 'fieldGoals'] },
  { name: 'Team Defense', keys: ['sacks', 'defensiveInterceptions', 'defensiveTouchdowns'] },
  { name: 'Team results', keys: ['nflTeamWins'] },
  { name: 'Miscellaneous', keys: ['fumblesLost'] },
];
const STATS = GROUPS.flatMap(group => group.keys);
const LIMIT = 1_000_000;
const weekPolicy = 'Only Week 16 stats count. Results post when all games have final box scores. Ties stand. Stat corrections can change the result.';
const tieRule = 'The team with more starters still in the NFL playoffs wins a tie. If that count is also tied, the commissioner records the winner and a reason.';
const correctionRule = 'Changes update winners automatically until this window closes or the next round kicks off, whichever comes first. Later corrections go to the commissioner.';
const label = (key: StatKey) => STAT_DEFINITIONS[key].label;
const scopeName = (scope: Scope) => scope === 'BASE' ? 'Base' : scope;
const override = (rules: LeagueRules, scope: Scope, key: StatKey) =>
  scope === 'BASE' ? undefined : rules.scoring.positions[scope]?.[key];

function rate(rule: ScoringRule) {
  if (!rule.enabled) return 'Off';
  if (rule.mode === 'yardsPerPoint') return `1 pt per ${rule.value} yd`;
  return `${rule.value} ${Math.abs(rule.value) === 1 ? 'pt' : 'pts'}`;
}

function issueFor(rules: LeagueRules, numeric: Numeric, scope: Scope, key: StatKey) {
  const raw = numeric[`${scope}:${key}`];
  const rule = override(rules, scope, key) ?? rules.scoring.base[key];
  const value = raw === undefined ? rule.value : Number(raw);
  if (raw?.trim() === '' || !Number.isFinite(value)) return 'Enter a number.';
  if (Math.abs(value) > LIMIT) return 'Use a value between −1,000,000 and 1,000,000.';
  if (rule.mode === 'yardsPerPoint' && value <= 0) return 'Use a yardage greater than zero.';
  return null;
}

function windowIssue(rules: LeagueRules, numeric: Numeric) {
  const hours = Number(numeric.correctionWindowHours ?? rules.correctionWindowHours);
  return Number.isInteger(hours) && hours >= 24 && hours <= 48 ? null : 'Set the stat correction window to 24–48 whole hours.';
}

export function scoringIssue(rules: LeagueRules, numeric: Numeric): string | null {
  for (const scope of SCOPES) {
    for (const key of STATS) {
      const error = issueFor(rules, numeric, scope, key);
      if (error) return `${scopeName(scope)} · ${label(key)} — ${error}`;
    }
  }
  return windowIssue(rules, numeric);
}

interface Props {
  liveWeek?: 16;
  rules: LeagueRules;
  draftRules: LeagueRules;
  onChange: (rules: LeagueRules) => void;
  numeric: Numeric;
  setNumeric: Dispatch<SetStateAction<Numeric>>;
  disabled: boolean;
}

export function SetupScoring({ liveWeek, rules, draftRules, onChange, numeric, setNumeric, disabled }: Props) {
  const errors = SCOPES.filter(position => STATS.some(key => issueFor(rules, numeric, position, key)));
  const [scope, setScope] = useState<Scope>(() => errors[0] ?? 'BASE');
  // Keep the native disclosure state stable while a person types. Only
  // choose the initial open groups when mounting (including after Back).
  const [expanded] = useState(() => GROUPS.filter(group => group.name === 'Team results'
    || group.keys.some(key => issueFor(rules, numeric, scope, key))));
  const { base, positions } = rules.scoring;
  const current = (key: StatKey) => override(rules, scope, key) ?? base[key];
  const hoursError = windowIssue(rules, numeric);

  function clearRaw(key: StatKey) {
    setNumeric(previous => {
      const next = { ...previous };
      delete next[`${scope}:${key}`];
      return next;
    });
  }

  function edit(key: StatKey, patch: Partial<ScoringRule>) {
    const updated = { ...current(key), ...patch };
    const scoring = scope === 'BASE'
      ? { base: { ...base, [key]: updated }, positions: draftRules.scoring.positions }
      : setPositionRule(draftRules.scoring, scope, key, updated);
    // A stale draft value must not mask later changes to the inherited rate.
    if (!updated.enabled || (scope !== 'BASE' && !scoring.positions[scope]?.[key])) clearRaw(key);
    onChange({ ...rules, scoring });
  }

  function reset(key: StatKey) {
    if (scope === 'BASE') return;
    clearRaw(key);
    onChange({ ...rules, scoring: setPositionRule(draftRules.scoring, scope, key) });
  }

  function control(key: StatKey) {
    const rule = current(key);
    const rawKey = `${scope}:${key}`;
    const error = issueFor(rules, numeric, scope, key);
    const yards = rule.mode === 'yardsPerPoint';
    const overridden = !!override(rules, scope, key);
    return <div className="setup-stat" key={key}>
      <label>
        <input className="hz-checkbox" id={`enable-${key}`} type="checkbox" checked={rule.enabled} disabled={disabled}
          onChange={event => edit(key, { enabled: event.target.checked })} />
        {label(key)}
      </label>
      <div className="setup-stat-value">
        <input className="hz-input" aria-label={`${scopeName(scope)} ${label(key)} value`} type="number" step="any" max={LIMIT}
          min={yards ? 0 : -LIMIT} disabled={disabled || !rule.enabled} value={numeric[rawKey] ?? rule.value}
          aria-invalid={!!error} aria-describedby={error ? `invalid-${key}` : undefined}
          onChange={event => {
            const raw = event.target.value;
            setNumeric(previous => ({ ...previous, [rawKey]: raw }));
            const issue = issueFor(rules, { [rawKey]: raw }, scope, key);
            // Partial numbers stay in the input until valid, disabled or reset.
            if (!issue) edit(key, { value: Number(raw) });
          }} />
        <span>{yards ? 'yd per point' : 'points'}</span>
      </div>
      {error && <span className="setup-score-error" id={`invalid-${key}`}>{error}</span>}
      {scope !== 'BASE' && <div className="setup-stat-source">
        <span>{overridden ? `${scope} override · Base ${rate(base[key])}` : error ? 'Unsaved edit' : 'Uses base rule'}</span>
        {(overridden || error) && <button type="button" disabled={disabled} onClick={() => reset(key)}>Use base rule</button>}
      </div>}
      {key === 'nflTeamWins' && <p>Only eligible players earn these points when their NFL team wins.</p>}
    </div>;
  }

  return <div className="setup-scoring">
    <label className="setup-fraction">
      <input type="checkbox" className="hz-toggle" disabled={disabled} checked={rules.fractionalYardage}
        onChange={event => onChange({ ...draftRules, fractionalYardage: event.target.checked })} />
      <b>Fractional yardage points</b>
      <span>{rules.fractionalYardage ? 'Every yard counts toward a point.' : 'Only complete yardage increments earn points.'}</span>
    </label>
    <div className="hz-tabs setup-score-tabs" role="group" aria-label="Scoring position">
      {SCOPES.map(position => {
        const name = position === 'BASE' ? 'Base rules' : position;
        const count = position === 'BASE' ? 0 : Object.keys(positions[position] ?? {}).length;
        const invalid = errors.includes(position);
        return <button type="button" className="hz-tab" key={position} aria-pressed={scope === position} onClick={() => setScope(position)}
          aria-label={name} aria-description={invalid ? 'Check values' : count ? `${count} custom ${count === 1 ? 'rule' : 'rules'}` : undefined}>
          {name}{invalid ? <b>!</b> : count > 0 && <span>{count}</span>}
        </button>;
      })}
    </div>
    <p className="setup-score-guide">{scope === 'BASE'
      ? 'These rules apply to all players. Select a position to customize its scoring.'
      : `Changes replace the base rule for ${scope} players, even in a flex slot.`}</p>

    <div className="setup-score-groups">
      {GROUPS.map(group => {
        const { name, keys } = group;
        const invalid = keys.some(key => issueFor(rules, numeric, scope, key));
        const count = keys.filter(key => override(rules, scope, key)).length;
        return <details key={name} open={expanded.includes(group)}>
          <summary>
            <strong>{name}</strong>
            <span className={invalid ? 'invalid' : count ? 'custom' : undefined}>{invalid ? 'Check values' : count ? `${count} custom` : `${keys.filter(key => current(key).enabled).length} of ${keys.length} on`}</span>
          </summary>
          {keys.map(control)}
        </details>;
      })}
    </div>

    <div className="setup-score-policy">
      {liveWeek ? <><h3>Week 16 results</h3><p>{weekPolicy}</p></> : <>
        <h3>First tiebreaker</h3>
        <p>{tieRule}</p>
        <label htmlFor="correction-window">Stat correction window</label>
        <div className="setup-stat-value">
          <input className="hz-input" id="correction-window" type="number" min={24} max={48} step={1} disabled={disabled}
            aria-invalid={!!hoursError} aria-describedby={hoursError ? 'invalid-window' : undefined}
            value={numeric.correctionWindowHours ?? rules.correctionWindowHours}
            onChange={event => {
              const raw = event.target.value;
              setNumeric(previous => ({ ...previous, correctionWindowHours: raw }));
              if (!windowIssue(rules, { correctionWindowHours: raw })) onChange({ ...draftRules, correctionWindowHours: Number(raw) });
            }} />
          <span>hours after the NFL round ends</span>
        </div>
        {hoursError && <span className="setup-score-error" id="invalid-window">{hoursError}</span>}
        <p>{correctionRule}</p>
      </>}
    </div>
  </div>;
}

export function ScoringReview({ liveWeek, rules, draft = false }: { liveWeek?: 16; rules: LeagueRules; draft?: boolean }) {
  const { base } = rules.scoring;
  const changed = STATS.filter(key => {
    const original = STAT_DEFINITIONS[key].rule;
    return base[key].enabled !== original.enabled || (base[key].enabled && base[key].value !== original.value);
  });
  const overrides = SCOPES.flatMap(position => STATS.flatMap(key => {
    const rule = override(rules, position, key);
    return rule ? [{ position, key, rule }] : [];
  }));

  return <div className="setup-score-review">
    <p><strong>Base rules</strong> · {base.receptions.enabled ? rate(base.receptions) + ' per reception' : 'Receptions off'} · {base.passingTouchdowns.enabled ? rate(base.passingTouchdowns) + ' per passing TD' : 'Passing TDs off'}</p>
    <p>{rules.fractionalYardage ? 'Fractional yardage' : 'Whole yardage points'}{!draft && !liveWeek && <> · {rules.correctionWindowHours}h correction window</>}</p>
    {liveWeek && <p>{weekPolicy}</p>}
    {(changed.length > 0 || overrides.length > 0) && <dl>
      {changed.map(key => <div key={key}>
        <dt>Base · {label(key)}</dt><dd>{!draft && <>{rate(STAT_DEFINITIONS[key].rule)} → </>}{rate(base[key])}</dd>
      </div>)}
      {overrides.map(({ position, key, rule }) => <div key={position + key}>
        <dt>{position} · {label(key)}</dt>
        <dd>{draft ? rate(rule) : rate(base[key]) === rate(rule) ? rate(rule) + ' · override' : rate(base[key]) + ' → ' + rate(rule)}</dd>
      </div>)}
    </dl>}
    <details>
      <summary>{draft || liveWeek ? 'All base scoring rules' : 'Full base scoring and tiebreaker'}</summary>
      <dl>
        {STATS.map(key => <div key={key}><dt>{label(key)}</dt><dd>{rate(base[key])}</dd></div>)}
      </dl>
      {!draft && !liveWeek && <><p>{tieRule}</p><p>{correctionRule}</p></>}
    </details>
  </div>;
}
