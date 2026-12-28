import { lineScore, rounds as roundNames, standings, withLive } from './field.mjs';

// A blank score means no reported points yet. Real zeroes (including an
// empty lineup at the end of the round) and penalties must stay visible.
export function visibleScore(g, team) {
  if (!g.live) return null;
  const score = lineScore(g, team);
  return score.points.some(p => p !== null) || g.live.complete ? score.total : null;
}

// The browser doesn't load the TypeScript fixture generator. These are the
// only groups it rotates to maximize different opponents (Repo C31). Tests
// compare all 16 positions with the game's defaultBracketOrder for every cut.
function projectedDraw(count) {
  const ids = Array.from({ length: 16 }, (_, i) => i);
  if (count === 4) ids.splice(4, 8, 4, 6, 5, 7, 8, 11, 9, 10);
  if (count === 8) ids.splice(8, 8, 8, 12, 10, 14, 9, 13, 11, 15);
  return ids;
}

// Follow Classic's bracketLabels.ts. Only the qualifying managers compete
// for initials. Break duplicate-name ties by stable seat, never by pick order.
function managerMarks(g, finalists) {
  const choices = new Map();
  for (const seat of [...finalists].sort((a, b) => a - b)) {
    const words = g.managers[seat].name.normalize('NFKC').toUpperCase().match(/\p{L}+/gu) ?? ['M'];
    const first = Array.from(words[0]);
    const options = [first[0]];
    if (words.length > 1) options.push(first[0] + Array.from(words.at(-1))[0]);
    options.push(first.slice(0, 2).join(''), first.slice(0, 3).join(''));
    choices.set(seat, options);
  }
  const marks = new Map();
  for (const [seat, options] of choices) {
    const unique = options.find(mark =>
      ![...choices].some(([other, names]) => other !== seat && names.includes(mark)));
    if (unique) marks.set(seat, unique);
  }
  for (const [seat, [initial]] of choices) {
    if (marks.has(seat)) continue;
    const suffix = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').find(c => ![...marks.values()].includes(initial + c));
    marks.set(seat, initial + suffix);
  }
  return marks;
}

// IDs, seats and round indexes are zero-based. Seeds and team numbers are
// one-based. Before the first scoring week begins, show only numbered slots
// instead of assigning teams by the tie-breaker for sixteen identical scores.
export function playoffBracket(g) {
  const count = g.config.advance;
  const projected = !g.field;
  const live = withLive(g);
  const ready = !projected || live !== g || g.weeks.length > 0;
  const finalists = !projected ? [...g.finalists] :
    ready ? standings(live).slice(0, count).map(m => m.seat) : [];
  const marks = managerMarks(g, finalists);
  const teams = Array.from({ length: 16 }, (_, id) => {
    const team = projected ? null : g.teams[id];
    const seed = team ? finalists.indexOf(team.seat) + 1 : id % count + 1;
    const seat = finalists[seed - 1] ?? null;
    const number = team?.number ?? Math.floor(id / count) + 1;
    const code = seat === null ? '#' + seed + (count === 16 ? '' : '·' + number) : marks.get(seat) + number;
    return { id, seat, seed, number, code };
  });

  // Never re-seed an existing bracket. Posted snapshots survive absorption
  // and preserve the official winner even when points tie. The active draw
  // alone can have live scores. Unposted winners leave future slots empty.
  const draw = projected ? projectedDraw(count) : g.draw;
  const rounds = roundNames.map((_, round) => Array.from({ length: 8 >> round }, (_, index) => {
    const result = g.history[round]?.[index];
    const current = g.phase === 'playoff' && round === g.round;
    const ids = result ? [...result.ids] : current || round === 0
      ? draw.slice(2 * index, 2 * index + 2) : [null, null];
    const scores = result ? result.scores.map(s => s.total) :
      current ? ids.map(id => visibleScore(g, g.teams[id])) : [null, null];
    return { round, index, ids, scores, posted: !!result, current, winner: result?.winner ?? null };
  }));
  return { projected, ready, partial: !!g.live?.partial, finalists, teams, rounds };
}
