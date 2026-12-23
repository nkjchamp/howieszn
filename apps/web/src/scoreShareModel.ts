import {
  bracketCodes, gameTitle, matchLabel, playoffBracket, sourceLabel, teamMarker,
  type BracketGame, type LeagueState, type Team,
} from '@howieszn/domain';
import { scoreStatus } from './scoreboardModel.ts';

// Plain text only. A team or league name must not add extra rows or
// directional overrides to the message.
function label(name: string) {
  return name.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim();
}

function teamLabels(state: LeagueState) {
  const names = new Map<string, string>();
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const team of state.teams) {
    const { name, number } = teamMarker(team);
    const text = label(name) + (number && state.managers.length < 16 ? ' #' + number : '');
    names.set(team.id, text);
    if (seen.has(text)) duplicates.add(text);
    seen.add(text);
  }
  // Match the bracket's codes when two managers share a display name.
  const codes = duplicates.size ? bracketCodes(playoffBracket(state)) : undefined;
  return (team: Team) => {
    const name = names.get(team.id)!;
    return duplicates.has(name) ? name + ' (' + codes?.get(team.id) + ')' : name;
  };
}

// Always use the visible bracket totals. A correction under review must
// never replace a published winner or include private commissioner notes.
export function scoreMessage(state: LeagueState, games: BracketGame[], url: string, roundSummary: boolean) {
  const [first] = games;
  const teamLabel = teamLabels(state);
  const status = scoreStatus(first, state.rehearsal, state.liveWeek);
  const sameStatus = games.every(game => scoreStatus(game, state.rehearsal, state.liveWeek) === status);
  const title = label(state.name) + (state.rehearsal ? ' · Howieszn rehearsal' : state.fixture ? ' · Howieszn demo' : ' · Howieszn');
  const subtitle = [state.liveWeek ? 'Week 16 rehearsal' + (roundSummary ? '' : ' · Matchup ' + first.number) : roundSummary ? matchLabel(first.round) : gameTitle(first), state.rehearsal && 'Simulated scores', sameStatus && status]
    .filter(Boolean).join(' · ');
  const lines = games.map(game => {
    const [left, right] = game.teams.map((team, i) => {
      if (!team) return sourceLabel(game, i);
      return (games.length > 1 && team.id === game.winnerId ? '✓ ' : '') + teamLabel(team);
    });
    const score = game.scores ? game.scores.map(total => total.toFixed(2)).join(' – ') : 'vs';
    return (games.length > 1 ? game.number + '. ' : '') + left + ' ' + score + ' ' + right
      + (sameStatus ? '' : ' · ' + scoreStatus(game, state.rehearsal, state.liveWeek));
  });
  if (games.length > 1 && games.some(game => game.winnerId)) lines.push(state.liveWeek ? '✓ Winner' : '✓ Published winner');
  if (games.length === 1) {
    const winner = first.teams.find(team => team?.id === first.winnerId);
    if (winner) lines.push((first.round === 4 && state.phase === 'archived' ? 'Champion' : state.liveWeek ? 'Winner' : 'Published winner') + ' · ' + teamLabel(winner));
  }
  const text = [title, subtitle, '', ...lines, '', url].join('\n');
  return { title, subtitle, lines, url, text };
}
