// Private solo page only. Never save imported archives, credentials or multiplayer state.
import { advanceSeasonDraft, sampleBoard, validateSeasonDraftSetup, type SeasonDraftPlan, type LeagueState } from '@howieszn/domain';
import { examples, fresh, opening, pastScores, summer, type Drafts, type Room, type Scores } from './sampleLeagues.ts';
import { winter } from './playoffRunModel.ts';

export const progressKey = 'howieszn.solo.v1';
export const winterId = winter.id + '-' + winter.year;
export type Progress = {
  role: string; sharing: number[]; rooms: Room[]; all: Drafts; scores: Scores;
  plans: Record<string, SeasonDraftPlan | undefined>;
  season?: string; playoffs?: LeagueState; matchup?: string;
};

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function advanceClocks(all: Drafts, now: number) {
  let updated = all;
  for (const [id, draft] of Object.entries(all)) {
    if (!draft) continue;
    const next = advanceSeasonDraft(draft, now);
    if (next === draft) continue;
    if (updated === all) updated = { ...all };
    updated[id] = next;
  }
  return updated;
}

export function saveProgress(progress: Progress, storage?: Store) {
  try {
    const { role, sharing, rooms, all, plans, scores, season, playoffs, matchup } = progress;
    // Rebuild the directory from the bundled fixtures. Only the optional summer seat varies.
    const seat = rooms.find(r => r.id === opening.id)?.members[0];
    (storage ?? sessionStorage).setItem(progressKey, JSON.stringify({
      role, sharing, seat, all, plans, scores, season, playoffs, matchup,
    }));
    return true;
  } catch {
    // A stale checkpoint would silently undo a confirmed decision on the next refresh.
    try { (storage ?? sessionStorage).removeItem(progressKey); } catch { /* blocked storage */ }
    return false;
  }
}

export function loadProgress(storage?: Store, now = Date.now()): Progress {
  try {
    const raw = (storage ?? sessionStorage).getItem(progressKey);
    if (raw) {
      const { role, sharing, seat, all, plans: saved, scores, season, playoffs, matchup } =
        JSON.parse(raw) as Progress & { seat?: Room['members'][number] };
      const admin = role === 'Commissioner';
      if (!admin && role !== 'Lee' && role !== 'Morgan') throw Error();
      if (!Array.isArray(sharing) || !sharing.every(Number.isInteger)) throw Error();
      if (seat && (![0, 1].includes(seat.player) || !seat.name.trim() || seat.name.length > 32)) throw Error();
      const rooms = seat ? [...examples, summer(seat.player, seat.name)] : examples;
      if (Object.keys(all).length !== rooms.length) throw Error();
      const plans: Progress['plans'] = {};
      for (const r of rooms) {
        const d = all[r.id], ledger = scores[r.id];
        if (d === null && !ledger && r.year === 2027) {
          const plan = saved?.[r.id];
          if (plan && Number.isSafeInteger(plan.revision)) {
            // Old meeting times and deadlines can be edited when the room reopens.
            try { plans[r.id] = { ...validateSeasonDraftSetup(r.mode, plan, 0, true), revision: plan.revision }; }
            catch { /* Ignore a broken setup without losing the other games. */ }
          }
          continue;
        }
        if (!d || d.mode !== r.mode || d.members.length !== r.members.length
          || !d.members.every((m, i) => m.id === r.members[i].id && Array.isArray(d.queues[m.id]))
          || !['running', 'paused', 'complete', 'closed'].includes(d.status)
          || !Array.isArray(d.picks) || !Array.isArray(d.assets)) throw Error();
        if (d.status === 'complete') sampleBoard(d, ledger?.results ?? [], ledger?.rules ?? 'outright');
        else if (ledger) throw Error();
      }
      if (playoffs && (playoffs.id !== winter.id || !playoffs.rehearsal || playoffs.liveWeek ||
        ![1,2,3,4].includes(playoffs.round) || playoffs.teams.length !== 16 ||
        !playoffs.matchups.some(m => m.round === playoffs.round))) throw Error();
      const visible = season === winterId ? role !== 'Morgan' :
        rooms.some(r => r.id === season && (admin || r.members.some(m => m.player === (role === 'Lee' ? 0 : 1))));
      return { role, sharing, rooms, plans, all: advanceClocks(all, now), scores, playoffs, matchup,
        season: visible ? season : undefined };
    }
  } catch { /* Inaccessible or obsolete tab. The new save replaces the unusable one. */ }
  return { role: 'Lee', sharing: [0,2,3,4,5,6], rooms: examples, plans: {}, all: fresh(), scores: pastScores() };
}
