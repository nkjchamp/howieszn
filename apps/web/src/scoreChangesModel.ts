import { matchLabel, type BracketGame, type LeagueState, type MatchupComputation, type Team } from '@howieszn/domain';
import { matchupStarters, type Starter } from './matchupStartersModel.ts';

type Scores = [number, number];
const hundredths = (value: number) => Math.round(value * 100);
const differential = (scores: Scores) => hundredths(scores[0]) - hundredths(scores[1]);
const points = (amount: number) => (amount / 100).toFixed(2);

export function margin(scores: Scores, names: string[]) {
  const gap = differential(scores);
  return gap === 0 ? 'Level on points' : names[gap > 0 ? 0 : 1] + ' leads by ' + points(Math.abs(gap));
}

export function advancement(scores: Scores, teams: Team[], round: number, computation: MatchupComputation) {
  const names = teams.map(team => team.name);
  const destination = round === 4 ? 'wins the championship' : 'advances to the ' + matchLabel(round + 1) + (round === 3 ? '' : ' round');
  if (computation.status === 'tied') return 'Still tied after tiebreakers · Commissioner decision needed';
  if (computation.status === 'ready') {
    const leader = teams.find(team => team.id === computation.winnerTeamId);
    const tiebreak = differential(scores) === 0 ? 'Tiebreak on surviving starters · ' : '';
    if (leader) return tiebreak + leader.name + ' ' + destination + ' if confirmed';
  }
  return margin(scores, names) + ' · Winner ' + destination;
}

export function topStarter(starters: Starter[]) {
  const ranked = starters.filter(s => s.player && s.score && s.score.total > 0)
    .sort((a, b) => b.score!.total - a.score!.total);
  const first = ranked[0];
  if (!first) return;
  const ties = ranked.filter(s => s.score!.total === first.score!.total).length;
  return (ties > 1 ? ties + ' starters tied' : first.player!.name) + ' · ' + first.score!.total.toFixed(2) + ' pts';
}

interface Frame {
  state: LeagueState;
  rounds: BracketGame[][];
}

export interface ScoreChange {
  id: string;
  matchId: string;
  at: number;
  round: number;
  number: number;
  label: string;
  title: string;
  score: string;
  player?: string;
  leadChange: boolean;
}

// A snapshot can combine multiple plays or a correction. Only attribute a
// delta to a starter when the same player has two reported stat lines.
function biggestChange(previous: Frame, current: Frame, game: BracketGame) {
  const starters = (frame: Frame) => {
    const teams = frame.rounds[game.round - 1][game.number - 1].teams as [Team, Team];
    return matchupStarters(frame.state, teams, game.round, 0).sides.flatMap(side => side.starters);
  };
  const old = new Map(starters(previous).map(s => [s.player?.id, s.points]));
  let largest = 0;
  let label: string | undefined;
  for (const { player, score } of starters(current)) {
    if (!player || !score) continue;
    const prior = old.get(player.id);
    if (prior == null) continue;
    const diff = hundredths(score.total) - hundredths(prior);
    if (Math.abs(diff) <= Math.abs(largest)) continue;
    largest = diff;
    label = player.name + ' ' + (diff > 0 ? '+' : '') + points(diff);
  }
  return label;
}

// Compare only snapshots actually observed by this viewer. The feed can skip
// revisions, so these are changes between updates, never a play-by-play log.
export function scoreChanges(previous: Frame, current: Frame, at: number): ScoreChange[] {
  if (previous.state.id !== current.state.id || previous.state.draft.resetRevision !== current.state.draft.resetRevision ||
    previous.state.revision >= current.state.revision) return [];
  const changes: ScoreChange[] = [];
  for (const game of current.rounds.flat()) {
    const { scores, round, number, matchup, teams } = game;
    const old = previous.rounds[round - 1]?.[number - 1];
    if (!scores || !matchup || old?.matchup?.id !== matchup.id ||
      teams.some((team, i) => !team || team.id !== old.teams[i]?.id)) continue;
    if (old.scores && scores.every((score, i) => hundredths(score) === hundredths(old.scores![i]))) continue;
    const before = old.scores ? differential(old.scores) : 0;
    const after = differential(scores);
    const leadChange = before * after < 0;
    const label = game.winnerId ? 'Published score updated' : !old.scores ? 'First scores'
      : leadChange ? 'Lead change' : !after && before ? 'Game tied' : after && !before ? 'Tie broken' : 'Score update';
    const names = teams.map(team => team!.name);
    changes.push({
      id: matchup.id + '-' + current.state.revision, matchId: matchup.id, at, round, number, leadChange, label,
      title: label + (after && !game.winnerId ? ' · ' + margin(scores, names) : ''),
      score: names[0] + ' ' + scores[0].toFixed(2) + ' – ' + scores[1].toFixed(2) + ' ' + names[1],
      player: old.scores && !game.winnerId ? biggestChange(previous, current, game) : undefined,
    });
  }
  return changes.sort((a, b) => Number(b.leadChange) - Number(a.leadChange));
}
