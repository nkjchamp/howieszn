import { useMemo, useState } from 'react';
import { createSeason, DEFAULT_SEASON_TEAM_COUNT, SEASON_DRAFT_ROUNDS, SEASON_TEAM_COUNTS, SLOTS } from '@howieszn/domain';
import { TeamBadge } from './shared.tsx';
import type { SeasonProps } from './shared.tsx';
import field from './field.svg';

export function Setup({ state, send, pending }: SeasonProps) {
  const [name, setName] = useState(state.name);
  const [teamName, setTeamName] = useState(state.teams[0].name);
  const [teamCount, setTeamCount] = useState<number>(DEFAULT_SEASON_TEAM_COUNT);
  const preview = useMemo(() => createSeason(teamCount), [teamCount]);
  const opponents = preview.schedule.map(week => {
    const pair = week.find(ids => ids.includes('alex'))!;
    return preview.teams.find(team => team.id !== 'alex' && pair.includes(team.id))!;
  });
  const unique = new Set(opponents.map(team => team.id)).size;
  const rematches = opponents.length - unique;

  return <>
    <div className="sz-title">
      <div className="eyebrow">Football / League setup</div>
      <h1>Season-long head-to-head</h1>
    </div>
    <div className="sz-setup">
      <form className="panel" onSubmit={e => { e.preventDefault(); void send({ type: 'start', name, teamName, teamCount }); }}>
        <h2>Set up your league</h2>
        <p>You pick first against {teamCount - 1} computer managers. The snake draft lasts {SEASON_DRAFT_ROUNDS} rounds.</p>
        <fieldset className="sz-size" disabled={pending}>
          <legend>Number of teams</legend>
          <div>{SEASON_TEAM_COUNTS.map(count => <label key={count}>
            <input type="radio" name="teamCount" value={count} checked={count === teamCount} onChange={() => setTeamCount(count)} />
            <span>{count}</span>
          </label>)}</div>
        </fieldset>
        <div className="sz-names">
          <label>League name<input required maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
          <label>Your team<input required maxLength={40} value={teamName} onChange={e => setTeamName(e.target.value)} /></label>
        </div>
        <button className="button primary" disabled={pending || !name.trim() || !teamName.trim()}>
          Start draft <span aria-hidden="true">→</span>
        </button>
      </form>
      <section className="sz-rules">
        <img src={field} alt="" />
        <div>
          <div className="eyebrow">{teamCount} teams &nbsp; / &nbsp; {opponents.length} weeks &nbsp; / &nbsp; Half PPR</div>
          <h2 aria-live="polite">{rematches === 0 ? `${unique} different opponents`
            : `${unique} opponents, ${rematches} ${rematches === 1 ? 'rematch' : 'rematches'}`}</h2>
          <p>Set six starters each week and keep two on the bench. Best record wins. Total points break ties.</p>
          <div className="sz-slots">{SLOTS.map(slot => <span key={slot}>{slot}</span>)}</div>
        </div>
      </section>
    </div>
    <section className="panel sz-opponents">
      <div className="panel-heading"><h2>Your schedule</h2><span className="muted">{teamCount / 2} matchups per week</span></div>
      <ol>{opponents.map((team, i) => <li key={i} data-color={preview.teams.indexOf(team) % 3}>
        <small>Week {i + 1}</small>
        <TeamBadge team={team} />
        <b>{team.name}</b>
      </li>)}</ol>
    </section>
  </>;
}
