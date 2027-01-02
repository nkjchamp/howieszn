import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { memberLogin } from '../src/member-login.ts';
import { GUEST_SECONDS, platformRequest, type Identity } from '../src/platform.ts';
import { query, type Steps } from '../src/platform-db.ts';
import { changePushLink, includePush, preparePushClaim, resolveSeat, type PushHome } from '../src/push-accounts.ts';
import { LeagueStore } from '../src/store.ts';

type Snapshot = NonNullable<Awaited<ReturnType<PushHome['lookup']>>>;
type Directory = {
  pushEnabled?: boolean; pushUnavailable?: boolean;
  groups: { id: string; name: string; seasons: {
    id: string; mode: string; phase: string; href?: string; capacity: number; count: number; yourPick?: boolean;
    draftAt?: number; pickDueAt?: number; pendingKickoff?: boolean; kickoffAt?: number;
    members?: { id: string; name: string }[];
  }[] }[];
};

const anonymous: Identity = { role: 'signed-out' };
const secret = () => randomBytes(32).toString('base64url');
const seatHash = (code: string) => createHash('sha256').update('seat:' + code).digest('hex');
const denied = { status: 403, code: 'MEMBER_REQUIRED' };
const duplicate = { status: 409, code: 'ALREADY_LINKED' };

function fixture(t: TestContext) {
  let time = Date.UTC(2026, 11, 27);
  const now = () => time;
  const db = new LeagueStore(':memory:', { now });
  t.after(() => db.close());
  const tx = <T>(steps: Steps<T>) => db.platformTransaction(steps);
  const send = (who: Identity, body?: unknown) => tx(platformRequest(who, body, now));
  const tag = (who: Identity) => send(who).viewerTag!;
  const seats = new Map<string, Snapshot>();
  const down = new Set<string>();
  const push: PushHome = {
    async serve() { throw Error('No requests to the live pilot in these tests.'); },
    async lookup(hash) {
      if (down.has(hash)) throw Error('Pilot unavailable');
      return seats.get(hash) ?? null;
    },
  };
  function room(label: string) {
    const room = randomBytes(32).toString('hex');
    const game: Snapshot['game'] = {
      phase: 'lobby', label, season: 2026, week: 17, round: 0,
      config: { count: 3, maxManagers: 32 }, turns: [], picks: [],
      managers: [{ name: 'Private host', bot: false }, { name: 'Private friend', bot: false }, { name: 'Empty', bot: true }],
    };
    const codes = game.managers.map((_, seat) => {
      const code = secret();
      seats.set(seatHash(code), { room, game, seat });
      return code;
    });
    return { room, game, codes };
  }
  function account(username: string) {
    const password = secret();
    return async (action: 'register' | 'login' = 'register'): Promise<Identity> => {
      const result = await memberLogin(anonymous, { action, username, password }, now, tag(anonymous), tx);
      return { role: 'guest', token: result.guestCookie };
    };
  }
  async function home(who: Identity) {
    const result = send(who);
    await includePush(result, push, tx, who, now());
    return result.data as Directory;
  }
  const link = (who: Identity, code: string, viewer = tag(who)) =>
    changePushLink(push, tx, who, viewer, now, { action: 'link-push', code });
  const unlink = (who: Identity, id: string, code?: unknown, viewer = tag(who)) =>
    changePushLink(push, tx, who, viewer, now, { action: 'unlink-push', id, code });
  const access = (who: Identity, id: string, viewer = tag(who)) => tx(resolveSeat(who, viewer, now(), id));
  return { tx, send, tag, account, room, push, home, link, unlink, access, down, seats, now,
    expire: () => { time += GUEST_SECONDS * 1000; } };
}

test('commissioners use their account username even if their existing display name differs', async t => {
  const { tx, now, tag, room, send, home } = fixture(t);
  const result = await memberLogin(anonymous, {
    action: 'register', username: 'Gridiron_Coach', displayName: 'Old nickname', password: secret(),
  }, now, tag(anonymous), tx);
  const creator: Identity = { role: 'guest', token: result.guestCookie };
  const league = room('Push');
  const claim = await preparePushClaim(tx, creator, tag(creator), now, seatHash(league.codes[0]), league.room);
  assert.equal(claim.username, 'gridiron_coach');
  for (const mode of ['bracket', 'season-long']) {
    send(creator, { action: 'create', name: mode, mode, capacity: 4, year: 2027 });
  }
  const leagues = (await home(creator)).groups;
  assert.equal(leagues.length, 2);
  for (const group of leagues) assert.equal(group.seasons[0].members?.[0].name, claim.username);
});

