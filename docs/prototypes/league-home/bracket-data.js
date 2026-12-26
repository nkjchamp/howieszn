// Fictional tournament replay. Team order, lines and scores stay fixed across pool sizes.
(() => {
  'use strict';

  const names = [
    'Jordan', 'Alex', 'Casey', 'Sam', 'Morgan', 'Jamie', 'Quinn', 'Lee',
    'Riley', 'Eli', 'Priya', 'Avery', 'Theo', 'Nora', 'Andre', 'Jules',
    'Cam', 'Zoe', 'Gabe', 'Naomi', 'Jamal', 'Taylor', 'Sky', 'Ari',
    'Max', 'Lena', 'Miles', 'Rae', 'Sasha', 'Ella', 'Dana', 'Kai',
    'Remy', 'Nico', 'Anya', 'Ash', 'Ben', 'Maya', 'Blair', 'Drew',
    'Ava', 'Ezra', 'Sol', 'Liv', 'Malik', 'Mia', 'Rowan', 'Isaac',
    'Emery', 'Gwen', 'Logan', 'Tess', 'Owen', 'Imani', 'Finn', 'Kiran',
    'Mina', 'Ellis', 'Reese', 'Arlo', 'Shay', 'Cleo', 'Noah', 'Jo',
  ];
  const regions = ['East', 'South', 'West', 'Midwest'];
  const seeds = [1, 16, 8, 9, 5, 12, 4, 13, 6, 11, 3, 14, 7, 10, 2, 15];

  // School, scoreboard code, seat in the 64-person pool, optional compact name.
  // Each seat occurs once. Folding seats modulo pool size gives equal shares.
  const field = [
    // East. Howard has filled Sam's opening slot.
    ['Duke', 'DUKE', 1], ['Howard', 'HOW', 3],
    ['Michigan', 'MICH', 0], ['Oklahoma', 'OU', 14],
    ['Tennessee', 'TENN', 12], ['Yale', 'YALE', 31],
    ['Louisville', 'LOU', 21], ['Vermont', 'UVM', 34],
    ['Wisconsin', 'WIS', 26], ['VCU', 'VCU', 49],
    ['Connecticut', 'CONN', 23, 'UConn'], ['Colgate', 'COLG', 36],
    ['Texas', 'TEX', 19], ['Dayton', 'DAY', 40],
    ['Auburn', 'AUB', 30], ['High Point', 'HPU', 61],
    // South
    ['Houston', 'HOU', 44], ['SIU Edwardsville', 'SIUE', 10, 'SIUE'],
    ['Memphis', 'MEM', 29], ['Iowa', 'IOWA', 39],
    ['Clemson', 'CLEM', 9], ['Liberty', 'LIB', 56],
    ['Alabama', 'ALA', 35], ['UC Irvine', 'UCI', 46],
    ["St. John's", 'SJU', 53], ['New Mexico', 'UNM', 15],
    ['Iowa State', 'ISU', 22], ['Belmont', 'BEL', 57],
    ['San Diego State', 'SDSU', 42, 'SDSU'], ['Drake', 'DRKE', 51],
    ['Kentucky', 'UK', 8], ['Montana', 'MONT', 60],
    // West
    ['Arizona', 'ARIZ', 2], ['Norfolk State', 'NSU', 54, 'Norfolk St.'],
    ['Purdue', 'PUR', 13], ['Colorado State', 'CSU', 43, 'Colo. St.'],
    ['Oregon', 'ORE', 55], ['Grand Canyon', 'GCU', 20, 'Grand Cyn.'],
    ['Kansas', 'KU', 16], ['Akron', 'AKR', 41],
    ['BYU', 'BYU', 59], ['Nevada', 'NEV', 45],
    ['Gonzaga', 'GONZ', 17], ['UC San Diego', 'UCSD', 32, 'UCSD'],
    ['Baylor', 'BAY', 38], ['Boise State', 'BSU', 52],
    ['UCLA', 'UCLA', 63], ['Robert Morris', 'RMU', 50, 'Rob. Morris'],
    // Midwest
    ['Florida', 'FLA', 47], ['Omaha', 'OMA', 24],
    ['Missouri', 'MIZ', 37], ['Xavier', 'XAV', 58],
    ['Marquette', 'MARQ', 11], ['McNeese', 'MCN', 25],
    ['Maryland', 'MD', 62], ['UNC Wilmington', 'UNCW', 28, 'UNCW'],
    ['Illinois', 'ILL', 48], ['North Carolina', 'UNC', 27, 'UNC'],
    ['Texas Tech', 'TTU', 4], ['Lipscomb', 'LIP', 6],
    ['Creighton', 'CREI', 33], ['Arkansas', 'ARK', 5],
    ['Michigan State', 'MSU', 18, 'Michigan St'], ['Wofford', 'WOF', 7],
  ];

  // Each row follows the bracket from top to bottom. A tuple contains the
  // first side's signed line and the two final scores in matchup order.
  const rounds = [
    [
      [-26.5, 92, 59], [-2.5, 76, 69], [-8.5, 65, 67], [-10.5, 81, 73],
      [-5.5, 70, 74], [-16, 88, 60], [-2, 63, 62], [-19.5, 78, 62],
      [-24.5, 79, 54], [1.5, 72, 75], [-6.5, 64, 58], [-9.5, 93, 74],
      [-4, 70, 67], [-14.5, 71, 59], [-2, 66, 74], [-21.5, 95, 65],
      [-23, 87, 58], [-1.5, 79, 73], [-5, 82, 71], [-8, 75, 79],
      [-3.5, 73, 63], [-13, 87, 80], [-2, 68, 65], [-21, 88, 57],
      [-25, 94, 61], [-2.5, 78, 80], [-7.5, 74, 65], [-11, 75, 62],
      [-3.5, 69, 74], [-13.5, 73, 65], [-1.5, 86, 83], [-19.5, 82, 71],
    ],
    [
      [-6, 80, 77], [6.5, 68, 78], [7, 69, 73], [5.5, 66, 76],
      [-9, 79, 65], [3.5, 70, 73], [2.5, 78, 74], [7, 71, 76],
      [-5, 75, 70], [-5, 72, 65], [3.5, 72, 80], [4, 70, 78],
      [-8, 86, 81], [1.5, 63, 65], [4.5, 76, 69], [5, 66, 70],
    ],
    [
      [-5.5, 77, 69], [3, 72, 68], [-3.5, 83, 72], [1.5, 71, 68],
      [-6, 81, 78], [2, 63, 67], [-4.5, 71, 73], [5, 68, 82],
    ],
    [[-3, 74, 66], [-4.5, 76, 72], [-3.5, 81, 79], [3, 65, 68]],
    [[-1.5, 66, 71], [-2.5, 67, 69]],
    [[-4, 73, 71]],
  ];

  function makeBracket(count = 8, through = 2, mode = 'spread') {
    if (![2, 4, 8, 16, 32, 64].includes(count)) throw new RangeError('Invalid manager count');
    if (!Number.isInteger(through) || through < 0 || through > rounds.length) {
      throw new RangeError('Invalid completed round count');
    }
    if (!['spread', 'outright'].includes(mode)) throw new RangeError('Invalid scoring mode');

    const managers = names.slice(0, count);
    const teams = field.map(([team, code, seat, short = team], index) => {
      const owner = managers[seat % count];
      return {team, short, code, seed: seeds[index % 16], owner, original: owner};
    });
    const games = [];
    for (const [round, matchups] of rounds.entries()) {
      const start = games.length;
      const complete = round < through;
      const showLine = mode === 'spread' && round <= through;
      for (const [index, [line, first, second]] of matchups.entries()) {
        const id = games.length;
        const next = round === rounds.length - 1 ? null : start + matchups.length + Math.floor(index / 2);
        const parent = start - 2 * matchups.length + 2 * index;
        const parents = round === 0 ? [] : [parent, parent + 1];
        const region = round < 4 ? regions[Math.floor(index * 4 / matchups.length)]
          : round === 4 ? 'Final Four' : 'Championship';
        const sides = [0, 1].map(i => {
          const team = round === 0 ? teams[2 * index + i] : games[parents[i]].advancing;
          if (!team) return null;
          return {
            ...team,
            score: complete ? (i === 0 ? first : second) : null,
            line: showLine ? (i === 0 ? line : -line) : null,
          };
        });
        const game = {id, round, index, region, sides, next, parents,
          winner: null, advancing: null, push: false, transfer: false};
        if (complete) {
          game.winner = first > second ? 0 : 1;
          const winner = sides[game.winner];
          // Apply the handicap once. A push leaves the outright winner in control.
          const margin = first - second + (showLine ? line : 0);
          game.push = margin === 0;
          const owner = game.push ? winner.owner : sides[margin > 0 ? 0 : 1].owner;
          game.transfer = winner.owner !== owner;
          game.advancing = {...winner, owner};
        }
        games.push(game);
      }
    }
    return {managers, games, champion: games[games.length - 1].advancing};
  }

  globalThis.HowieBracket = {makeBracket};
})();
