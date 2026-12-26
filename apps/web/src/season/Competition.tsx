import { useState } from 'react';
import { seasonStandings } from '@howieszn/domain';
import type { SeasonStanding } from '@howieszn/domain';
import { Board } from './Draft.tsx';
import { Lineup } from './Lineup.tsx';
import { Confirm, TeamBadge } from './shared.tsx';
import type { SeasonProps } from './shared.tsx';

const tabs = ['Matchup', 'Schedule', 'Standings', 'Draft board'] as const;
const record = (row: SeasonStanding) => `${row.wins}–${row.losses}–${row.ties}`;

export function Competition(props: SeasonProps) {
  const { state, pending, send } = props;
  const [tab, setTab] = useState<typeof tabs[number]>('Matchup');
  const [week, setWeek] = useState(state.week);
  const [teamId, setTeamId] = useState('alex');
  const [simulate, setSimulate] = useState(false);
  const team = (id: string) => state.teams.find(t => t.id === id)!;
  const standings = seasonStandings(state);
  const records = week === state.week ? standings : seasonStandings({ ...state, results: state.results.slice(0, week) });
  const leaders = standings.filter(row => row.rank === 1);
  const matches = state.schedule[week - 1];
  const pair = matches.find(ids => ids.includes(teamId))!;
  const opponent = pair.find(id => id !== teamId)!;
  const current = teamId === 'alex' && week === state.week;
  const result = state.results[week - 1];
  const outcome = result && (result.totals[teamId] === result.totals[opponent] ? 'Tie'
    : (result.totals[teamId] > result.totals[opponent] ? team(teamId) : team(opponent)).name + ' won');

  function openMatchup(w: number, id = 'alex') {
    setTab('Matchup');
    setTeamId(id);
    setWeek(w);
    window.scrollTo(0, 0);
  }

  function side(id: string) {
    const row = records.find(r => r.teamId === id)!;
    return <div className="sz-side">
      <TeamBadge team={team(id)} />
      <div><h2>{team(id).name}</h2><span>{team(id).manager} · {record(row)}</span></div>
      {result && <strong>{result.totals[id].toFixed(2)}</strong>}
    </div>;
  }

  return <>
    <div className="sz-title">
      <div className="eyebrow">Season-long / {state.teams.length} teams / {state.phase === 'complete' ? 'Final' : `Week ${state.week} of ${state.schedule.length}`}</div>
      <h1>{state.name}</h1>
    </div>
    {state.phase === 'complete' && <div className="sz-champion">
      <div className="eyebrow">{leaders.length === 1 ? 'Season champion' : 'Shared title'}</div>
      <h2>{leaders.map(row => team(row.teamId).name).join(' & ')}</h2>
      <p>{record(leaders[0])} · {leaders[0].pointsFor.toFixed(2)} points</p>
    </div>}
    <nav className="sz-tabs" aria-label="Season">
      {tabs.map(item => <button key={item} aria-pressed={tab === item} disabled={pending}
        onClick={() => item === 'Matchup' ? openMatchup(state.week) : setTab(item)}>{item}</button>)}
    </nav>
    {tab === 'Draft board' && <Board state={state} />}
    {tab === 'Schedule' && <section className="panel">
      <div className="panel-heading"><h2>{team('alex').name}</h2><span>Your schedule</span></div>
      {state.schedule.map((games, i) => {
        const other = games.find(ids => ids.includes('alex'))!.find(id => id !== 'alex')!;
        const scores = state.results[i]?.totals;
        return <button className="sz-game" key={i} onClick={() => openMatchup(i + 1)}
          disabled={i + 1 > state.week}>
          <span>Week {i + 1}</span><TeamBadge team={team(other)} /><b>{team(other).name}</b>
          {scores ? <span><b>{scores.alex === scores[other] ? 'T' : scores.alex > scores[other] ? 'W' : 'L'}</b>
            {' '}{scores.alex.toFixed(2)} – {scores[other].toFixed(2)}</span>
            : <span>{state.week === i + 1 ? 'Set lineup' : 'Upcoming'}</span>}
        </button>;
      })}
    </section>}
    {tab === 'Standings' && <section className="panel">
      <div className="panel-heading"><h2>League standings</h2><span>After {state.results.length} {state.results.length === 1 ? 'week' : 'weeks'}</span></div>
      <div className="sz-ranks">
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col">W–L–T</th><th scope="col">PF</th><th scope="col">PA</th></tr></thead>
          <tbody>{standings.map(row => <tr key={row.teamId} className={row.teamId === 'alex' ? 'sz-now' : ''}>
            <td>{row.rank}</td><th scope="row"><TeamBadge team={team(row.teamId)} />{team(row.teamId).name}</th>
            <td>{record(row)}</td><td>{row.pointsFor.toFixed(2)}</td><td>{row.pointsAgainst.toFixed(2)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="sz-caption">A tie counts as half a win. Points for (PF) break record ties. Teams still tied for first after Week {state.schedule.length} share the title. Points against (PA) show what opponents scored.</p>
    </section>}
    {tab === 'Matchup' && <>
      <div className="sz-scoreboard">
        <div className="eyebrow">Week {week} · {result ? `Final · ${outcome}` : 'Up next'}</div>
        <div className="sz-versus">{side(teamId)}<span>VS</span>{side(opponent)}</div>
        <div className="sz-next">
          {!current ? <button className="button" onClick={() => openMatchup(state.week)}>Back to your Week {state.week}</button>
            : state.phase === 'lineup' ? <button disabled={pending} className="button" onClick={() => setSimulate(true)}>Simulate Week {week}</button>
            : state.phase === 'results' ? <button disabled={pending} className="button" onClick={async () => {
              await send({ type: 'advance' });
              window.scrollTo(0, 0);
            }}>Continue to Week {week + 1} →</button>
            : <button className="button" onClick={() => setTab('Standings')}>Final standings →</button>}
        </div>
      </div>
      <div className="sz-between">
        <h2>{result ? 'Player scores' : 'Starting lineups'}</h2>
        <select aria-label="Week matchup" value={matches.indexOf(pair)} disabled={pending}
          onChange={e => {
            const ids = matches[Number(e.target.value)];
            openMatchup(week, ids.includes('alex') ? 'alex' : ids[0]);
          }}>
          {matches.map(([a, b], i) => <option key={a} value={i}>{team(a).name} vs {team(b).name}</option>)}
        </select>
      </div>
      <div className="sz-lineups">
        {[teamId, opponent].map(id => <Lineup {...props} team={team(id)} week={week} key={id + '-' + week} />)}
      </div>
      {simulate && <Confirm title={`Simulate Week ${week}?`} action="Lock and simulate" pending={pending}
        onCancel={() => setSimulate(false)} onConfirm={async () => {
          await send({ type: 'simulate' });
          setSimulate(false);
          window.scrollTo(0, 0);
        }}>
        <p>This locks all {matches.length} matchups for Week {week}. Simulated player stats will determine the results and update the standings.</p>
      </Confirm>}
    </>}
  </>;
}
