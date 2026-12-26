import { named } from './fixtures.ts';
import type { Player, Position, StatFact } from './types.ts';

// Illustrative ranks and affiliations, beginning with the familiar playoff pool.
const ranked: [string, Position, string][] = [
  ...named,
  ['Bijan Robinson', 'RB', 'ATL'], ['CeeDee Lamb', 'WR', 'DAL'], ['Brock Bowers', 'TE', 'LV'],
  ['Patrick Mahomes', 'QB', 'KC'], ['De’Von Achane', 'RB', 'MIA'], ['Malik Nabers', 'WR', 'NYG'],
  ['Jayden Daniels', 'QB', 'WAS'], ['Jonathan Taylor', 'RB', 'IND'], ['Drake London', 'WR', 'ATL'],
  ['James Cook', 'RB', 'BUF'], ['A.J. Brown', 'WR', 'PHI'], ['Sam LaPorta', 'TE', 'DET'],
  ['Jake Ferguson', 'TE', 'DAL'], ['Garrett Wilson', 'WR', 'NYJ'], ['Josh Jacobs', 'RB', 'GB'],
  ['Bo Nix', 'QB', 'DEN'], ['Tee Higgins', 'WR', 'CIN'], ['Kenneth Walker III', 'RB', 'SEA'],
  ['Travis Kelce', 'TE', 'KC'], ['Bucky Irving', 'RB', 'TB'], ['Brian Thomas Jr.', 'WR', 'JAX'],
  ['Baker Mayfield', 'QB', 'TB'], ['Tyler Warren', 'TE', 'IND'], ['Kyren Williams', 'RB', 'LAR'],
  ['Zay Flowers', 'WR', 'BAL'], ['Jared Goff', 'QB', 'DET'], ['Tucker Kraft', 'TE', 'GB'],
  ['Breece Hall', 'RB', 'NYJ'], ['Terry McLaurin', 'WR', 'WAS'], ['David Njoku', 'TE', 'CLE'],
  ['Denver Defense', 'DEF', 'DEN'], ['Brandon Aubrey', 'K', 'DAL'], ['Philadelphia Defense', 'DEF', 'PHI'],
  ['Cameron Dicker', 'K', 'LAC'], ['Houston Defense', 'DEF', 'HOU'], ['Ka’imi Fairbairn', 'K', 'HOU'],
  ['Buffalo Defense', 'DEF', 'BUF'], ['Chase McLaughlin', 'K', 'TB'], ['Baltimore Defense', 'DEF', 'BAL'],
  ['Chris Boswell', 'K', 'PIT'], ['Seattle Defense', 'DEF', 'SEA'], ['Jake Bates', 'K', 'DET'],
  ['T.J. Hockenson', 'TE', 'MIN'], ['Dak Prescott', 'QB', 'DAL'], ['Jaylen Waddle', 'WR', 'MIA'],
  ['Chuba Hubbard', 'RB', 'CAR'], ['Courtland Sutton', 'WR', 'DEN'], ['TreVeyon Henderson', 'RB', 'NE'],
  ['DJ Moore', 'WR', 'CHI'], ['David Montgomery', 'RB', 'DET'], ['DeVonta Smith', 'WR', 'PHI'],
  ['D’Andre Swift', 'RB', 'CHI'], ['DK Metcalf', 'WR', 'PIT'], ['Alvin Kamara', 'RB', 'NO'],
  ['Mike Evans', 'WR', 'TB'], ['Tony Pollard', 'RB', 'TEN'], ['Rome Odunze', 'WR', 'CHI'],
  ['Aaron Jones', 'RB', 'MIN'], ['Travis Hunter', 'WR', 'JAX'], ['RJ Harvey', 'RB', 'DEN'],
  ['Tetairoa McMillan', 'WR', 'CAR'], ['Omarion Hampton', 'RB', 'LAC'], ['Xavier Worthy', 'WR', 'KC'],
  ['Ashton Jeanty', 'RB', 'LV'], ['Jerry Jeudy', 'WR', 'CLE'], ['Joe Mixon', 'RB', 'HOU'],
  ['Jameson Williams', 'WR', 'DET'], ['Chase Brown', 'RB', 'CIN'], ['Chris Olave', 'WR', 'NO'],
  ['Mark Andrews', 'TE', 'BAL'], ['Dalton Kincaid', 'TE', 'BUF'], ['Evan Engram', 'TE', 'DEN'],
  ['Dallas Goedert', 'TE', 'PHI'], ['Zach Ertz', 'TE', 'WAS'], ['Kyle Pitts', 'TE', 'ATL'],
  ['Pat Freiermuth', 'TE', 'PIT'], ['Hunter Henry', 'TE', 'NE'], ['Colston Loveland', 'TE', 'CHI'],
  // Keep new names after the original pool so saved player IDs and ranks stay stable.
  ['Caleb Williams', 'QB', 'CHI'], ['Drake Maye', 'QB', 'NE'], ['Jordan Love', 'QB', 'GB'],
  ['C.J. Stroud', 'QB', 'HOU'], ['Kyler Murray', 'QB', 'ARI'], ['Trevor Lawrence', 'QB', 'JAX'],
  ['Matthew Stafford', 'QB', 'LAR'], ['Tua Tagovailoa', 'QB', 'MIA'],
  ['Pittsburgh Defense', 'DEF', 'PIT'], ['Harrison Butker', 'K', 'KC'], ['Minnesota Defense', 'DEF', 'MIN'],
  ['Tyler Bass', 'K', 'BUF'], ['Kansas City Defense', 'DEF', 'KC'], ['Wil Lutz', 'K', 'DEN'],
  ['Green Bay Defense', 'DEF', 'GB'], ['Jake Elliott', 'K', 'PHI'], ['Detroit Defense', 'DEF', 'DET'],
  ['Younghoe Koo', 'K', 'ATL'], ['Cleveland Defense', 'DEF', 'CLE'], ['Jason Myers', 'K', 'SEA'],
  ['New England Defense', 'DEF', 'NE'], ['Brandon McManus', 'K', 'GB'],
  ['George Pickens', 'WR', 'DAL'], ['James Conner', 'RB', 'ARI'], ['Tyreek Hill', 'WR', 'MIA'],
  ['Isiah Pacheco', 'RB', 'KC'], ['Chris Godwin', 'WR', 'TB'], ['Jaylen Warren', 'RB', 'PIT'],
  ['Rashee Rice', 'WR', 'KC'], ['Rhamondre Stevenson', 'RB', 'NE'], ['Jaxon Smith-Njigba', 'WR', 'SEA'],
  ['J.K. Dobbins', 'RB', 'DEN'], ['Calvin Ridley', 'WR', 'TEN'], ['Travis Etienne Jr.', 'RB', 'JAX'],
  ['Stefon Diggs', 'WR', 'NE'], ['Zach Charbonnet', 'RB', 'SEA'], ['Matthew Golden', 'WR', 'GB'],
  ['Rachaad White', 'RB', 'TB'], ['Khalil Shakir', 'WR', 'BUF'], ['Tank Bigsby', 'RB', 'PHI'],
  ['Jordan Addison', 'WR', 'MIN'], ['Brian Robinson Jr.', 'RB', 'SF'], ['Keon Coleman', 'WR', 'BUF'],
  ['Tyrone Tracy Jr.', 'RB', 'NYG'], ['Emeka Egbuka', 'WR', 'TB'], ['Javonte Williams', 'RB', 'DAL'],
  ['Jayden Reed', 'WR', 'GB'], ['Austin Ekeler', 'RB', 'WAS'], ['Josh Downs', 'WR', 'IND'],
  ['Tyjae Spears', 'RB', 'TEN'], ['Ricky Pearsall', 'WR', 'SF'], ['Quinshon Judkins', 'RB', 'CLE'],
  ['Cooper Kupp', 'WR', 'SEA'], ['Braelon Allen', 'RB', 'NYJ'], ['Jakobi Meyers', 'WR', 'LV'],
  ['Blake Corum', 'RB', 'LAR'], ['Michael Pittman Jr.', 'WR', 'IND'], ['Cam Skattebo', 'RB', 'NYG'],
  ['Romeo Doubs', 'WR', 'GB'], ['Jordan Mason', 'RB', 'MIN'], ['Wan’Dale Robinson', 'WR', 'NYG'],
  ['Ray Davis', 'RB', 'BUF'], ['Deebo Samuel', 'WR', 'WAS'], ['Tyler Allgeier', 'RB', 'ATL'],
  ['Marvin Harrison Jr.', 'WR', 'ARI'], ['Jaydon Blue', 'RB', 'DAL'], ['Quentin Johnston', 'WR', 'LAC'],
  ['Trevor Etienne', 'RB', 'CAR'], ['Rashod Bateman', 'WR', 'BAL'], ['Jacory Croskey-Merritt', 'RB', 'WAS'],
  ['Jauan Jennings', 'WR', 'SF'], ['Bhayshul Tuten', 'RB', 'JAX'], ['Kaleb Johnson', 'RB', 'PIT'],
  ['Jonnu Smith', 'TE', 'PIT'], ['Isaiah Likely', 'TE', 'BAL'], ['Cole Kmet', 'TE', 'CHI'],
  ['Dalton Schultz', 'TE', 'HOU'], ['Brenton Strange', 'TE', 'JAX'], ['Cade Otton', 'TE', 'TB'],
  ['Chig Okonkwo', 'TE', 'TEN'], ['Tyler Higbee', 'TE', 'LAR'], ['Mike Gesicki', 'TE', 'CIN'],
  ['Noah Fant', 'TE', 'CIN'], ['Juwan Johnson', 'TE', 'NO'], ['Mason Taylor', 'TE', 'NYJ'],
  ['Theo Johnson', 'TE', 'NYG'], ['Ja’Tavion Sanders', 'TE', 'CAR'], ['Dawson Knox', 'TE', 'BUF'],
  ['Elijah Arroyo', 'TE', 'SEA'], ['Harold Fannin Jr.', 'TE', 'CLE'],
];

