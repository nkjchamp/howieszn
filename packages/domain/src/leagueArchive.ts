import { reviewHistory, type HistoryBatch } from './history.ts';
import { DomainError } from './types.ts';

export type LeagueArchive = { revision: number; batches: HistoryBatch[] };
export type ArchiveChange = { rows: unknown } | { batchId: number };
export const MAX_ARCHIVE_ROWS = 5000;

// League history has its own revision. Never rebuild it from a current draft,
// infer links between years, or write imported scores into the friend ledger.
export function changeArchive(archive: LeagueArchive, change: ArchiveChange): LeagueArchive {
  const revision = archive.revision + 1;
  if ('batchId' in change) {
    const batches = archive.batches.filter(b => b.id !== change.batchId);
    if (batches.length === archive.batches.length) {
      throw new DomainError('UNKNOWN_BATCH', 'Choose an existing import to undo.');
    }
    return { revision, batches };
  }
  if (!Array.isArray(change.rows)) throw new DomainError('INVALID_HISTORY', 'Choose matchup rows to review.');
  const current = archive.batches.flatMap(b => b.rows);
  // reviewHistory validates every row again, including structured API requests.
  const { additions, conflicts } = reviewHistory(current, change.rows);
  if (conflicts.length) throw new DomainError('HISTORY_CONFLICT', conflicts[0]);
  if (current.length + additions.length > MAX_ARCHIVE_ROWS) {
    throw new DomainError('HISTORY_FULL', 'A rehearsal league can store up to 5,000 matchups.');
  }
  if (!additions.length) return archive;
  return { revision, batches: [...archive.batches, { id: revision, rows: additions }] };
}
