import { SLOTS, benchSpots, draftLayout, draftRounds, type LeagueState } from '@howieszn/domain';

export function howToPlay(state: LeagueState, viewerId: string) {
  const { rules, teams } = state;
  const mine = new Set(teams.filter(team => team.managerId === viewerId).map(team => team.id));
  const { order, style } = draftLayout(state);
  const first = order.findIndex(id => mine.has(id));
  const bench = benchSpots(rules);
  const shared = rules.benchAllocation === 'manager';
  const reserves = shared ? bench * mine.size : bench;
  const perTeam = mine.size > 1 ? ' per team' : '';
  const starters = SLOTS.length + ' starters';
  const spots = reserves + (reserves === 1 ? ' bench spot' : ' bench spots');
  const lineup = !bench ? starters + perTeam + ' · No bench picks'
    : shared && mine.size > 1 ? starters + ' each · ' + reserves + ' shared bench spots'
    : starters + ' + ' + spots + perTeam;
  const draft = mine.size === 1
    ? state.liveWeek ? 'Pick from projected playoff teams. Check each player’s Week 16 matchup before you draft.' : 'Take turns picking NFL players. Look for players whose teams can go deep in the playoffs.'
    : rules.draftDestination === 'pool'
      ? 'Pick NFL players for one pool. After the draft, split them across your teams.'
      : shared
        ? 'Pick NFL players for each team in turn. Your teams share one bench.'
        : 'Pick NFL players for the team on the clock. Each team has its own roster.';
  const scoring = state.rehearsal
    ? 'Set your lineup in Teams before the simulated games start. Only starters score.'
    : 'Set your lineup in Teams before kickoff. Only starters earn points from NFL stats.';
  return [
    {
      title: mine.size === 1 ? 'Draft your team' : 'Draft for ' + mine.size + ' teams',
      body: draft + (style === 'linear' ? ' Pick order stays the same each round.' : ' Pick order reverses each round.'),
      facts: [style === 'linear' ? 'Linear draft' : 'Snake draft', mine.size * draftRounds(rules) + ' picks',
        first >= 0 && 'First pick #' + (first + 1)].filter(Boolean).join(' · '),
    },
    {
      title: 'Set your starters',
      body: state.liveWeek ? 'Set your lineup in Teams. Only starters score. Each player locks when their NFL game kicks off.' : scoring + ' Players on a bye or out of the playoffs score zero.',
      facts: lineup,
    },
    state.liveWeek ? {
      title: 'Follow Week 16',
      body: 'Each team plays one matchup. Open Matchups for real NFL stats and fantasy scores. The rehearsal ends this week. Ties stand.',
      facts: '16 teams · 8 matchups · 1 week',
    } : {
      title: 'Win and inherit',
      body: 'Outscore your opponent to advance and inherit ' + (shared ? 'their starters. Their bench stays with them.' : 'their entire roster, bench included.')
        + ' Track the bracket in Matchups.',
      facts: teams.length + ' teams · ' + Math.log2(teams.length) + ' rounds · 1 champion',
    },
  ] as const;
}