test('new Push seats save to the signed-in creator and invitee on every device without a second request', async t => {
  const { account, room, home, tx, tag, now } = fixture(t);
  const creator = account('commissioner'), friend = account('friend');
  const first = await creator(), second = await friend();
  const league = room('League on two devices');
  const prepare = (actor: Identity, seat: number, viewer = tag(actor)) =>
    preparePushClaim(tx, actor, viewer, now, seatHash(league.codes[seat]), league.room);
  await assert.rejects(prepare(first, 0, tag(second)), denied);
  await assert.rejects(prepare(anonymous, 1), denied);
  const { username, save } = await prepare(first, 0);
  assert.equal(username, 'commissioner');
  assert.deepEqual((await home(first)).groups, []);
  const id = await save();
  assert.equal(await (await prepare(first, 0)).save(), id);
  await assert.rejects(prepare(first, 1), duplicate);
  const other = await (await prepare(second, 1)).save();
  assert.notEqual(id, other);
  assert.deepEqual((await home(await creator('login'))).groups.map(g => g.id), [id]);
  assert.deepEqual((await home(await friend('login'))).groups.map(g => g.id), [other]);
});

test('a session change during league creation cannot attach the new seat to a different account', async t => {
  const { account, room, home, tx, tag, now, send } = fixture(t);
  const creator = account('coach');
  const first = await creator(), next = await account('next_user')();
  const league = room('Private league');
  const { save } = await preparePushClaim(tx, first, tag(first), now, seatHash(league.codes[0]), league.room);
  send(first, { action: 'sign-out' });
  await assert.rejects(save(), denied);
  assert.deepEqual((await home(next)).groups, []);
  assert.deepEqual((await home(await creator('login'))).groups, []);
});

test('linked Push seats follow the account across devices without exposing recovery codes or private rosters', async t => {
  const { account, room, home, send, link, access, tx } = fixture(t);
  const signIn = account('taylor');
  const phone = await signIn(), laptop = await signIn('login');
  const pilot = room('January pool');
  const [code] = pilot.codes;
  for (const mode of ['bracket', 'season-long']) {
    send(phone, { action: 'create', name: mode, mode, capacity: 4, year: 2027 });
  }
  const first = await link(phone, code);
  const again = await link(laptop, code);
  const directory = await home(laptop);
  assert.equal(directory.pushEnabled, true);
  assert.deepEqual(directory.groups.flatMap(g => g.seasons.map(s => s.mode)).sort(), ['bracket', 'playoffs', 'season-long']);
  const card = directory.groups.find(g => g.name === pilot.game.label)!;
  const [entry] = card.seasons;
  assert.deepEqual(first.data, { ok: true, id: card.id });
  assert.deepEqual(again.data, first.data);
  assert.equal(entry.href, '/push?seat=' + card.id);
  assert.equal(entry.count, 2);
  assert.equal(entry.capacity, 32);
  assert.equal(access(phone, card.id), seatHash(code));
  assert.equal(access(laptop, card.id), seatHash(code));
  const links = tx((function* (): Steps<object[]> { return yield query('SELECT * FROM platform_push_links'); })());
  assert.equal(links.length, 1);
  for (const value of [...pilot.codes, 'Private host', 'Private friend']) {
    assert.ok(!JSON.stringify([links, directory]).includes(value));
  }
  for (const value of [pilot.room, seatHash(code)]) assert.ok(!JSON.stringify(directory).includes(value));

  pilot.game.phase = 'draft';
  pilot.game.turns = [{ seat: 0 }, { seat: 1 }];
  const fresh = async () => (await home(laptop)).groups.find(g => g.id === card.id)!.seasons[0];
  assert.equal((await fresh()).yourPick, true);
  pilot.game.deadline = Date.UTC(2026, 11, 26);
  assert.equal((await fresh()).phase, 'week');
  assert.equal((await fresh()).yourPick, false);
  pilot.game.deadline = Date.UTC(2026, 11, 31);
  pilot.game.picks.push({ seat: 0 });
  assert.equal((await fresh()).yourPick, false);
  pilot.game.phase = 'champion';
  assert.equal((await fresh()).phase, 'archived');
});

