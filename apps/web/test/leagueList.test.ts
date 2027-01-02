import { actSeasonDraft, lineupResults } from '@howieszn/domain';
import assert from 'node:assert/strict';
import test from 'node:test';
import { browseLeagues, initialLeagueView, priorityShortcuts, type LeagueView, filterLeagues, gameShortcuts, leagueList, seasonProgress } from '../src/leagueList.ts';
import { examples, fresh, pastScores, sampleHistory } from '../src/sampleLeagues.ts';
import type { Season } from '../src/leagueDirectory.ts';

function season(leagueId: string, year: number, other: Partial<Season> = {}): Season {
  return { id: leagueId + year, leagueId, year, mode: 'bracket', name: 'Spring',
    count: 4, capacity: 4, phase: 'complete', ...other };
}

test('My leagues separates identical names, groups by stable league ID and preserves the most urgent pick', () => {
  const privateSeasons = [season('pool', 2026, { name: 'Old name', yourPick: true }), season('pool', 2027)];
  const list = leagueList([
    { id: 'legacy', name: 'Football friends', seasons: [
      season('legacy', 2026, { mode: 'playoffs', name: 'Multiplayer rehearsal' }), ...privateSeasons,
    ] },
    { id: 'social', name: 'Friends', social: true, seasons: [season('other', 2027), season('fall', 2027, {mode: 'season-long'})] },
  ]);
  assert.equal(list.length, 4);
  assert.equal(list[0].id, 'pool');
  assert.equal(list[0].name, 'Spring');
  assert.equal(list[0].group, undefined);
  assert.deepEqual(list[0].seasons.map(s => s.year), [2027, 2026]);
  assert.equal(list.at(-1)?.name, 'Football friends');
  assert.equal(list.filter(l => l.group?.id === 'social').length, 2);
  assert.equal(privateSeasons[0].year, 2026);
});

test('rehearsal includes a close series across two modes, opt-out and standalone isolation', () => {
  const scores = pastScores(), drafts = fresh();
  const sharing = [0,2,3,4,5,6];
  const initial = sampleHistory(examples, drafts, scores, sharing);
  const pair = initial.all.rivalries[0];
  assert.deepEqual([pair.a.name, pair.b.name, pair.aWins, pair.bWins], ['Lee', 'Casey', 13, 14]);
  assert.deepEqual(new Set(pair.meetings.map(m => m.mode)), new Set(['bracket', 'season-long']));
  assert.deepEqual(initial.all.titles.map(t => t.year), [2026, 2025]);
  scores['office-2027'] = { results: [{gameId:'week-1-1', homeScore: 80, awayScore: 50}], rules:'outright' };
  assert.deepEqual(sampleHistory(examples, drafts, scores, sharing), initial);
  scores['spring-2027'] = { results: [{gameId:'bracket-1-1', homeScore: 83, awayScore: 77}], rules:'spread' };
  const updated = sampleHistory(examples, drafts, scores, sharing).all.rivalries[0];
  assert.deepEqual([updated.aWins, updated.bWins], [14, 14]);
  const withdrawn = sampleHistory(examples, drafts, scores, sharing.slice(1));
  assert.doesNotMatch(JSON.stringify(withdrawn), /"Lee"/);
  assert.equal(withdrawn.all.titles.length, 1);
});

test('directory filters by league or social group, never hidden storage parents', () => {
  const list = leagueList([
    { id:'private', name:'Hidden', seasons:[season('pool', 2026)] },
    { id:'social', name:'Midtown', social:true, seasons:[season('other', 2027), season('fall', 2027, {mode:'season-long', name:'Fall'})] },
  ]);
  assert.equal(filterLeagues(list, '', 'spring').length, 2);
  assert.equal(filterLeagues(list, '', 'hidden').length, 0);
  assert.deepEqual(filterLeagues(list, 'bracket', ' MIDTOWN ').map(l => l.id), ['other']);
  assert.deepEqual(filterLeagues(list, 'season-long', 'fall').map(l => l.id), ['fall']);
});

