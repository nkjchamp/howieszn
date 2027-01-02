// Synthetic seasons for the private, browser-only rehearsal. No platform credentials.
import {
  actSeasonDraft, advanceSeasonDraft, friendHistory, startSeasonDraft,
  type SeasonDraft, type SeasonDraftMode, type SampleResult, type SampleRules,
} from '@howieszn/domain';

export const groupName = 'Fourth & Friends';
export const people = ['Lee', 'Morgan', 'Jordan', 'Casey', 'Alex', 'Drew', 'Robin', 'Avery', 'Riley', 'Taylor', 'Jamie', 'Sky', 'Chris'];
export const opening = {
  id: 'summer-2027', groupId: 'friends', groupName, leagueId: 'summer', name: 'Summer Cup',
  year: 2027, mode: 'bracket' as const, capacity: 4, count: 3,
};

function sample(leagueId: string, mode: SeasonDraftMode, name: string, year: number, players: number[], social = true) {
  const id = leagueId + '-' + year;
  const members = players.map(player => ({ name: people[player], id: id + '-' + player, player }));
  return { id, leagueId, mode, year, name, members, capacity: members.length, social };
}

export const examples = [
  sample('spring', 'bracket', 'Spring Invitational', 2027, [0, 1, 2, 3]),
  sample('spring', 'bracket', 'Spring Invitational', 2026, [0, 2, 3, 4]),
  sample('spring', 'bracket', 'Spring Invitational', 2025, [3, 4, 2, 0]),
  sample('fall', 'season-long', 'Fall Football', 2027, [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
  sample('fall', 'season-long', 'Fall Football', 2026, [3, 2, 4, 0, 5, 6, 7, 8, 9, 10, 11, 12]),
  sample('office', 'season-long', 'The Office League', 2027, [0, 5, 7, 10], false),
];
export function summer(player: number, name: string) {
  const r = sample(opening.leagueId, opening.mode, opening.name, opening.year, [player, 2, 3, 4]);
  r.members[0].name = name;
  return r;
}

export type Room = typeof examples[number];
export type Drafts = Record<string, SeasonDraft | null>;
export type Scores = Partial<Record<string, { results: SampleResult[]; rules: SampleRules }>>;
export function start(r: Room) {
  return startSeasonDraft(r.mode, r.members.map(({id, name}) => ({id, name})),
    { type: 'start', style: 'snake', seconds: 0, deadline: null, autoFinish: true,
      ...(r.leagueId === 'fall' && r.year === 2027 ? { seasonFormat: 'lineup' as const, pickups: 'free' as const } : {}) }, Date.now());
}
export function finish(draft: SeasonDraft) {
  let next = advanceSeasonDraft(draft, Date.now());
  while (next.status === 'running') {
    next = actSeasonDraft(next, { type: 'auto', revision: next.revision }, null, Date.now());
  }
  return next;
}
export function fresh(): Drafts {
  return Object.fromEntries(examples.map(r => [r.id, finish(start(r))]));
}

export function pastScores(): Scores {
  const saved: Scores = {};
  for (const r of examples.filter(r => r.year < 2027)) {
    const results: SampleResult[] = [];
    const bracket = r.mode === 'bracket';
    for (let round = 1; round <= (bracket ? 6 : 14); round++) {
      const count = bracket ? 64 / 2 ** round : r.capacity / 2;
      for (let i = 1; i <= count; i++) {
        const seed = round * 37 + i * 19 + r.year;
        const base = bracket ? 62 : 87;
        const homeScore = base + seed % (bracket ? 22 : 53);
        const awayScore = base + (seed * 13 + round) % (bracket ? 21 : 51);
        results.push({gameId: (bracket ? 'bracket-' : 'week-') + round + '-' + i, homeScore,
          awayScore: bracket && homeScore === awayScore ? awayScore - 1 : awayScore});
      }
    }
    saved[r.id] = { results, rules: bracket && r.year === 2026 ? 'spread' : 'outright' };
  }
  return saved;
}

export function sampleHistory(rooms: Room[], drafts: Drafts, scores: Scores, sharing: number[]) {
  return friendHistory(rooms.flatMap(room => {
    const draft = drafts[room.id];
    if (!room.social || draft?.status !== 'complete') return [];
    const { id, leagueId, name, year } = room;
    const peopleBySeat = Object.fromEntries(room.members.filter(m => sharing.includes(m.player))
      .map(m => [m.id, { id: 'friend-' + m.player, name: people[m.player] }]));
    return [{ id, leagueId, name, year, draft, people: peopleBySeat,
      results: scores[id]?.results ?? [], rules: scores[id]?.rules ?? (room.mode === 'bracket' ? 'spread' : 'outright') }];
  }));
}