test('My leagues only offers a pick while the manager can act in either draft', async t => {
  const { account, room, home, link, now } = fixture(t);
  const manager = await account('devon')();
  const { game, codes } = room('Five friends');
  await link(manager, codes[1]);
  game.schedulePending = true;
  game.deadline = now() + 200_000;
  game.draftPlans = { opening: { scheduledAt: now() + 1_000 } };
  const lobby = (await home(manager)).groups[0].seasons[0];
  assert.equal(lobby.draftAt, now() + 1_000);
  assert.equal(lobby.pendingKickoff, true);
  assert.equal(lobby.kickoffAt, undefined);
  delete game.schedulePending;
  assert.equal((await home(manager)).groups[0].seasons[0].kickoffAt, game.deadline);
  game.turns = [{ seat: 0 }, { seat: 1 }];
  game.picks = [{ seat: 0 }];
  const check = async (phase: string, yourPick: boolean) => {
    const before = structuredClone(game);
    const season = (await home(manager)).groups[0].seasons[0];
    assert.equal(season.phase, phase);
    assert.equal(season.yourPick, yourPick);
    assert.equal(season.pickDueAt, yourPick ? game.pickDeadline ?? game.deadline : undefined);
    assert.equal(season.draftAt, undefined);
    assert.deepEqual(game, before);
  };
  game.deadline = now();
  await check('closed', false);
  for (const phase of ['draft', 'supplemental']) {
    game.phase = phase;
    game.deadline = now() + 90_000;
    game.paused = false;
    game.pickDeadline = now() + 1;
    await check(phase, true);
    game.pickDeadline = now();
    await check(phase, false);
    game.pickDeadline = now() - 1;
    await check(phase, false);
    game.pickDeadline = null;
    await check(phase, true);
    game.paused = true;
    await check('paused', false);
    game.deadline = now();
    await check(phase === 'draft' ? 'week' : 'playoff', false);
    game.paused = false;
    await check(phase === 'draft' ? 'week' : 'playoff', false);
  }
});

test('each account can link one distinct seat per room and only its owner can open or unlink it', async t => {
  const { account, room, home, link, unlink, access, tag } = fixture(t);
  const a = await account('quinn')(), b = await account('jordan')();
  const { codes: [host, friend, empty] } = room('Invite only');
  await assert.rejects(link(anonymous, host), denied);
  await assert.rejects(link({ role: 'commissioner' }, host), denied);
  await assert.rejects(link(a, host, tag(b)), denied);
  await assert.rejects(link(a, 'bad'), { status: 400, code: 'INVALID_CODE' });
  for (const code of [secret(), empty]) await assert.rejects(link(a, code), { status: 404, code: 'INVALID_CODE' });
  await link(a, host);
  const [{ id }] = (await home(a)).groups;
  assert.deepEqual((await home(b)).groups, []);
  assert.throws(() => access(b, id), denied);
  assert.throws(() => access(a, randomUUID()), denied);
  assert.throws(() => access(a, id, tag(b)), denied);
  await assert.rejects(unlink(b, id, host), denied);
  await assert.rejects(link(b, host), duplicate);
  await assert.rejects(link(a, friend), duplicate);
  await link(b, friend);
  const [other] = (await home(b)).groups;
  assert.notEqual(other.id, id);
  await unlink(a, id, host);
  assert.deepEqual((await home(a)).groups, []);
  assert.throws(() => access(a, id), denied);
  assert.equal(access(b, other.id), seatHash(friend));
  await link(a, host);
  assert.notEqual((await home(a)).groups[0].id, id);
  assert.throws(() => access(a, id), denied);
});

test('unlink requires the working private code for the exact account, room and seat', async t => {
  const { account, room, home, tx, tag, now, access, unlink, seats, link } = fixture(t);
  const owner = await account('casey')(), other = await account('robin')();
  const league = room('Office');
  const [code, friend] = league.codes;
  const hash = seatHash(code);
  const id = await (await preparePushClaim(tx, owner, tag(owner), now, hash, league.room)).save();
  const second = room('Office').codes[0];
  await link(owner, second);
  await assert.rejects(unlink(owner, id, code, tag(other)), denied);
  for (const wrong of [undefined, null, false, '', 'bad', secret(), friend, second, hash]) {
    await assert.rejects(unlink(owner, id, wrong), { status: 400, code: 'INVALID_CODE' });
    assert.equal(access(owner, id), hash);
  }
  const stored = seats.get(hash)!;
  seats.delete(hash);
  await assert.rejects(unlink(owner, id, code), { status: 404, code: 'INVALID_CODE' });
  assert.equal(access(owner, id), hash);
  seats.set(hash, stored);
  const result = await unlink(owner, id, code);
  assert.deepEqual(result.data, { ok: true });
  assert.throws(() => access(owner, id), denied);
  assert.equal((await home(owner)).groups.length, 1);
  assert.equal(seats.get(hash), stored);
  await link(owner, code);
  assert.equal((await home(owner)).groups.length, 2);
});

