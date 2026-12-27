import type { SampleBoard } from '@howieszn/domain';

/** A single season's schedule from one seat's point of view. Scores always put that seat first. */
export function lineupSchedule(board: SampleBoard, memberId: string, openWeek: number) {
  const standing = board.standings.find(s => s.memberId === memberId);
  if (!standing) return null;
  const rows = board.games.flatMap(game => {
    const home = game.home.id === memberId;
    if (!home && game.away?.id !== memberId) return [];
    const opponent = home ? game.away : game.home;
    const week = game.round;
    const final = game.result;
    const score = opponent && final ? (home ? [final.homeScore, final.awayScore] : [final.awayScore, final.homeScore])
      .map(n => n.toFixed(2)).join('–') : null;
    const status = !opponent ? 'Bye' : final ? game.reason === 'tie' ? 'Tie' : game.winnerId === memberId ? 'Win' : 'Loss'
      : week === openWeek ? 'Open' : 'Upcoming';
    return [{
      week, gameId: game.id, opponentId: opponent?.id, score, status,
      matchup: opponent ? (home ? 'vs ' : 'at ') + opponent.name : 'No opponent',
    }];
  });
  if (!rows.length) return null;

  const current = rows.find(row => row.week === openWeek);
  const next = rows.find(row => row.week >= openWeek && row.opponentId && !row.score);
  const previous = next && rows.findLast(row => row.week < openWeek && row.opponentId === next.opponentId && row.score);
  const bye = current?.status === 'Bye' ? 'Week ' + openWeek + ' bye' : '';
  const upcoming = next ? 'Week ' + next.week + ' ' + next.matchup : '';
  const { wins, losses, ties } = standing;
  return {
    rows, record: [wins, losses, ties].join('–'),
    summary: [bye, upcoming].filter(Boolean).join(' · ') || 'Schedule complete',
    rematch: previous ? 'Last meeting · Week ' + previous.week + ' · ' + previous.status + ' ' + previous.score : null,
  };
}
