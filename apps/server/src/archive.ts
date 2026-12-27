import { changeArchive, DomainError, type ArchiveChange, type LeagueArchive } from '@howieszn/domain';
import { query, type Steps } from './platform-db.ts';
import { RequestError } from './validation.ts';

// All reads and changes run inside the serialized platform transaction on
// both adapters. A stale preview must be reviewed again, even after an undo.
export function* leagueArchive(id: string, edit?: { revision: number; change: ArchiveChange }): Steps<LeagueArchive> {
  const [row] = yield query(`SELECT a.revision,a.batches_json FROM platform_competitions c
    LEFT JOIN league_archives a ON a.competition_id=c.id WHERE c.id=$1 AND c.mode='season-long'`, id);
  if (!row) throw new RequestError(404, 'LEAGUE_NOT_FOUND', 'Choose a Season Long league.');
  const current: LeagueArchive = row.revision == null ? { revision: 0, batches: [] } :
    { revision: Number(row.revision), batches: JSON.parse(String(row.batches_json)) };
  if (!edit) return current;
  if (edit.revision !== current.revision) {
    throw new RequestError(409, 'ARCHIVE_CHANGED', 'History changed in another tab. Reload and review the import again.');
  }
  let next: LeagueArchive;
  try {
    next = changeArchive(current, edit.change);
  } catch (e) {
    if (!(e instanceof DomainError)) throw e;
    throw new RequestError(e.code === 'INVALID_HISTORY' ? 400 : 409, e.code, e.message);
  }
  if (current !== next) {
    yield query(`INSERT INTO league_archives(competition_id,revision,batches_json) VALUES($1,$2,$3)
      ON CONFLICT(competition_id) DO UPDATE SET revision=excluded.revision,batches_json=excluded.batches_json`,
      id, next.revision, JSON.stringify(next.batches));
  }
  return next;
}