function expandedDepth(): [string, Position, string][] {
  const extra: [string, Position, string][] = [
    ['Michael Penix Jr.', 'QB', 'ATL'], ['Bryce Young', 'QB', 'CAR'], ['Dillon Gabriel', 'QB', 'CLE'],
    ['Daniel Jones', 'QB', 'IND'], ['Geno Smith', 'QB', 'LV'], ['J.J. McCarthy', 'QB', 'MIN'],
    ['Tyler Shough', 'QB', 'NO'], ['Jaxson Dart', 'QB', 'NYG'], ['Justin Fields', 'QB', 'NYJ'],
    ['Aaron Rodgers', 'QB', 'PIT'], ['Sam Darnold', 'QB', 'SEA'], ['Cam Ward', 'QB', 'TEN'],
    ['Anthony Richardson', 'QB', 'IND'], ['Russell Wilson', 'QB', 'NYG'], ['Spencer Rattler', 'QB', 'NO'],
    ['Shedeur Sanders', 'QB', 'CLE'],
    ['Arizona Defense', 'DEF', 'ARI'], ['Atlanta Defense', 'DEF', 'ATL'], ['Carolina Defense', 'DEF', 'CAR'],
    ['Chicago Defense', 'DEF', 'CHI'], ['Cincinnati Defense', 'DEF', 'CIN'], ['Dallas Defense', 'DEF', 'DAL'],
    ['Indianapolis Defense', 'DEF', 'IND'], ['Jacksonville Defense', 'DEF', 'JAX'], ['Chargers Defense', 'DEF', 'LAC'],
    ['Rams Defense', 'DEF', 'LAR'], ['Las Vegas Defense', 'DEF', 'LV'], ['Miami Defense', 'DEF', 'MIA'],
    ['New Orleans Defense', 'DEF', 'NO'], ['Giants Defense', 'DEF', 'NYG'], ['Jets Defense', 'DEF', 'NYJ'],
    ['San Francisco Defense', 'DEF', 'SF'], ['Tampa Bay Defense', 'DEF', 'TB'], ['Tennessee Defense', 'DEF', 'TEN'],
    ['Washington Defense', 'DEF', 'WAS'],
  ];
  // Fictional reserves for each NFL team. The two name lists yield 221 distinct pairs.
  const first = ['Eli', 'Isaiah', 'Miles', 'Roman', 'Myles', 'Devin', 'Andre', 'Tyrese', 'Marcus', 'Carter', 'Jalen', 'Nolan', 'Darius'];
  const last = ['Banks', 'Walsh', 'Mercer', 'Reeves', 'Holt', 'Cross', 'Duncan', 'Lawson', 'Gaines', 'Ford', 'Price', 'Porter', 'Bryant', 'Grant', 'Sims', 'Clay', 'Vaughn'];
  const teams = new Set(ranked.map(([, , team]) => team));
  let i = 0;
  for (const team of teams) {
    for (const position of ['WR', 'RB', 'TE', 'WR', 'RB'] as const) {
      extra.push([`${first[i % first.length]} ${last[i % last.length]}`, position, team]);
      i++;
    }
  }
  return extra;
}

