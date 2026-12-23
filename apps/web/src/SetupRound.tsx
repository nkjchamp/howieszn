import { useMemo, useState } from 'react';
import { BadgeCheck, ChevronDown } from 'lucide-react';
import {
  applyCommand, computeMatchup, createFixtureLeague, draftRounds, nflAlive, scorePlayer, SLOTS,
  type LeagueRules, type LeagueState, type ManagerCount, type Player, type Team,
} from '@howieszn/domain';
import { Button } from './controls';
import './setup-round.css';

// Hold both starting lineups constant so an edit to scoring is the only
// thing that can change the winner. These queues belong to a fresh fixture.
const lineups = [
  ['Lamar Jackson', 'Jahmyr Gibbs', 'Justin Jefferson', 'George Kittle', 'DEN Defense', 'Puka Nacua'],
  ['Jalen Hurts', 'Derrick Henry', 'Nico Collins', 'Trey McBride', 'Sample K 07', 'Amon-Ra St. Brown'],
];

function replay(rules: LeagueRules, managerCount: ManagerCount, draftOrder: string[]) {
  const fixture = createFixtureLeague({ id: 'setup-example', managerCount, now: 0 });
  fixture.draft.order = [...draftOrder];
  // A live NFL field can support more bench rounds than the sample field.
  // Extend only this example so the same starters and scoring plays stay in place.
  const total = draftRounds(rules) * fixture.teams.length;
  while (fixture.players.length < total) {
    const rank = fixture.players.length + 1;
    const source = fixture.players[rank % 16];
    fixture.players.push({ ...source, id: 'example-' + rank, name: 'Sample ' + source.position + ' ' + rank, rank });
  }
  const context = { actorId: fixture.managers[0].id, now: 1 };
  const byName = new Map(fixture.players.map(player => [player.name, player.id]));
  const queues = lineups.map(names => names.flatMap(name => byName.get(name) ?? []));
  const featured = new Set(queues.flat());
  const remaining = fixture.players.filter(player => !featured.has(player.id)).map(player => player.id);
  fixture.teams.forEach((team, index) => { fixture.draft.queues[team.id] = queues[index] ?? remaining; });

  // This example starts after managers have split their pools. Draft the two
  // fixed lineups directly so the scoring comparison stays identical in all modes.
  const exampleRules = rules.draftDestination === 'pool' ? { ...rules, draftDestination: 'team' as const } : rules;
  let state = applyCommand(fixture, { type: 'rules.update', rules: exampleRules }, context);
  for (const type of ['draft.start', 'fixture.draftRemaining', 'fixture.playRound'] as const) {
    state = applyCommand(state, { type }, context);
  }
  const match = state.matchups[0];
  const result = computeMatchup(state, match.id);
  if (!result.scores.every(Number.isFinite) || result.status === 'provisional') return null;

  const teams = match.teamIds.map(id => state.teams.find(team => team.id === id)!);
  const winner = teams.find(team => team.id === result.winnerTeamId);
  const settled = winner && applyCommand(state, {
    type: 'matchup.settle', matchupId: match.id, reason: 'Setup example',
  }, context);
  const captured = settled?.matchups[0].capturedPlayerIds ?? [];
  return { state, teams, result, winner, captured };
}

const points = (n: number) => n.toFixed(2);

function PlayerName({ player }: { player: Player }) {
  return <span className="round-example-name">
    <b className={`position pos-${player.position.toLowerCase()}`}>{player.position}</b>
    <span>{player.name}{player.position !== 'DEF' && <small> {player.nflTeam}</small>}</span>
  </span>;
}

function Starters({ state, team }: { state: LeagueState; team: Team }) {
  const shared = state.rules.benchAllocation === 'manager';
  const starters = new Set(Object.values(team.lineup));
  const reserves = shared ? state.managers.find(manager => manager.id === team.managerId)!.benchPlayerIds
    : team.playerIds.filter(id => !starters.has(id));
  return <>
    <div className="round-example-heading">
      <h3>{team.name} starters</h3>
      <span>Select a player to see their points</span>
    </div>
    {SLOTS.map(slot => {
      const player = state.players.find(item => item.id === team.lineup[slot]);
      if (!player) return null;
      const score = scorePlayer(state, player.id);
      return <details className="round-example-detail" key={player.id}>
        <summary>
          <span>{slot}</span>
          <PlayerName player={player} />
          <strong>{points(score.total)}</strong>
        </summary>
        {score.parts.length ? score.parts.map(part => <div key={part.key}>
          <span>{part.label} {part.key !== 'roundingAdjustment' && <b>· {part.raw}</b>}</span>
          <b>{points(part.points)}</b>
        </div>) : <div>No scoring plays under these rules.</div>}
      </details>;
    })}
    {!!reserves.length && <details className="su-roster">
      <summary>{shared ? 'Shared bench' : 'Team bench'} · {reserves.length} <ChevronDown size={18} aria-hidden="true" /></summary>
      <p className="su-note">These players add no points to the matchup.</p>
      <div className="round-example-roster">
        <ul>{reserves.map(id => <li key={id}><PlayerName player={state.players.find(item => item.id === id)!} /></li>)}</ul>
      </div>
    </details>}
  </>;
}

