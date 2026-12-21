import { draftScheduleCutoff, type LeagueState, type NflField } from '@howieszn/domain';

export type CommissionerView = 'tools' | 'bracket' | 'field' | 'reset';

export function commissionerAccess(state: LeagueState, now: number) {
  const cutoff = draftScheduleCutoff(state);
  const closed = !state.rehearsal && !state.fixture &&
    (state.round > 1 || state.phase === 'archived' || (cutoff !== null && now >= cutoff));
  const lobby = state.draft.status === 'lobby';
  return {
    reset: !closed && !lobby,
    field: !!state.nfl && lobby && !closed,
    bracket: lobby && !closed,
    closed,
  };
}

type Field = Omit<NflField, 'players'>;
export function fieldChanges(before: Field, after: Field) {
  const prior = new Map(before.teams.map(t => [t.code, t.seed]));
  const current = new Set(after.teams.map(t => t.code));
  const added = after.teams.filter(t => !prior.has(t.code)).map(t => t.code);
  const removed = before.teams.filter(t => !current.has(t.code)).map(t => t.code);
  const moved = after.teams.filter(t => prior.has(t.code) && prior.get(t.code) !== t.seed);
  const changes = [];
  if (added.length) changes.push(added.join(', ') + ' in', removed.join(', ') + ' out');
  if (moved.length) changes.push(moved.length + (moved.length === 1 ? ' seed changed' : ' seeds changed'));
  if (before.projected && !after.projected) changes.push('Field confirmed');
  return changes.join(' · ') || 'Same teams and seeds';
}
