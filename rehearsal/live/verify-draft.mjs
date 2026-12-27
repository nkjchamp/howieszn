// Private pre-kickoff readiness check. Two sequential loopback servers with
// independent PostgreSQL pools. No public diagnostic route or reusable seat.
// Synthetic names, no messages, no writes to an existing fantasy league.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { openStore } from './store.mjs';

const requireCheck = (condition, step) => {
  if (!condition) throw new Error(step);
};

export async function verifyDraft({ createServer, roomKey, cleanup, url }) {
  let db, server, origin, key;
  let step = 'connect';
  const start = async () => {
    db = await openStore(url);
    server = createServer({ store: db, probe: true, origin: 'http://127.0.0.1' });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  };
  const stop = async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    server = null;
    if (db) await db.close();
    db = null;
  };
  const post = async (route, authorization, body = {}, expected = 200) => {
    const reply = await fetch(origin + '/api/' + route, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1', Authorization: authorization },
      body: JSON.stringify(body),
    });
    requireCheck(reply.status === expected, step);
    return reply.json();
  };
  const proof = () => 'Claim ' + randomBytes(32).toString('base64url');
  const a = proof(), b = proof();
  const act = (token, revision, action, status) => post('act', 'Bearer ' + token, {revision,action}, status);
  try {
    await start();
    step = 'create';
    const first = await post('create', a, {config:{label:'Readiness check',count:2,advance:2,size:6,week:17},name:'Host'});
    key = roomKey(first.invite);
    step = 'join';
    const friend = await post('join', b, {name:'Guest',invite:first.invite});
    requireCheck(friend.seat===1 && !friend.invite && friend.revision===1, step);
    const before = await post('state', a);
    requireCheck(before.revision===1 && before.token===first.token && before.seat===0, step);
    step = 'draft';
    await act(friend.token,1,{type:'start'},400);
    const draft = await act(first.token,1,{type:'start'});
    const id = draft.game.available[0];
    const second = await act(first.token,2,{type:'pick',id});
    const next = second.game.available[0];
    await act(friend.token,2,{type:'pick',id:next},409);
    await act(friend.token,3,{type:'pick',id:next});
    const ready = await act(first.token,4,{type:'finish'});
    const g = ready.game;
    requireCheck(g.phase==='week' && g.picks.length===12 && g.live?.games.length===16, step);
    step = 'lineup';
    const guest = g.managers[1];
    const sub = guest.roster.find(x=>!guest.line.includes(x));
    const saved = await act(friend.token,5,{type:'swap',id:sub,out:guest.line[0],period:17});
    requireCheck(saved.revision===6 && saved.game.managers[1].line[0]===sub, step);
    step = 'restart';
    await stop();
    await start();
    step = 'recovery';
    const host = await post('state','Bearer '+first.token);
    const fresh = await post('state',b);
    requireCheck(host.invite===first.invite && host.seat===0 && fresh.seat===1 && !fresh.invite && fresh.token===friend.token, step);
    for (const view of [host, fresh]) {
      requireCheck(view.revision===6 && view.game.managers[1].line[0]===sub &&
        view.game.picks[0].id===id && view.game.picks[1].id===next &&
        view.game.picks.length===12 && view.game.poolVersion===g.poolVersion, step);
    }
  } catch {
    // Never log request details, URLs with credentials or provider payloads.
    throw new Error('Pilot readiness check failed at ' + step);
  } finally {
    try { await stop(); } finally { if(key)await cleanup.discardProbe(key); }
  }
}