export function seasonPlayers(teamCount = 12): Player[] {
  const pool = teamCount === 32 ? ranked.concat(expandedDepth()) : ranked;
  return pool.map(([name, position, nflTeam], index) => ({
    id: `season-${index + 1}`, name, position, nflTeam, rank: index + 1, fixture: true,
  }));
}

// Seed each performance independently, so a bench swap or replay never rerolls the slate.
export function weeklyStats(player: Player, week: number): StatFact['stats'] {
  let seed = week * 1009 + player.rank * 9173;
  function roll(max: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * max);
  }
  const bonus = Math.max(0, 18 - Math.floor(player.rank / 4));
  switch (player.position) {
    case 'QB':
      return { passingYards: 140 + bonus + roll(215), passingTouchdowns: roll(5), interceptions: roll(3), rushingYards: roll(50) };
    case 'RB': {
      const rushingYards = 20 + bonus + roll(95), rushingTouchdowns = roll(3), receptions = roll(6);
      return { rushingYards, rushingTouchdowns, receptions, receivingYards: receptions ? roll(30) : 0 };
    }
    case 'WR':
    case 'TE':
      return { receptions: 2 + roll(8), receivingYards: 12 + bonus + roll(100), receivingTouchdowns: roll(2) };
    case 'K':
      return { extraPoints: 1 + roll(4), fieldGoals: roll(5) };
    case 'DEF':
      return { sacks: 1 + roll(6), defensiveInterceptions: roll(3), defensiveTouchdowns: Number(roll(6) === 0) };
  }
}
