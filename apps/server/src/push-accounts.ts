import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { query, type Steps } from './platform-db.ts';
import { authenticate, viewerFor, type Identity, type Result } from './platform.ts';
import { RequestError } from './validation.ts';

type Snapshot = {
  room: string; seat: number;
  game: {
    schedulePending?: boolean;
    draftPlans?: { opening?: { scheduledAt?: number | null }; playoff?: { scheduledAt?: number | null } };
    deadline?: number | null; paused?: boolean; pickDeadline?: number | null;
    phase: string; label: string; season: number; week: number; round: number;
    config: { count: number; maxManagers?: number };
    managers: { name: string; bot: boolean }[];
    turns: { seat: number }[]; picks: unknown[];
  };
};

export type PushHome = {
  serve(req: IncomingMessage, res: ServerResponse, path: string,
    resolveSeat: (id: string, viewer: string) => Promise<string>,
    prepareClaim: (viewer: string, hash: string, room: string) => Promise<{ username: string; save: () => Promise<string> }>): Promise<boolean>;
  lookup(hash: string): Promise<Snapshot | null | undefined>;
};
type Transact = <T>(steps: Steps<T>) => T | Promise<T>;
type Link = { id: string; hash: string };
function denied(): never {
  throw new RequestError(403, 'MEMBER_REQUIRED', 'Sign in to the account that owns this spot.');
}

function* owner(identity: Identity, viewer: string | undefined, now: number): Steps<{ account: string; username: string }> {
  const actor = yield* authenticate(identity, now, false);
  if (!actor.username || !actor.account || !viewer || viewerFor(actor, identity) !== viewer) denied();
  // The public seat uses the chosen name, never the internal phone-account handle.
  return { account: actor.account, username: actor.phoneOnly ? actor.name! : actor.username };
}

export function* resolveSeat(identity: Identity, viewer: string, now: number, id: string): Steps<string> {
  const { account } = yield* owner(identity, viewer, now);
  const [row] = yield query('SELECT seat_hash FROM platform_push_links WHERE id=$1 AND account_id=$2', id, account);
  if (!row) denied();
  return String(row.seat_hash);
}

function* links(identity: Identity, viewer: string | undefined, now: number): Steps<Link[]> {
  const { account } = yield* owner(identity, viewer, now);
  const rows = yield query('SELECT id,seat_hash FROM platform_push_links WHERE account_id=$1 ORDER BY id', account);
  return rows.map(row => ({ id: String(row.id), hash: String(row.seat_hash) }));
}

