import { createHash } from 'node:crypto';
import {
  actSeasonDraft, advanceSeasonDraft, SeasonDraftError, seasonDraftTurn, seasonDraftView, startSeasonDraft,
  recordSampleResult, SampleResultError, type SampleRules, type SampleResult,
  type SeasonDraft, type SeasonDraftCommand, type SeasonDraftMode,
} from '@howieszn/domain';
import { query, type Steps } from './platform-db.ts';
import { canonical, RequestError } from './validation.ts';

function invalid(): never {
  throw new RequestError(400, 'INVALID_REQUEST', 'Check the draft action and try again.');
}
function denied(): never {
  throw new RequestError(403, 'FORBIDDEN', 'You don’t have access to this draft action.');
}
function conflict(message: string): never {
  throw new RequestError(409, 'DRAFT_CHANGED', message);
}

export type SampleScoreCommand = SampleResult & { type: 'result'; revision: number; rules: SampleRules };
// v8 snapshots without a scorebook remain valid. The first accepted final
// fixes the rules for that season. Never put a sample score in the NFL store.
export type SavedDraft = SeasonDraft & { scorebook?: { rules: SampleRules; results: SampleResult[] } };

function parseCommand(value: unknown): SeasonDraftCommand | SampleScoreCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const raw = value as Record<string, unknown>;
  const { type, revision, assetId, assetIds, expectedQueue, seconds, deadline, style, autoFinish } = raw;
  const fields = Object.keys(raw).length;
  if (type === 'start') {
    if (fields !== 5 || typeof seconds !== 'number' || ![0,30,60,120,3600,86400].includes(seconds) ||
      !(deadline === null || (typeof deadline === 'number' && Number.isSafeInteger(deadline) && deadline > 0 && deadline < Date.UTC(10000, 0, 1))) ||
      (style !== 'linear' && style !== 'snake') || typeof autoFinish !== 'boolean') invalid();
    return { type, seconds, deadline, style, autoFinish };
  }
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) invalid();
  if (type === 'result') {
    const { gameId, homeScore, awayScore, rules } = raw;
    const score = (s: unknown): s is number => typeof s === 'number' && Number.isInteger(s) && s >= 0 && s <= 999;
    if (fields !== 6 || typeof gameId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(gameId) ||
      !score(homeScore) || !score(awayScore) || (rules !== 'spread' && rules !== 'outright')) invalid();
    return { type, revision, gameId, homeScore, awayScore, rules };
  }
  const valid = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 80;
  if (type === 'pick' && fields === 3 && valid(assetId)) return { type, revision, assetId };
  const list = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 256 && value.every(valid);
  if (type === 'queue' && fields === 4 && list(assetIds) && list(expectedQueue)) {
    return { type, revision, assetIds, expectedQueue };
  }
  if ((type === 'auto' || type === 'resume' || type === 'pause') && fields === 2) return { type, revision };
  invalid();
}

function score(draft: SavedDraft, cmd: SampleScoreCommand): SavedDraft {
  if (draft.status !== 'complete') conflict('Finish the draft before recording a score.');
  const { gameId, homeScore, awayScore, rules } = cmd;
  if (draft.mode === 'season-long' && rules !== 'outright') invalid();
  if (draft.scorebook && draft.scorebook.rules !== rules) conflict('Scoring is locked after the first final.');
  const previous = draft.scorebook?.results ?? [];
  const final = previous.find(r => r.gameId === gameId);
  if (final && final.homeScore === homeScore && final.awayScore === awayScore) return draft;
  if (cmd.revision !== draft.revision) conflict('The results changed. Check the latest scores before submitting.');
  const results = recordSampleResult(draft, previous, rules, { gameId, homeScore, awayScore });
  return { ...draft, revision: draft.revision + 1, scorebook: { results, rules } };
}

function* save(id: string, draft: SavedDraft): Steps<void> {
  const next = Math.min(draft.turnEndsAt ?? Infinity, draft.deadline ?? Infinity);
  const turn = seasonDraftTurn(draft);
  yield query(`INSERT INTO season_drafts(season_id,state_json,status,turn_id,next_event_at) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(season_id) DO UPDATE SET state_json=excluded.state_json,status=excluded.status,
    turn_id=excluded.turn_id,next_event_at=excluded.next_event_at`,
    id, JSON.stringify(draft), draft.status, turn, turn && Number.isFinite(next) ? next : null);
}

