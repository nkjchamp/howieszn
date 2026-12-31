// Single-release correction. No HTTP handler, manager credentials or league names in the build.
import { isDeepStrictEqual } from 'node:util';

function* memberships(username) {
  return yield {
    sql: `SELECT l.room_hash, l.seat_hash FROM platform_push_links l
            JOIN platform_credentials c ON l.account_id=c.account_id
            WHERE c.username=$1`,
    values: [username],
  };
}

export async function rollover({store, pushStore, applyAction, request, commit, now=Date.now}) {
  const {username,label,revision,until}=request;
  if (!username || !label || !commit || revision!==commit || !Number.isSafeInteger(until)
    || now()>=until || until>now()+1800000) return 'inactive';
  const find=async()=>{
    const links=await store.platformTransaction(memberships(username));
    const targets=[];
    for (const link of links) {
      const seat=await pushStore.seat(link.seat_hash);
      if (seat?.room===link.room_hash && seat.seat===0 && seat.game.season===2026 && seat.game.label===label)
        targets.push(seat);
    }
    return targets;
  };
  const targets=await find();
  if (targets.length!==1) return targets.length?'ambiguous':'no-match';
  const {room, revision:version, game, seat}=targets[0];
  if (game.config.week===18 && game.week===18) return 'already-week18';
  if (game.phase!=='lobby') return ['week','draft'].includes(game.phase)?'locked-'+game.phase:'locked';
  if (game.config.week!==17 || game.week!==17 || game.weeks.length || game.picks.length || game.turns.length ||
      game.history.length || game.managers.some(m=>m.roster.length)) return 'ineligible';
  const next=await applyAction(game,seat,{type:'start-week',week:18});
  const expected={...game,week:18,config:{...game.config,week:18},deadline:next.deadline};
  if (next.schedulePending) expected.schedulePending=true;
  if (!isDeepStrictEqual(expected,next) || !(next.deadline>now())) return 'unexpected-change';
  const [target,extra]=await find();
  if (extra || target?.room!==room || target.revision!==version || now()>=until) return 'changed';
  if (!await pushStore.save(room,version,next)) return 'conflict';
  const saved=await pushStore.invitation(room);
  if (saved.revision!==version+1 || !isDeepStrictEqual(saved.game,next)) return 'recheck';
  return next.schedulePending?'verified-week18-pending':'verified-week18-confirmed';
}
