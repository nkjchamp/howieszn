// Shared browser/server logic. The NFL schedule controls who can score;
// even an eliminated keeper still occupies a spot in the draft.
export const positions = Object.freeze(['QB','RB','WR','TE','FLEX','SUPERFLEX','BN']);
const skill = ['RB','WR','TE'];
const nfl = ['QB', ...skill];
const active = positions.slice(0,-1);
const empty = () => ({QB:0,RB:0,WR:0,TE:0,FLEX:0,SUPERFLEX:0,BN:0});
export const starters = spec => active.reduce((n,p) => n + (spec[p] ?? 0), 0);
export const rosterSize = spec => starters(spec) + (spec.BN ?? 0);

function invalid(message) {
  throw Object.assign(new Error(message), {public:true});
}
export function normalizeRoster(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(raw)) ||
      Reflect.ownKeys(raw).some(p => !positions.includes(p))) {
    invalid('Choose only QB, RB, WR, TE, FLEX, SUPERFLEX and bench spots.');
  }
  const spec = empty();
  for (const p of positions) {
    if (!Object.hasOwn(raw,p)) continue;
    if (!Number.isInteger(raw[p]) || raw[p] < 0 || raw[p] > 32) {
      invalid('Use a whole number from 0 to 32 for ' + (p === 'BN' ? 'bench' : p) + ' spots.');
    }
    spec[p] = raw[p] || 0;
  }
  if (!starters(spec)) invalid('Choose at least one starting spot.');
  if (rosterSize(spec) > 32) invalid('Choose at most 32 spots per team, including the bench.');
  return spec;
}

export function rosterSpec(config, playoffs = false) {
  const spec = playoffs ? config.playoffRoster : config.roster;
  if (spec !== undefined) return normalizeRoster(spec);
  return normalizeRoster(playoffs ? {SUPERFLEX:6,BN:2} : {SUPERFLEX:4,BN:(config.size ?? 6)-4});
}

// Taking the narrowest eligible slot leaves all wider slots open. Every
// eligible position has the same chain of choices except QB skips FLEX.
function take(open, p) {
  if (!nfl.includes(p)) return null;
  const slot = open[p] > 0 ? p : p !== 'QB' && open.FLEX > 0 ? 'FLEX'
    : open.SUPERFLEX > 0 ? 'SUPERFLEX' : null;
  if (slot) open[slot]--;
  return slot;
}

export function fitLine(spec, ids, players) {
  const open = {...spec}, labels = [];
  if (new Set(ids).size !== ids.length) return null;
  for (const id of ids) {
    const slot = take(open, players[id]?.position);
    if (!slot) return null;
    labels.push(slot);
  }
  return labels;
}

export function bestLine(spec, orderedIds, players) {
  const open = {...spec}, line = new Set(), count = starters(spec);
  for (const id of orderedIds) {
    if (line.size === count) break;
    if (!line.has(id) && take(open, players[id]?.position)) line.add(id);
  }
  return [...line];
}

function inventory(spec, rosters, available, players, turns) {
  const free = new Map(), held = new Set(), supply = empty(), need = empty(), gaps = [];
  const size = rosterSize(spec);
  for (const [i,roster] of rosters.entries()) {
    if (turns[i] < 0 || roster.length + turns[i] > size) return null;
    const open = {...empty(),...spec};
    for (const id of roster) {
      if (held.has(id)) return null;
      held.add(id);
      take(open, players[id]?.position);
    }
    gaps.push(open);
    for (const slot of active) need[slot] += open[slot];
  }
  for (const id of available) {
    const p = players[id]?.position;
    if (free.has(id) || held.has(id) || !nfl.includes(p)) continue;
    free.set(id,p);
    supply[p]++;
  }
  if (free.size < turns.reduce((n,t) => n+t, 0)) return null;
  return {free,supply,need,gaps};
}

// Reserve strict slots first, then enough non-QBs for FLEX. The remaining
// NFL players cover SUPERFLEX and bench because inventory checked total supply.
function enough(need, supply) {
  return nfl.every(p => supply[p] >= need[p]) &&
    skill.reduce((n,p) => n + supply[p] - need[p], 0) >= need.FLEX;
}

export function canFill(spec, rosterArraysOfIds, availableIds, players) {
  const turns = rosterArraysOfIds.map(ids => rosterSize(spec)-ids.length);
  const pool = inventory(spec, rosterArraysOfIds, availableIds, players, turns);
  return !!pool && pool.gaps.every((open,i) => starters(open) <= turns[i]) && enough(pool.need,pool.supply);
}

// If the January field cannot cover every vacancy, protect as many starters
// as possible. Count the maximum matching via the 16 cuts of the four NFL
// positions. A cut pays for outside players, then each team's reachable
// slots, capped by how many turns that team has left.
function possible(gaps, turns, supply) {
  let best = Infinity;
  for (let mask=0; mask<16; mask++) {
    let count = 0;
    for (let j=0;j<4;j++) if (!(mask & (1<<j))) count += supply[nfl[j]];
    for (let i=0;i<gaps.length;i++) {
      const open = gaps[i];
      let reachable = (mask ? open.SUPERFLEX : 0) + (mask & 14 ? open.FLEX : 0);
      for (let j=0;j<4;j++) if (mask & (1<<j)) reachable += open[nfl[j]];
      count += Math.min(reachable,turns[i]);
    }
    best = Math.min(best,count);
  }
  return best;
}

const none = () => false;
// Compute once per turn. A candidate lookup is two constant-time map/set reads.
export function createEligibility(g, shortHanded = g.shortHanded === true) {
  const at = g.picks.length, turn = g.turns[at];
  if (!turn) return none;
  // Pool drafts also record the actual destination team on each turn.
  const playoffs = turn.team !== undefined;
  const holders = playoffs ? g.teams : g.managers;
  const dest = playoffs ? 'team' : 'seat';
  const turns = holders.map(() => 0);
  for (let i=at; i<g.turns.length; i++) {
    const target = g.turns[i][dest];
    if (!Number.isInteger(target) || !holders[target]) return none;
    turns[target]++;
  }
  const rosters = holders.map(h => {
    if (!playoffs || !h.keepers?.length) return h.roster;
    return [...h.roster,...h.keepers.filter(id => !h.roster.includes(id))];
  });
  const pool = inventory(rosterSpec(g.config,playoffs),rosters,g.available,g.players,turns);
  if (!pool) return none;
  const {supply,need,gaps,free} = pool;
  const feasible = gaps.every((open,i) => starters(open) <= turns[i]) && enough(need,supply);
  if (!feasible && !(playoffs && shortHanded)) return none;
  const best = feasible ? 0 : possible(gaps,turns,supply);
  const target = turn[dest], allowed = new Set();
  turns[target]--;
  for (const p of nfl) {
    if (!supply[p]) continue;
    const open = {...gaps[target]}, slot = take(open,p);
    const rest = {...supply,[p]:supply[p]-1};
    if (feasible) {
      const required = slot ? {...need,[slot]:need[slot]-1} : need;
      if (starters(open) <= turns[target] && enough(required,rest)) allowed.add(p);
    } else {
      const remaining = gaps.slice();
      remaining[target] = open;
      if (Number(!!slot) + possible(remaining,turns,rest) === best) allowed.add(p);
    }
  }
  return id => allowed.has(free.get(id));
}