// The directory only needs to read the full board if a scheduled event has
// elapsed in a season the viewer can access.
export function* catchUpDraft(id: string, now: number): Steps<{ phase: string; turn: string | null }> {
  const [row] = yield query('SELECT state_json FROM season_drafts WHERE season_id=$1', id);
  const draft = advanceSeasonDraft(JSON.parse(String(row.state_json)), now);
  yield* save(id, draft);
  return { phase: draft.status, turn: seasonDraftTurn(draft) };
}

// The draw is frozen at start. Never give a replacement player a previous
// manager's seat or let a removed player's private queue direct future picks.
export function* forgetDraftQueue(id: string, memberId: string, now: number): Steps<void> {
  const [row] = yield query('SELECT state_json FROM season_drafts WHERE season_id=$1', id);
  if (row) {
    const draft = advanceSeasonDraft(JSON.parse(String(row.state_json)), now);
    draft.queues[memberId] = [];
    yield* save(id, draft);
  }
}

// Run under the same transaction lock as membership changes. Authorization must
// precede receipt lookup, including when retrying a previously accepted command.
export function* seasonDraftRequest(id: string, admin: boolean, account: string | undefined,
  body: Record<string, unknown>, now: number): Steps<object> {
  const [row] = yield query(`SELECT s.capacity,c.mode,m.id AS member_id,d.state_json
    FROM platform_seasons s JOIN platform_competitions c ON c.id=s.competition_id
    LEFT JOIN platform_memberships m ON m.season_id=s.id AND m.account_id=$1 AND m.removed_at IS NULL
    LEFT JOIN season_drafts d ON s.id=d.season_id
    WHERE s.id=$2 AND ($3=1 OR m.id IS NOT NULL)`, account ?? null, id, admin ? 1 : 0);
  if (!row) denied();
  const memberId = admin ? null : String(row.member_id);
  const actor = memberId ?? 'commissioner';
  const saved: SavedDraft | null = row.state_json ? JSON.parse(String(row.state_json)) : null;
  let draft: SavedDraft | null = saved && advanceSeasonDraft(saved, now);
  const seats = !draft ? yield query(`SELECT id,name FROM platform_memberships
    WHERE season_id=$1 AND removed_at IS NULL ORDER BY joined_at,id`, id) : [];
  const members = seats.map(seat => ({ id: String(seat.id), name: String(seat.name) }));
  const writing = Object.keys(body).length !== 2;
  let duplicate = false;
  if (writing) {
    const { commandId } = body;
    if (Object.keys(body).length !== 4 || typeof commandId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(commandId)) invalid();
    const cmd = parseCommand(body.command);
    if (admin === (cmd.type === 'pick' || cmd.type === 'queue')) denied();
    const hash = createHash('sha256').update(canonical(cmd)).digest('hex');
    const [receipt] = yield query(`SELECT payload_hash FROM season_draft_receipts
      WHERE season_id=$1 AND actor_id=$2 AND command_id=$3`, id, actor, commandId);
    if (receipt) {
      if (receipt.payload_hash !== hash) conflict('That request was already used for another action.');
      duplicate = true;
    } else {
      try {
        if (cmd.type === 'start') {
          if (draft) conflict('The draft has already started.');
          if (seats.length !== Number(row.capacity)) conflict('Fill all manager spots before starting.');
          draft = startSeasonDraft(row.mode as SeasonDraftMode, members, cmd, now);
          yield query('UPDATE platform_seasons SET invite_hash=NULL,invite_expires=NULL WHERE id=$1', id);
          yield query('DELETE FROM friend_openings WHERE season_id=$1', id);
        } else {
          if (!draft) conflict('Wait for the commissioner to start the draft.');
          if (cmd.type === 'result') {
            const updated = score(draft, cmd);
            duplicate = updated === draft;
            draft = updated;
          } else draft = actSeasonDraft(draft, cmd, memberId, now);
        }
      } catch (error) {
        if (error instanceof SeasonDraftError || error instanceof SampleResultError) conflict(error.message);
        throw error;
      }
      yield* save(id, draft);
      yield query(`INSERT INTO season_draft_receipts(season_id,actor_id,command_id,payload_hash)
        VALUES($1,$2,$3,$4)`, id, actor, commandId, hash);
    }
  }
  // Advance the clock on reads/replays too, even after a server restart. No
  // browser can set the timestamp or unilaterally award itself a late pick.
  if ((!writing || duplicate) && draft && draft.revision !== saved?.revision) yield* save(id, draft);
  if (!draft) return { now, memberId, draft: null, members };
  const { scorebook, ...board } = draft;
  const scoring = board.status === 'complete' ? scorebook ??
    { results: [], rules: board.mode === 'bracket' ? 'spread' : 'outright' } : {};
  return { now, memberId, draft: seasonDraftView(board, memberId), ...scoring, ...(writing && { duplicate }) };
}
