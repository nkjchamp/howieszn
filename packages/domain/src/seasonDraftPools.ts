import { LINEUP_ROUNDS } from './lineupSeason.ts';
import type { Position } from './types.ts';
import type { DraftAsset, SeasonDraftMode } from './seasonDraft.ts';

// Synthetic data only. The stored array order is also the fallback pick rank.
function bracketSlot(index: number): DraftAsset {
  const school = ['Cedar', 'Lake', 'Granite', 'Birch', 'Prairie', 'River', 'Forest', 'Aspen'];
  const campus = ['Heights', 'Vale', 'Point', 'Ridge', 'Junction', 'Harbor', 'Hills', 'Springs'];
  const region = ['East', 'South', 'Midwest', 'West'][index % 4];
  const seed = 1 + Math.floor(index / 4);
  const playIn = seed === (index % 4 < 2 ? 16 : 11);
  return {
    id: 'slot-' + (index + 1), detail: 'No. ' + seed + ' · ' + region,
    name: playIn ? region + ' play-in winner'
      : school[index % school.length] + ' ' + campus[(index * 3 + Math.floor(index / school.length)) % campus.length],
  };
}

function footballPlayer(index: number): DraftAsset {
  const first = ['Reese', 'Drew', 'Kai', 'Amir', 'Grant', 'Noel', 'Rhys', 'Avery', 'Arlo', 'Theo', 'Blake', 'Sage'];
  const last = ['Dalton', 'Chen', 'Carver', 'Pierce', 'Ellis', 'Park', 'Miles', 'West', 'Walker', 'Cruz'];
  const club = ['HBR', 'NTH', 'SUM', 'RIV', 'RDG', 'VAL', 'LKE', 'EST', 'CED', 'MTN', 'BRK', 'GLN', 'WST', 'ASH', 'BAY'];
  const position = ['WR', 'RB', 'QB', 'WR', 'TE', 'RB', 'WR', 'QB'][index % 8];
  return {
    id: 'player-' + (index + 1), detail: position + ' · ' + club[index % club.length],
    name: first[index % first.length] + ' ' + last[(index + Math.floor(index / first.length)) % last.length],
  };
}

// Even if every other manager hoards a position there must still be a legal
// finish. A skill position can fill its own slot, both flexes and two reserves.
// A kicker or defense can fill one slot and two reserves. QB is optional.
const positions: Position[] = [
  'WR', 'RB', 'QB', 'WR', 'TE', 'RB', 'K', 'WR', 'RB', 'TE', 'DEF', 'TE', 'RB', 'WR', 'TE', 'K', 'WR', 'RB', 'TE',
];
function lineupPlayer(index: number): DraftAsset {
  const first = ['Reese', 'Drew', 'Kai', 'Amir', 'Grant', 'Noel', 'Rhys', 'Avery', 'Arlo', 'Theo', 'Blake', 'Sage',
    'Ellis', 'Clark', 'Curtis', 'Malik', 'Jalen', 'Sean', 'Quinn', 'Chris', 'James', 'Ari', 'Leon', 'Roy', 'Max'];
  const last = ['Dalton', 'Chen', 'Carver', 'Pierce', 'Ellis', 'Park', 'Miles', 'West', 'Walker', 'Cruz',
    'Hill', 'Marks', 'Greene', 'Brooks', 'Khan', 'Cross', 'Townes', 'Lynch', 'King', 'Wynn', 'Daniels',
    'Dixon', 'Reid', 'Wallace', 'Price'];
  const club = ['HBR', 'NTH', 'SUM', 'RIV', 'RDG', 'VAL', 'LKE', 'EST', 'CED', 'MTN', 'BRK', 'GLN', 'WST', 'ASH', 'BAY', 'FLD',
    'CRK', 'CRS', 'LND', 'PLY', 'CAP', 'BLF', 'TRI', 'MET', 'PRT', 'CNY', 'ISL', 'OCN', 'GUL', 'RDW', 'FRS', 'RCK'];
  const position = positions[index % positions.length];
  const nflTeam = club[index % club.length];
  const name = position === 'DEF' ? nflTeam + ' Defense'
    : first[index % first.length] + ' ' + last[(index * 7 + Math.floor(index / first.length)) % last.length];
  const id = 'player-' + (index + 1);
  return { id, name, detail: position + ' · ' + nflTeam,
    player: { id, name, position, nflTeam, rank: index + 1, fixture: true } };
}

export function rehearsalPool(mode: SeasonDraftMode, count: number, seasonFormat?: 'lineup') {
  if (seasonFormat === 'lineup') {
    return { assets: Array.from({ length: positions.length * count }, (_, i) => lineupPlayer(i)), rounds: LINEUP_ROUNDS };
  }
  return mode === 'bracket'
    ? { assets: Array.from({ length: 64 }, (_, i) => bracketSlot(i)), rounds: 64 / count }
    : { assets: Array.from({ length: 120 }, (_, i) => footballPlayer(i)), rounds: 3 };
}
