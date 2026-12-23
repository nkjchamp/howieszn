import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { applyCommand, createNflLeague, draftScheduleCutoff, type LeagueState } from '@howieszn/domain';
import { browserAccess, managerLeague } from './access.ts';
import { createDraftClock } from './draft-clock.ts';
import { createDraftCheckIns } from './draft-check-ins.ts';
import { nflService, type NflSource } from './nfl-service.ts';
import type { preparePreview } from './preview.ts';
import { DEFAULT_LEAGUE_ID, verifyCommandRevision, VIEWER_ID } from './store.ts';
import type { LeagueStorage } from './storage.ts';
import { type CommandRequest, RequestError, validateCreation } from './validation.ts';

export interface Room {
  id: string;
  readonly rehearsal: boolean;
  store: LeagueStorage;
  clock: ReturnType<typeof createDraftClock>;
  checkIns: ReturnType<typeof createDraftCheckIns>;
  access: ReturnType<typeof browserAccess>;
  feedIssue: boolean;
}

export function leagueRooms(root: LeagueStorage, preview: ReturnType<typeof preparePreview> | null,
  secure: boolean, now: () => number, source: NflSource | undefined,
  broadcast: (id: string, revision: number) => void) {
  const rooms = new Map<string, Room>();
  const nfl = source && nflService(source, now, publish);
  function register(id: string, store: LeagueStorage, rehearsal = false) {
    const room = {
      id, store, rehearsal, access: browserAccess(store, preview, secure, now, id), feedIssue: false,
      clock: createDraftClock(store, now, revision => broadcast(id, revision)),
      checkIns: createDraftCheckIns(),
    };
    rooms.set(id, room);
    return room;
  }
  const home = register(DEFAULT_LEAGUE_ID, root);
  function feed(room: Room) {
    if (!nfl || room === home || room.rehearsal) return {};
    const status = nfl.status();
    return { feed: { ...status, unavailable: status.unavailable || room.feedIssue } };
  }
  function syncCommand(state: LeagueState) {
    const field = nfl!.field();
    const { games, stats } = nfl!.playoffs();
    return { type: 'nfl.sync' as const, games, stats,
      ...(field.asOf >= (state.nfl?.asOf ?? 0) && { field }) };
  }
  async function sync(room: Room) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await room.store.load();
      if (current.nfl?.season !== nfl!.field().season || current.fixture) return;
      try {
        const result = await room.store.command({
          commandId: randomUUID(), expectedRevision: current.revision, command: syncCommand(current),
        });
        room.feedIssue = false;
        if (result.changed) room.clock.schedule(result.envelope.state);
        // Clients also need fresh feed timestamps during scoreless stretches.
        broadcast(room.id, result.envelope.state.revision);
        return;
      } catch (error) {
        if (!(error instanceof RequestError && error.code === 'REVISION_CONFLICT')) throw error;
      }
    }
    throw new Error('League is busy');
  }
  async function publish() {
    for (const room of rooms.values()) {
      if (room === home || room.rehearsal) continue;
      try { await sync(room); }
      catch {
        room.feedIssue = true;
        broadcast(room.id, 0);
        console.error('NFL update deferred. The last saved league scores remain in place.');
      }
    }
  }
  function checkSchedule(pendingStatus: 409 | 503 = 503) {
    if (!nfl) return;
    // 2026 season Wild Card weekend opens January 16 in Eastern time.
    // A cold start or provider outage cannot reopen an already closed draft.
    const games = nfl.playoffs().games;
    if (games.some(g => g.status !== 'scheduled' || g.startsAt <= now())) {
      throw new RequestError(409, 'SEASON_STARTED', 'Drafts and team assignments closed at the first NFL playoff kickoff.');
    }
    if (nfl.field().season === 2026 && now() >= Date.UTC(2027, 0, 16, 5) &&
        (games.filter(g => g.round === 1).length !== 6 || !nfl.status().lastSuccess || nfl.status().unavailable)) {
      throw new RequestError(pendingStatus, 'SCHEDULE_PENDING', 'Waiting for the confirmed playoff schedule. Check back before kickoff.');
    }
  }
  return {
    home, feed, nfl, checkSchedule, byId: (id: string) => rooms.get(id),
    async prepareRefresh(room: Room, input: CommandRequest) {
      // Never hold a league lock across an upstream request. The write still
      // checks the session, receipt, revision, lobby and kickoff atomically.
      const state = await room.store.load();
      if (await room.store.hasReceipt?.(VIEWER_ID, input.commandId)) return;
      verifyCommandRevision(state, input, VIEWER_ID);
      if (!state.nfl || state.fixture) throw new RequestError(400, 'NOT_NFL', 'The demo uses sample teams. Open an NFL league to refresh the field.');
      if (state.phase !== 'setup' || state.draft.status !== 'lobby') {
        throw new RequestError(400, 'RULES_LOCKED', 'Refresh playoff teams before starting the draft.');
      }
      if (!room.rehearsal) {
        checkSchedule(409);
        if (now() >= (draftScheduleCutoff(state) ?? Infinity)) {
          throw new RequestError(409, 'DRAFT_CLOSED', 'Playoff teams are locked after the first kickoff.');
        }
      }
      const unavailable = () => new RequestError(409, 'FIELD_UNAVAILABLE',
        'Couldn’t get the latest playoff teams. Your saved field is unchanged. Try again in a few minutes.');
      if (!nfl || state.nfl.season !== nfl.field().season) throw unavailable();
      const field = await nfl.freshField().catch(() => { throw unavailable(); });
      input.command = { type: 'nfl.refresh', field };
    },
    async restore() {
      const states = new Map<Room, LeagueState>([[home, await root.load()]]);
      for (const { id } of await root.listLeagues?.() ?? []) {
        if (id === home.id) continue;
        const store = await root.openLeague?.(id);
        if (!store) throw new Error('A saved league could not be opened.');
        const state = await store.load();
        states.set(register(id, store, state.rehearsal), state);
      }
      return () => {
        for (const [room, state] of states) room.clock.schedule(state);
        nfl?.start();
      };
    },
    sessionRoom(request: IncomingMessage) {
      return rooms.get(managerLeague(request, secure) ?? home.id) ?? home;
    },
    route(request: IncomingMessage, joining = false) {
      const id = new URL(request.url ?? '/', 'http://localhost').searchParams.get('league');
      const existing = managerLeague(request, secure);
      const room = rooms.get(id ?? (joining ? null : existing) ?? home.id);
      if (!room) throw new RequestError(404, 'LEAGUE_NOT_FOUND', 'This league link is unavailable.');
      if (!joining && existing && room.id !== existing) throw new RequestError(403, 'FORBIDDEN', 'Open your own league to continue.');
      return room;
    },
    async list() {
      if (!nfl || !root.listLeagues) throw new RequestError(503, 'UNAVAILABLE', 'League creation is unavailable.');
      const { players, ...field } = nfl.field();
      return { leagues: await root.listLeagues(), field, playerCount: players.length };
    },
    async create(input: unknown) {
      if (!nfl || !root.createLeague) throw new RequestError(503, 'UNAVAILABLE', 'League creation is unavailable.');
      const options = validateCreation(input);
      if (!options.rehearsal) checkSchedule();
      const id = randomUUID();
      const state = createNflLeague({ ...options, id, field: nfl.field(), now: now() });
      // Rehearsals can request a new player pool before drafting. All scores,
      // kickoffs and eliminations belong to that room's simulated postseason.
      const seeded = state.rehearsal ? state : applyCommand(state, syncCommand(state), { actorId: VIEWER_ID, now: now() });
      const room = register(id, await root.createLeague(seeded), seeded.rehearsal);
      room.clock.schedule(seeded);
      return { id };
    },
    async close() {
      for (const room of rooms.values()) room.checkIns.end();
      await nfl?.close();
      await Promise.all(Array.from(rooms.values(), room => room.clock.close()));
    },
  };
}