test('directory distinguishes rounds, assignment, old saves and byes when showing the current week', () => {
  const row = (other: Partial<Season>) => seasonProgress(season('pool', 2027, other));
  assert.deepEqual(row({}), {status: 'Matchups', detail:'', action:'View matchups'});
  assert.deepEqual(row({ phase:'running', yourPick:true, rounds:16, picks:4, format:'draft' }),
    {status:'Your pick', detail:'Draft · Round 2 of 16', action:'Make pick'});
  assert.equal(row({format:'random', finals:13}).detail, 'Random draw · 13/63 finals');
  assert.equal(row({format:'random', finals:63}).status, 'Season complete');
  assert.equal(row({mode:'season-long', capacity:5, format:'lineup', finals:4}).status, 'Week 3');
  assert.equal(row({mode:'season-long', capacity:5, format:'lineup', finals:28}).status, 'Season complete');
});

test('Fall Football has 96 picks and adds 14 weeks to opt-in history while preserving older seasons', () => {
  const drafts = fresh(), scores = pastScores();
  const id = 'fall-2027';
  assert.equal(drafts[id]!.picks.length, 96);
  assert.equal(drafts['fall-2026']!.rounds, 3);
  assert.equal(drafts['office-2027']!.rounds, 3);
  const people = Array.from({ length:13 }, (_,i) => i);
  const meetings = () => sampleHistory(examples, drafts, scores, people).all.rivalries.flatMap(r => r.meetings).length;
  const baseline = meetings();
  for (let week = 1; week <= 14; week++) {
    const draft = drafts[id]!;
    const next = actSeasonDraft(draft, {type:'simulate', week, revision:draft.revision}, null, Date.now());
    drafts[id] = next;
    scores[id] = {rules:'outright', results:lineupResults(next)};
  }
  assert.equal(meetings() - baseline, 84);
});

test('shortcuts prefer postseason, pending turns and active weeks over old or finished seasons', () => {
  const rooms: Season[] = [
    season('exhibition', 2026, { mode: 'playoffs', footballType:'week', phase:'active' }),
    season('playoffs', 2026, { mode:'playoffs', phase:'active', footballType:'postseason', playoffRound:2, href:'/?league=league' }),
    season('tourney', 2028), season('tourney', 2027, { phase:'running', yourPick:true }),
    season('weekly', 2028, { mode:'season-long', phase:'archived' }),
    season('weekly', 2027, { mode:'season-long', format:'lineup', finals:4 }),
  ];
  const shortcuts = (seasons: Season[]) => gameShortcuts(leagueList([{ id:'abc', name:'Championship', seasons }]));
  const result = shortcuts(rooms);
  assert.deepEqual(result.map(s => s.progress), ['Divisional', 'Your pick', 'Week 3']);
  assert.deepEqual(result.map(s => s.season.id), ['playoffs2026','tourney2027','weekly2027']);
  assert.equal(result[0].season.href, '/?league=league');
  assert.deepEqual(shortcuts([rooms[2]]).map(s => s.label), ['Bracket']);
  assert.deepEqual(shortcuts([]), []);
  assert.equal(shortcuts([rooms[0]])[0].label, 'Week 16');
});

