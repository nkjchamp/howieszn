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

export function rehearsalPool(mode: SeasonDraftMode, count: number) {
  return mode === 'bracket'
    ? { assets: Array.from({ length: 64 }, (_, i) => bracketSlot(i)), rounds: 64 / count }
    : { assets: Array.from({ length: 120 }, (_, i) => footballPlayer(i)), rounds: 3 };
}
