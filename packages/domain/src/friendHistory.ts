import { sampleBoard, type SampleBoard, type SampleGame, type SampleResult, type SampleRules } from './rehearsalResults.ts';
import type { SeasonDraft, SeasonDraftMode } from './seasonDraft.ts';

type Friend = { id: string; name: string };
type SeasonLabel = { seasonId: string; leagueId: string; name: string; year: number; mode: SeasonDraftMode };
export type HistorySeason = {
  id: string; leagueId: string; name: string; year: number; draft: SeasonDraft;
  results: readonly SampleResult[]; rules: SampleRules;
  /** Only seats sharing records with this group. Values use group-local IDs and display names. */
  people: Record<string, Friend>;
};
export type FriendRecord = Friend & { wins: number; losses: number; ties: number; titles: number };
export type FriendTitle = SeasonLabel & { friendId: string; friendName: string };
export type FriendMeeting = SeasonLabel & {
  round: number; gameId: string; aScore: number; bScore: number; winnerId: string | null;
  /** Signed adjustment to A's raw score. The recorded owner settles the outcome, including pushes. */
  line: number | null; reason: SampleGame['reason']; aTeam?: string; bTeam?: string;
};
export type Rivalry = {
  a: FriendRecord; b: FriendRecord; aWins: number; bWins: number; ties: number; meetings: FriendMeeting[];
};
export type FriendStats = { records: FriendRecord[]; rivalries: Rivalry[]; titles: FriendTitle[] };
export type FriendHistory = { all: FriendStats; modes: Record<SeasonDraftMode, FriendStats> };

type ResolvedSeason = { label: SeasonLabel; board: SampleBoard; seats: Map<string, Friend> };

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function stats(seasons: ResolvedSeason[]): FriendStats {
  const records = new Map<string, FriendRecord>();
  const rivals = new Map<string, Rivalry>();
  const titles: FriendTitle[] = [];
  for (const { label, board, seats } of seasons) {
    for (const { id, name } of seats.values()) {
      if (!records.has(id)) records.set(id, { id, name, wins: 0, losses: 0, ties: 0, titles: 0 });
    }
    const champion = board.champion && seats.get(board.champion.memberId);
    if (champion) {
      records.get(champion.id)!.titles++;
      titles.push({ ...label, friendId: champion.id, friendName: champion.name });
    }
    // Boards are ordered by round. A rematch can happen in the same bracket or week.
    for (const game of board.games.slice().reverse()) {
      if (!game.result || !game.away) continue;
      const home = seats.get(game.home.memberId), away = seats.get(game.away.memberId);
      if (!home || !away || home.id === away.id) continue;
      const aHome = home.id < away.id;
      const a = records.get(aHome ? home.id : away.id)!;
      const b = records.get(aHome ? away.id : home.id)!;
      const key = JSON.stringify([a.id, b.id]);
      let pair = rivals.get(key);
      if (!pair) {
        pair = { a, b, aWins: 0, bWins: 0, ties: 0, meetings: [] };
        rivals.set(key, pair);
      }
      // A narrow win can transfer control to the other manager. Comparing raw
      // scores would award that meeting to the manager who just lost the team.
      const winnerId = game.ownerId === null ? null : seats.get(game.ownerId)!.id;
      if (winnerId === null) {
        pair.ties++;
        a.ties++;
        b.ties++;
      } else if (winnerId === a.id) {
        pair.aWins++;
        a.wins++;
        b.losses++;
      } else {
        pair.bWins++;
        b.wins++;
        a.losses++;
      }
      const { homeScore, awayScore } = game.result;
      pair.meetings.push({
        ...label, round: game.round, gameId: game.id, winnerId, reason: game.reason,
        aScore: aHome ? homeScore : awayScore, bScore: aHome ? awayScore : homeScore,
        line: game.line === null || aHome ? game.line : -game.line,
        ...(label.mode === 'bracket' && {
          aTeam: aHome ? game.home.name : game.away.name, bTeam: aHome ? game.away.name : game.home.name,
        }),
      });
    }
  }
  return {
    records: [...records.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses
      || b.ties - a.ties || compare(a.name, b.name) || compare(a.id, b.id)),
    rivalries: [...rivals.values()].sort((x, y) => y.meetings.length - x.meetings.length
      || Math.abs(x.aWins - x.bWins) - Math.abs(y.aWins - y.bWins)
      || compare(x.a.id, y.a.id) || compare(x.b.id, y.b.id)),
    titles,
  };
}

/** Project a single authorized group's current scorebooks. Never combine identities by display name. */
export function friendHistory(seasons: readonly HistorySeason[]): FriendHistory {
  const people = new Map<string, Friend>();
  const seen = new Set<string>();
  const resolved: ResolvedSeason[] = [];
  // No game dates in the sample. Show fall football before the same year's March bracket.
  const latest = [...seasons].sort((a, b) => b.year - a.year || compare(b.draft.mode, a.draft.mode)
    || compare(a.id, b.id));
  for (const { id, leagueId, name, year, draft, results, rules, people: sharing } of latest) {
    if (draft.status !== 'complete' || seen.has(id)) continue;
    seen.add(id);
    const seats = new Map<string, Friend>();
    for (const member of draft.members) {
      if (!Object.hasOwn(sharing, member.id)) continue;
      const friend = sharing[member.id];
      if (!friend?.id.trim() || !friend.name.trim()) continue;
      if (!people.has(friend.id)) people.set(friend.id, friend);
      seats.set(member.id, people.get(friend.id)!);
    }
    if (seats.size) resolved.push({
      label: { seasonId: id, leagueId, name, year, mode: draft.mode }, seats,
      board: sampleBoard(draft, results, rules),
    });
  }
  return {
    all: stats(resolved),
    modes: {
      bracket: stats(resolved.filter(s => s.label.mode === 'bracket')),
      'season-long': stats(resolved.filter(s => s.label.mode === 'season-long')),
    },
  };
}
