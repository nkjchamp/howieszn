import { SEASON_WEEKS, SLOTS, lineupRoster, swappedLineup, type SeasonDraft } from '@howieszn/domain';

/** Individual points include the bench. A missing score is unknown, never a zero. */
export function lineupCompare(draft: SeasonDraft, memberId: string, week: number) {
  const season = draft.lineupSeason;
  const current = season?.lineups[memberId];
  if (draft.seasonFormat !== 'lineup' || draft.status !== 'complete' || !season || !current ||
      week !== season.weeks.length + 1 || week > SEASON_WEEKS) return null;

  const recent = season.weeks.slice(-3);
  const span = !recent.length ? 'Draft rank' : recent.length === 1 ? 'Week 1 points'
    : 'Weeks ' + recent[0].week + '–' + (week - 1) + ' average';
  const roster = lineupRoster(draft, memberId);
  const players = new Map(roster.map(p => [p.id, p]));
  if (!SLOTS.every(slot => players.has(current[slot]))) return null;
  const starters = new Set(Object.values(current));
  const metrics = new Map(roster.map(p => {
    if (!recent.length) return [p.id, 'Rank #' + p.rank] as const;
    const scores = recent.map(w => w.scores[p.id]);
    if (!scores.every(Number.isFinite)) return [p.id, 'No data'] as const;
    const sum = scores.reduce((n, pts) => n + Math.round(pts * 100), 0);
    const average = Math.sign(sum) * Math.round(Math.abs(sum) / scores.length) / 100;
    return [p.id, average.toFixed(2) + (recent.length === 1 ? ' pts' : ' avg')] as const;
  }));

  const reserves = roster.filter(p => !starters.has(p.id)).map(reserve => {
    const options = SLOTS.flatMap(slot => {
      const starter = players.get(current[slot])!;
      // Use the same solver as the command. Moving a FLEX can open another slot.
      const next = swappedLineup(draft, memberId, starter.id, reserve.id);
      if (!next) return [];
      const destination = SLOTS.find(s => next[s] === reserve.id)!;
      const moves = SLOTS.flatMap(from => {
        const id = current[from];
        if (id === starter.id || next[from] === id) return [];
        return [{ player: players.get(id)!, from, to: SLOTS.find(s => next[s] === id)! }];
      });
      return [{ starter, slot, destination, moves }];
    });
    return { reserve, options };
  });
  return { span, metrics, reserves };
}