test('home filters individual years, retains the latest renewal source and avoids hidden parents', () => {
  const groups = [
    {id:'west',name:'Downtown',social:true,seasons:[
      season('a',2027,{format:'draft',finals:1}),season('a',2026,{name:'Earlier',format:'random',finals:63}),
      season('a',2025,{phase:'archived'}),
    ]},
    {id:'east',name:'Downtown',social:true,seasons:[season('b',2027,{phase:'closed'})]},
    {id:'hidden',name:'Hidden parent',seasons:[season('c',2027,{name:'Downtown',mode:'season-long',format:'lineup',finals:0})]},
  ];
  const leagues = leagueList(groups);
  const show = (patch: Partial<LeagueView>) => browseLeagues(leagues,{...initialLeagueView(),...patch});
  const result = show({scope:'past',groupId:'west',search:' DOWNtown  earlier 2026 '});
  assert.equal(result.length,1);
  assert.equal(result[0].season.id,'a2026');
  assert.deepEqual(result[0].options.map(s => s.year),[2026]);
  assert.equal(result[0].league.seasons[0].year,2027);
  assert.equal(show({search:'hidden'}).length,0);
  assert.deepEqual(show({scope:'current',mode:'bracket'}).map(x=>x.season.id),['a2027']);
  assert.deepEqual(show({groupId:'west'}).map(x=>x.league.id),['a']);
  assert.equal(show({groupId:'removed'}).length,0);
  assert.equal(show({scope:'past',selected:{a:'a2027'}}).find(x=>x.league.id==='a')?.season.year,2026);
  assert.equal(show({selected:{a:'a2025'}}).find(x=>x.league.id==='a')?.season.year,2025);
  assert.deepEqual(browseLeagues([], {...initialLeagueView(), selected:{a:'a2025'}}),[]);
});

test('home shows multiple turns in one mode ahead of other games without losing the fourth pick', () => {
  const leagues = leagueList([{ id:'private', name:'League', seasons:[
    ...['a','b','c','d'].map(id => season(id,2026,{phase:'running',yourPick:true})),
    season('e',2027,{mode:'season-long',phase:'complete',format:'lineup',finals:0}),
    season('a',2027,{phase:'lobby'}),
  ]}]);
  const urgent = priorityShortcuts(leagues);
  assert.equal(urgent.count,4);
  assert.deepEqual(urgent.items.map(t=>t.season.id),['a2026','b2026','c2026']);
  const rows = browseLeagues(leagues,{...initialLeagueView(),scope:'picks'});
  assert.deepEqual(rows.map(row=>row.season.id),['a2026','b2026','c2026','d2026']);
  assert.equal(rows[0].options.length,1);
  const one = priorityShortcuts(leagues.filter(l=>['a','e'].includes(l.id)));
  assert.deepEqual(one.items.map(t=>t.season.id),['a2026','e2027']);
  assert.equal(one.count,1);
  assert.deepEqual(priorityShortcuts([]),{count:0,items:[]});
});

test('My leagues opens the earliest turn across years without reordering the picker or replacing an explicit choice', () => {
  const leagues = leagueList([{id:'test',name:'Example',seasons:[
    season('a',2027,{phase:'running',yourPick:true,pickDueAt:90}),
    season('a',2026,{phase:'running',yourPick:true,pickDueAt:10}),
    season('b',2027,{phase:'running',yourPick:true,pickDueAt:50}),
    season('a',2028,{phase:'lobby',draftAt:2}),
  ]}]);
  const [row] = browseLeagues(leagues,initialLeagueView());
  assert.equal(row.season.id,'a2026');
  assert.deepEqual(row.options.map(s=>s.year),[2028,2027,2026]);
  assert.equal(browseLeagues(leagues,{...initialLeagueView(),selected:{a:'a2028'}})[0].season.id,'a2028');
  assert.deepEqual(priorityShortcuts(leagues).items.map(item=>item.season.id),['a2026','b2027','a2027']);
});

test('a finished draft with games remaining stays current even next to a newer closed season', () => {
  const leagues = leagueList([{id:'test',name:'Example',seasons:[
    season('aa',2027,{mode:'season-long',phase:'closed'}),season('aa',2026,{mode:'season-long',capacity:5,format:'lineup',finals:26}),
    season('aa',2025,{mode:'season-long',capacity:5,format:'lineup',finals:28}),
  ]}]);
  const [row] = browseLeagues(leagues,initialLeagueView());
  assert.equal(row.season.year,2026);
  assert.equal(seasonProgress(row.season).status,'Week 14');
  assert.deepEqual(browseLeagues(leagues,{...initialLeagueView(),scope:'past'})[0].options.map(s=>s.year),[2027,2025]);
});
