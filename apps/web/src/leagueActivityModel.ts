import { draftLayout, matchLabel, type AuditEvent, type LeagueState } from '@howieszn/domain';
import { pickRows } from './draftLog.ts';

export type ActivityKind = 'Draft' | 'Lineups' | 'Results' | 'League';
export interface ActivityItem {
  id: string;
  at: number;
  kind: ActivityKind;
  title: string;
  detail?: string;
  game?: { round: number; number: number };
}

// Only these public events get a place in the feed. In particular, omit even
// the existence of a private queue edit, plus provider heartbeats and syncs.
const events = new Map<string, ActivityKind>([
  ['manager.join', 'League'], ['league.configure', 'League'], ['rules.update', 'League'],
  ['league.rename', 'League'], ['nfl.refresh', 'League'], ['bracket.set', 'League'], ['bracket.updated', 'League'],
  ['draft.clock', 'Draft'], ['draft.reset', 'Draft'], ['draft.start', 'Draft'], ['draft.undo', 'Draft'],
  ['draft.pause', 'Draft'], ['draft.resume', 'Draft'], ['rehearsal.draft', 'Draft'], ['draft.close', 'Draft'],
  ['draft.assign', 'Lineups'], ['lineup.set', 'Lineups'], ['rehearsal.ready', 'Lineups'],
  ['round.advance', 'Results'], ['rehearsal.play', 'Results'], ['fixture.playRound', 'Results'],
  ['matchup.keepPublished', 'Results'],
]);

const single = new Set(['draft.pick', 'draft.autopick', 'draft.expire']);
const batch = new Set(['rehearsal.draft', 'draft.close', 'fixture.draftRemaining']);

// Picks carry the original seat but no timestamp. Replay the public command
// order to associate each surviving pick with its commit, including undos.
// A rehearsal batch either finishes its current round or ends the draft.
function pickCommits(state: LeagueState, audit: AuditEvent[]) {
  const { width } = draftLayout(state);
  const commits: AuditEvent[] = [];
  const last = audit.findLast(event => single.has(event.type) || batch.has(event.type));
  for (const event of audit) {
    if (single.has(event.type)) commits.push(event);
    if (event.type === 'draft.undo') commits.pop();
    if (batch.has(event.type)) {
      const count = state.draft.status === 'complete' && event === last
        ? state.draft.picks.length - commits.length : width - commits.length % width;
      for (let i = 0; i < count; i++) commits.push(event);
    }
  }
  // Older snapshots may lack a full history. Do not invent missing times.
  return commits.length === state.draft.picks.length ? commits : [];
}

export function leagueActivity(state: LeagueState): ActivityItem[] {
  const audit = state.audit.filter(event => event.revision >= (state.draft.resetRevision ?? 0));
  const items: ActivityItem[] = [];
  for (const event of audit) {
    const kind = events.get(event.type);
    if (!kind) continue;
    const actor = state.managers.find(m => m.id === event.actorId);
    const detail = actor?.commissioner && kind !== 'Lineups' ? actor.name + ' · Commissioner' : undefined;
    const title = event.type === 'matchup.keepPublished' ? 'Commissioner kept the published result after review.' : event.summary;
    items.push({ id: event.id, at: event.at, kind, title, detail });
  }

  const commits = pickCommits(state, audit);
  for (const row of pickRows(state)) {
    const commit = commits[row.pick.index];
    if (!commit) continue;
    const player = row.player;
    items.push({
      id: commit.id + '-' + row.pick.index, at: commit.at, kind: 'Draft',
      title: 'Pick ' + row.label + ' · ' + row.name,
      detail: [row.destination, player && player.position + ' · ' + player.nflTeam,
        row.source !== 'Manager' && row.source].filter(Boolean).join(' · '),
    });
  }

  // Use published results only. Later box scores under review cannot change
  // the winner shown here until the correction has actually been applied.
  for (const match of state.matchups) {
    if (match.settledAt == null || !match.scoreAtSettlement) continue;
    if (state.liveWeek) {
      const names = match.teamIds.map(id => state.teams.find(team => team.id === id)?.name);
      items.push({ id: 'result-' + match.id, kind: 'Results', at: match.settledAt,
        title: names.join(' vs '), detail: 'Week 16 · Final · ' + match.scoreAtSettlement.map(s => s.toFixed(2)).join(' – '),
        game: { round: 1, number: state.matchups.indexOf(match) + 1 } });
      continue;
    }
    if (!match.winnerTeamId) continue;
    const index = match.teamIds.indexOf(match.winnerTeamId);
    const names = match.teamIds.map(id => state.teams.find(team => team.id === id)?.name);
    const scores = match.scoreAtSettlement.map(score => score.toFixed(2));
    const number = state.matchups.filter(m => m.round === match.round).indexOf(match) + 1;
    const correction = match.correction;
    const status = match.status === 'review' ? 'Under review' : correction?.status === 'applied' ? 'Corrected'
      : correction?.status === 'kept' ? 'Result kept' : match.manualResolution ? 'Commissioner decision'
      : scores[0] === scores[1] ? 'Tiebreak' : '';
    items.push({
      id: 'result-' + match.id, kind: 'Results',
      at: correction?.status === 'applied' ? correction.detectedAt : match.settledAt,
      title: names[index] + (match.round === 4 ? ' won the Super Bowl' : ' advanced'),
      detail: [matchLabel(match.round), scores[index] + '–' + scores[1 - index] + ' vs ' + names[1 - index], status]
        .filter(Boolean).join(' · '),
      game: { round: match.round, number },
    });
  }
  return items.reverse().sort((a, b) => b.at - a.at);
}