function NewRoster({ state, winner, captured }: { state: LeagueState; winner: Team; captured: string[] }) {
  const alive = nflAlive(state, 1);
  const shared = state.rules.benchAllocation === 'manager';
  const groups = [
    { title: shared ? 'Original starters' : 'Original roster', ids: winner.playerIds },
    { title: shared ? 'Added to shared bench' : 'Inherited players', ids: captured },
  ];
  return <>
    <div className="round-example-heading">
      <h3>Divisional round</h3>
      <span>Choose six starters. Players on eliminated NFL teams score zero.</span>
    </div>
    <div className="round-example-roster">
      {groups.map(group => <section key={group.title}>
        <h4>{group.title} · {group.ids.length}</h4>
        <ul>{group.ids.map(id => {
          const player = state.players.find(item => item.id === id)!;
          return <li key={id}>
            <PlayerName player={player} />
            {!alive.has(player.nflTeam) && <small>Eliminated</small>}
          </li>;
        })}</ul>
      </section>)}
    </div>
  </>;
}

export function SetupRound({ liveWeek, rules, managerCount, draftOrder }: { liveWeek?: 16; rules: LeagueRules; managerCount: ManagerCount; draftOrder: string[] }) {
  const [side, setSide] = useState(0);
  const [roster, setRoster] = useState(false);
  const preview = useMemo(() => {
    try { return replay(rules, managerCount, draftOrder); }
    catch { return null; }
  }, [rules, managerCount, draftOrder]);
  if (!preview) return <p role="alert" className="inline-error">
    This example needs valid scoring values. Check Scoring &amp; Ties and try again.
  </p>;
  const { state, teams, result, captured } = preview;
  const shared = rules.benchAllocation === 'manager';
  const tied = result.scores[0] === result.scores[1];
  const winner = liveWeek && tied ? undefined : preview.winner;
  const full = !liveWeek && roster && !!winner;
  return <div className="round-example">
    <div className="round-example-board">
      <div className="round-example-caption">{liveWeek ? 'Week 16' : 'Wild Card'} · Sample matchup</div>
      <div className="round-example-scores" role="group" aria-label="Select a starting lineup">
        {teams.map((team, index) => <button key={team.id} type="button"
          aria-pressed={!full && side === index} onClick={() => { setSide(index); setRoster(false); }}>
          <span>{team.name}{winner?.id === team.id && <BadgeCheck aria-label="Winner" role="img" size={16} />}</span>
          <strong>{points(result.scores[index])}</strong>
          {!liveWeek && <small>{result.survivingStarters[index]} starters left</small>}
        </button>)}
      </div>
    </div>
    <div className="round-example-outcome">
      {liveWeek ? <div>
        <h3>{winner ? winner.name + ' wins' : 'Tie game'}</h3>
        <p>Six starters count toward each team’s score. The rehearsal ends after this matchup.</p>
      </div> : winner ? <>
        <div>
          <h3>{winner.name} advances{tied && ' on surviving starters'}</h3>
          <p>{shared
            ? `The losing team’s ${captured.length} starters join the winner’s shared bench. Other reserves stay with their manager.`
            : `All ${captured.length} players from the losing team join the winner’s roster, bringing it to ${winner.playerIds.length + captured.length}.`}</p>
        </div>
        <Button onClick={() => setRoster(!full)}>
          {full ? 'Back to starters' : shared ? 'View shared bench' : 'View full new roster'}
        </Button>
      </> : <p>Points and surviving starters are tied. Both rosters stay put until the commissioner resolves the tie.</p>}
    </div>
    {full ? <NewRoster state={state} winner={winner} captured={captured} />
      : <Starters key={teams[side].id} state={state} team={teams[side]} />}
  </div>;
}
