import assert from 'node:assert/strict';
import test from 'node:test';
import { matchSection, renderBracket } from './bracket-view.mjs';

function game() {
  const managers = ['Cam', 'Amari', 'Morgan', 'Jordan', 'Rene'].map((name, seat) => ({
    name, total: (5 - seat) * 100, best: 0, w: 0, l: 0, t: 0,
  }));
  return {
    managers, week: 18, phase: 'week', config: { advance: 4, method: 'points', style: 'snake' },
    weeks: [{ week: 17 }], history: [], live: null,
  };
}

function render(g, path = {}, canEdit = false) {
  return renderBracket(g, 0, path, {
    esc: String, manager: i => g.managers[i].name, icon: () => '', canEdit,
  });
}

test('the five Classic regions lead to all 15 games before anyone scores', () => {
  const g = game();
  g.weeks = [];
  const overview = render(g);
  assert.equal(overview.match(/data-act="bracket-zoom"/g).length, 5);
  assert.equal(overview.match(/data-code=/g).length, 16);
  assert.match(overview, /Projected bracket/);
  assert.match(overview, /#1·1/);
  assert.doesNotMatch(overview, /Cam|Amari|draft-settings/);
  const matches = new Set();
  for (const section of ['A', 'B', 'C', 'D', 'final']) {
    const zoom = render(g, { section });
    assert.match(zoom, /Projected matchups/);
    for (const [, id] of zoom.matchAll(/data-game="(\d-\d)"/g)) {
      matches.add(id);
      assert.equal(matchSection(id), section);
      const details = render(g, { game: id });
      assert.ok(details.includes('value="' + id + '" selected'));
      assert.match(details, /Manager names appear once scoring begins/);
    }
  }
  assert.equal(matches.size, 15);
});

test('the bracket follows standings while the table and matchup show separate pick priorities', () => {
  const g = game();
  const before = render(g, {}, true);
  assert.match(before, /Through Week 17/);
  assert.match(before, /data-act="draft-settings"/);
  assert.match(before, /<td>1<\/td><td>Cam · You/);
  const map = html => html.split('<section class="bp-order">')[0];
  g.draftPlans = { opening: { playoffOrder: 'reverse' } };
  const after = render(g);
  assert.equal(map(before), map(after));
  assert.match(after, /<td>1<\/td><td>Jordan<\/td><td>4<\/td>/);
  assert.match(render(g, { game: '0-0' }), /Seed 1 · Draft order 4/);
  g.draftPlans.opening.playoffOrder = [2, 4, 1, 3];
  assert.match(render(g), /<td>1<\/td><td>Amari<\/td><td>2<\/td>/);
  g.managers[4].total = 1000;
  assert.match(render(g), /<td>1<\/td><td>Cam · You<\/td><td>2<\/td>/);
  assert.match(render(g, { game: '0-0' }), /Rene · Team 1/);
});