function* attach(identity: Identity, viewer: string, now: number, hash: string, room: string): Steps<string> {
  const { account } = yield* owner(identity, viewer, now);
  // No raw code, nickname, invitation or roster in the account store.
  yield query(`INSERT INTO platform_push_links(id,account_id,seat_hash,room_hash)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, randomUUID(), account, hash, room);
  const [link] = yield query('SELECT id FROM platform_push_links WHERE seat_hash=$1 AND account_id=$2', hash, account);
  if (!link) throw new RequestError(409, 'ALREADY_LINKED', 'This spot or league is already connected. Check your account.');
  // Use the same account-scoped address as My leagues on a reload.
  // The identifier alone grants no access.
  return String(link.id);
}

// Validate the session shown on the form before allocating a seat. Never
// hold an account transaction across an NFL request or a pilot database write.
export async function preparePushClaim(transact: Transact, identity: Identity, viewer: string,
  clock: () => number, hash: string, room: string) {
  const username = await transact((function* (): Steps<string> {
    const actor = yield* owner(identity, viewer, clock());
    const [prior] = yield query('SELECT seat_hash FROM platform_push_links WHERE account_id=$1 AND room_hash=$2', actor.account, room);
    if (prior && prior.seat_hash !== hash) {
      throw new RequestError(409, 'ALREADY_LINKED', 'Open your existing seat in My leagues.');
    }
    return actor.username;
  })());
  // Only the pilot calls this after it has committed or replayed the claim.
  // attach validates the same session again and is idempotent on retries.
  return { username, save: async () => transact(attach(identity, viewer, clock(), hash, room)) };
}

function* detach(identity: Identity, viewer: string, now: number, id: string, hash: string, room: string): Steps<Result> {
  const { account } = yield* owner(identity, viewer, now);
  const [deleted] = yield query(`DELETE FROM platform_push_links
    WHERE account_id=$1 AND id=$2 AND seat_hash=$3 AND room_hash=$4 RETURNING id`, account, id, hash, room);
  if (!deleted) denied();
  return { data: { ok: true } };
}

export async function changePushLink(push: PushHome | undefined, transact: Transact, identity: Identity,
  viewer: string | undefined, clock: () => number, input: unknown): Promise<Result> {
  if (!push || !viewer) denied();
  const body = input as Record<string, unknown>;
  const unlinkId = body.action === 'unlink-push' && typeof body.id === 'string' ? body.id : undefined;
  if ((body.action !== 'link-push' && !unlinkId) ||
      typeof body.code !== 'string' || !/^[\w-]{43}$/.test(body.code)) {
    throw new RequestError(400, 'INVALID_CODE', 'Enter the private recovery code from Playoff Push.');
  }
  const hash = createHash('sha256').update('seat:' + body.code).digest('hex');
  // Account access alone may be the manager's only way back into a league.
  // Require a working, independent credential for this exact seat before unlinking.
  if (unlinkId) {
    const expected = await transact(resolveSeat(identity, viewer, clock(), unlinkId));
    if (hash !== expected) throw new RequestError(400, 'INVALID_CODE', 'Enter the recovery code for this league and seat.');
  } else await transact(owner(identity, viewer, clock()));
  // Separately verify the pilot's own seat credential. Never hold a transaction
  // while waiting on the other database. Authenticate again at commit.
  const seat = await push.lookup(hash);
  if (!seat || seat.game.managers[seat.seat]?.bot !== false) {
    throw new RequestError(404, 'INVALID_CODE', 'Check your Playoff Push recovery code and try again.');
  }
  if (unlinkId) return transact(detach(identity, viewer, clock(), unlinkId, hash, seat.room));
  const id = await transact(attach(identity, viewer, clock(), hash, seat.room));
  return { data: { ok: true, id } };
}

// Directory reads never advance a draft. At kickoff the next room request
// will fill every remaining pick, even when the clock was paused.
function directoryPhase(game: Snapshot['game'], now: number) {
  if (game.phase === 'champion') return 'archived';
  const kickoff = game.deadline != null && game.deadline <= now;
  if (game.phase === 'lobby' && kickoff) return 'closed';
  if (game.phase !== 'draft' && game.phase !== 'supplemental') return game.phase;
  if (kickoff) return game.phase === 'draft' ? 'week' : 'playoff';
  return game.paused ? 'paused' : game.phase;
}

function card(link: Link, snapshot: Snapshot, now: number) {
  const { game, seat } = snapshot;
  if (game.managers[seat]?.bot !== false) return;
  const phase = directoryPhase(game, now);
  const drafting = phase === 'draft' || phase === 'supplemental';
  const yourPick = drafting && (game.pickDeadline == null || game.pickDeadline > now) && game.turns[game.picks.length]?.seat === seat;
  const pickDueAt = yourPick ? Math.min(game.deadline ?? Infinity, game.pickDeadline ?? Infinity) : Infinity;
  const draftAt = phase === 'lobby' ? game.draftPlans?.opening?.scheduledAt
    : phase === 'cut' ? game.draftPlans?.playoff?.scheduledAt : null;
  const id = link.id;
  const count = game.managers.filter(m => !m.bot).length;
  return { id, name: game.label, seasons: [{
    id, leagueId: id, mode: 'playoffs', name: 'Playoff Push', year: game.season,
    href: '/push?seat=' + id, footballType: 'push', week: game.week,
    phase, playoffRound: game.round + 1,
    yourPick, ...(Number.isFinite(pickDueAt) && { pickDueAt }),
    ...(draftAt && { draftAt }),
    // The provisional Week 18 safety cutoff is never a published NFL kickoff.
    ...(phase === 'lobby' && (game.schedulePending ? { pendingKickoff: true } :
      game.deadline != null && { kickoffAt: game.deadline })),
    capacity: game.phase === 'lobby' ? game.config.maxManagers ?? game.config.count : count, count,
  }] };
}

export async function includePush(result: Result, push: PushHome, transact: Transact, identity: Identity, now: number) {
  const data = result.data as { username?: string; groups: unknown[]; pushEnabled?: boolean; pushUnavailable?: boolean };
  data.pushEnabled = true;
  if (!data.username) return;
  const saved = await transact(links(identity, result.viewerTag, now));
  // A pilot outage must not hide the other games or remove any links.
  const rows = await Promise.allSettled(saved.map(async link => {
    const seat = await push.lookup(link.hash);
    return seat && card(link, seat, now);
  }));
  for (const row of rows) {
    if (row.status === 'fulfilled' && row.value) data.groups.push(row.value);
    else data.pushUnavailable = true;
  }
}