test('signing out during recovery verification leaves the account link intact', async t => {
  const { account, room, home, link, push, send, unlink, access } = fixture(t);
  const login = account('morgan');
  const phone = await login(), desktop = await login('login');
  const code = room('Private league').codes[0];
  await link(phone, code);
  const [{ id }] = (await home(phone)).groups;
  const lookup = push.lookup;
  push.lookup = async hash => {
    send(phone, { action: 'sign-out' });
    return lookup(hash);
  };
  await assert.rejects(unlink(phone, id, code), denied);
  assert.equal(access(desktop, id), seatHash(code));
});

test('login is checked again after pilot lookup, at sign-out and when the session expires', async t => {
  const { account, room, home, link, push, send, access, tag, expire } = fixture(t);
  const signIn = account('avery');
  const phone = await signIn(), desktop = await signIn('login');
  const code = room('Private league').codes[0];
  const lookup = push.lookup;
  push.lookup = async hash => {
    send(phone, { action: 'sign-out' });
    return lookup(hash);
  };
  await assert.rejects(link(phone, code), denied);
  push.lookup = lookup;
  assert.deepEqual((await home(desktop)).groups, []);
  await link(desktop, code);
  const [{ id }] = (await home(desktop)).groups;
  const oldTag = tag(desktop);
  assert.equal(access(desktop, id, oldTag), seatHash(code));
  expire();
  assert.throws(() => access(desktop, id, oldTag), denied);
  assert.deepEqual((await home(desktop)).groups, []);
});

test('partial pilot failures leave other leagues accessible and do not discard the saved link', async t => {
  const { account, room, home, send, link, down, seats } = fixture(t);
  const member = await account('lee')();
  send(member, { action: 'create', mode: 'bracket', name: 'Spring', capacity: 4, year: 2027 });
  const code = room('Winter').codes[0], hash = seatHash(code);
  await link(member, code);
  await link(member, room('Office').codes[0]);
  const before = (await home(member)).groups.find(g => g.name === 'Winter')!;
  down.add(hash);
  const partial = await home(member);
  assert.equal(partial.pushUnavailable, true);
  assert.deepEqual(partial.groups.map(g => g.name).sort(), ['Office', 'Spring']);
  down.clear();
  const saved = seats.get(hash)!;
  seats.delete(hash);
  assert.equal((await home(member)).pushUnavailable, true);
  seats.set(hash, saved);
  const recovered = await home(member);
  assert.ok(!recovered.pushUnavailable);
  assert.deepEqual(recovered.groups.find(g => g.id === before.id), before);
});

test('a personal commissioner can renew and invite without inheriting another league or season', async t => {
  const { account, send, home } = fixture(t);
  const creator = account('captain');
  const commissioner = await creator();
  const other = await account('riley')();
  const league = { action: 'create', mode: 'bracket', name: 'Spring', year: 2027, capacity: 4 };
  const { seasonId } = send(commissioner, league).data as { seasonId: string };
  const own = (await home(commissioner)).groups[0].seasons[0] as { leagueId?: string; mySeat?: string; organizer?: boolean };
  assert.ok(own.organizer && own.mySeat && own.leagueId);
  const { token } = send(commissioner, { action: 'invite', seasonId }).data as { token: string };
  send(other, { action: 'join', token, name: 'Riley' });
  const renewal = { action: 'renew', leagueId: own.leagueId, year: 2028, capacity: 8 };
  for (const action of [renewal, { action: 'invite', seasonId }, { action: 'draft', seasonId, manage: true },
    { action: 'remove', seasonId, memberId: own.mySeat }]) {
    assert.throws(() => send(other, action), { status: 403 });
  }
  assert.throws(() => send(commissioner, { action: 'remove', seasonId, memberId: own.mySeat }), { status: 403 });
  const secondDevice = await creator('login');
  send(secondDevice, renewal);
  assert.equal((await home(commissioner)).groups[0].seasons.length, 2);
  assert.equal((await home(other)).groups[0].seasons.length, 1);
  const { code } = send(commissioner, { action: 'backup' }).data as { code: string };
  const restored = send(anonymous, { action: 'recover', code });
  assert.throws(() => send(anonymous, { action: 'recover', code }), { status: 401 });
  assert.equal((await home(commissioner)).groups.length, 0);
  assert.equal((await home(secondDevice)).groups.length, 0);
  assert.equal((await home({ role: 'guest', token: restored.guestCookie! })).groups[0].seasons.length, 2);
});
