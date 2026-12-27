import test from 'node:test';
import assert from 'node:assert/strict';
import { createYahooRecapReader, DomainError, parseYahooRecap } from '../src/public.ts';

const league = 'Example & League';
const source = 'Yahoo Fantasy · Weekly recap';
const parse = (body: string) => parseYahooRecap(body, league, 2023);
const cells = (...nodes: string[]) => '<table><tr>' + nodes.map(n => `<td> ${n} </td>`).join('\n') + '</tr></table>';
const img = (parameters: string) => `<img width="1" src="https://example.invalid/recap?${parameters}" />`;
const first = 'T1_LeagueID=123&T1_LeagueName=Example+%26+League&T1_TeamName=Team+A&T1_Score1=226.53'
  + '&T1_TeamName2=Team+B&T1_Score2=173.19&T1_TeamID1=1&T1_TeamID2=9';
const query = 'WeekNumber=16&' + first;
const second = first.replaceAll('T1_', 't2_').replace('Example+%26+League', 'Example+%26+League+Two')
  .replace('Team+A', 'Different').replace('173.19', '456');
const scoreCard = [
  'Example &amp; League', 'Team A', 'VS.', 'Team B', '9-5-0', '8-6-0',
  '123.45', 'WEEK 14 SCORE', '92.56', 'A+', 'WEEK 14 GRADE', 'D',
];
const gradeCard = [
  'Example &#38; League', '&middot;', 'Week 15', 'SEE RECAP', 'Team A', 'Team B',
  '9-5-0', '9-5-0', '172.36', 'Grade', 'D', '184.85', 'Grade', 'A-',
];

test('select one complete image prefix and collapse equivalent copies without returning IDs or other leagues', () => {
  const html = img(query.replaceAll('&', '&amp;')) + img(query + '&' + second)
    + img(query.replace('T1_TeamName=', 't1_teamname1=').replace('WeekNumber', 'weeknumber'));
  assert.deepEqual(parse(html), {
    year: 2023, week: 16, team: 'Team A', opponent: 'Team B', pointsFor: 226.53, pointsAgainst: 173.19, source,
  });
  assert.deepEqual(parseYahooRecap(html, 'Example & League Two', 2021), {
    year: 2021, week: 16, team: 'Different', opponent: 'Team B', pointsFor: 226.53, pointsAgainst: 456, source,
  });
});

test('a same-name league with a different ID cannot enter the same season review', () => {
  const read = createYahooRecapReader(league, 2023);
  assert.deepEqual(read(img(query)), parse(img(query)));
  assert.equal(read(cells(...gradeCard)).week, 15);
  const other = img(query.replace('123', '456').replace('WeekNumber=16', 'WeekNumber=17'));
  assert.throws(() => read(other), { code: 'MIXED_YAHOO_LEAGUES' });
  assert.equal(createYahooRecapReader(league, 2024)(other).week, 17);
});

test('score cards decode names, ignore scripts, styles and comments, and support split week headings', () => {
  const decoy = img(query);
  const hidden = `<script>${decoy}</script><STYLE>${decoy}</STYLE><!--${decoy}-->`;
  const html = cells(...scoreCard)
    .replace('Team A', 'A&#x2019;s&nbsp;&amp; B&#39;s')
    .replace('Team B', '&quot;&Eacute;toiles&quot; &#x1F3C8;')
    .replace('WEEK 14 SCORE', '<b>Week</b> <b>14</b> SCORE')
    .replace('WEEK 14 GRADE', 'WEEK <em>14 GRADE</em>');
  assert.deepEqual(parse(hidden + html), {
    year: 2023, week: 14, team: 'A’s & B\'s', opponent: '"Étoiles" 🏈', pointsFor: 123.45, pointsAgainst: 92.56, source,
  });
});

test('grade cards preserve exact zero and three-decimal scores and ignore unrelated cards', () => {
  const unrelated = cells(...scoreCard).replace('League', 'League Two');
  const target = cells(...gradeCard).replace('172.36', '0.00').replace('184.85', '-1.005');
  assert.deepEqual(parse(unrelated + target), {
    year: 2023, week: 15, team: 'Team A', opponent: 'Team B', pointsFor: 0, pointsAgainst: -1.005, source,
  });
});

test('missing, malformed or conflicting fields cannot be repaired with data from another card or prefix', () => {
  for (const html of [
    '', img('WeekNumber=16&' + second), img(query.replace('T1_Score2=', 'T3_Score2=') + '&' + second),
    img(query + '&T1_Score1=0'), img(query + '&weeknumber=8'), img(query.replace('226.53', 'not-a-number')),
    img(query) + img(query.replace('123', '124')), img(query) + img(query.replace('173.19', '173.18')),
    img(query) + cells(...gradeCard), cells(...scoreCard, ...gradeCard),
    cells(...scoreCard).replace('14 GRADE', '15 GRADE'), cells(...scoreCard).replace('123.45', '123.45z'),
    cells(...scoreCard).replace('92.56', ''), cells(...gradeCard).replace('172.36', '100.0001'),
    cells(...gradeCard).replace('Team A', 'Team B'), cells(...gradeCard).replace('Week 15', 'Week 99'),
    cells(...gradeCard.slice(0, -1)), cells(...scoreCard).replace('Example', 'EXAMPLE'),
    '<script>' + cells(...gradeCard), '<!--' + img(query), '<style>' + img(query),
    img(query.replace('Team+A', 'Team+%FF')), img(query.replace('T1_TeamID2=9', 'T1_TeamID2=1')),
    `<a href="https://example.invalid/?${query}">${league}</a>`,
    `<img data-src="https://example.invalid/?${query}">`,
  ]) {
    assert.throws(() => parse(html), (e: unknown) =>
      e instanceof DomainError && e.code === 'INVALID_YAHOO_RECAP' &&
      e.message === 'Could not verify one complete weekly recap for the selected league.');
  }
  assert.throws(() => parseYahooRecap(img(query), league, NaN), DomainError);
});

test('reject oversized UTF-8 recaps and broken markup without disclosing the message', () => {
  for (const message of ['🏈'.repeat(270000), '<!--'.repeat(50000), '<script>'.repeat(50000), '<img src="unfinished']) {
    assert.throws(() => parse(img(query) + message), { code: 'INVALID_YAHOO_RECAP' });
  }
});
