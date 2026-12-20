# NFL draft field

`field.json` is a dated startup and offline copy of the projected 2026 playoff field, retrieved during Week 14 on December 15, 2026 UTC. It includes 240 players and 14 team defenses. The running server polls for a fresh field independently of the scoring feed.

## Sources

- [ESPN standings](https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=2026) supply the top seven playoff seeds per conference, including division winners and tiebreakers. This projection answers who would qualify if the season ended at the time of retrieval. It becomes final when all 32 teams have completed 17 games.
- [nflverse rosters](https://github.com/nflverse/nflverse-data/releases/tag/rosters) supply team assignments and player identities. Each player's ESPN athlete ID links to the game feed. A game-day inactive designation is specific to the latest roster report. Reserve, practice squad and cut players are omitted.
- [nflverse player summaries](https://github.com/nflverse/nflverse-data/releases/tag/stats_player) and [team summaries](https://github.com/nflverse/nflverse-data/releases/tag/stats_team), generated with nflfastR, supply regular-season production. The reference ranking uses total full-PPR points for offensive players, one per extra point and three per field goal for kickers, and one per sack, two per interception and six per defensive touchdown for defenses. Inactive players follow active players. The per-game number uses games recorded by nflverse, rounded to one decimal place. Actual playoff scoring uses each league's own rules.

## Draft FPPG

FPPG uses the same per-game scoring function as playoff results. Each game applies the saved position overrides and yardage policy, then rounds the game sum to cents. Divide the sum of those scores by recorded games, including zeros, and round once to tenths. Neither the full-PPR reference nor the draft rank supplies a missing average.

The weekly tables from the player and team releases above provide regular-season stat lines. Match each player by GSIS ID and each defense by team. Require distinct game IDs, matching game counts and the same scoring totals as the corresponding summary. The overall fumbles lost column includes returns. The offline field includes complete game details for 241 of 254 draft options. It uses the same December 15 cutoff for summaries and weekly lines.

Sort weekly lines by NFL week before attaching the parallel `weeks` array. Weeks must be distinct and within 1–18. Recent form uses the last three recorded appearances, or all appearances if fewer than three. Without reliable dates the season average can still be shown. When adding dates to a frozen league, check its existing per-game lines and recorded results for agreement.

Join [nflverse results](https://github.com/nflverse/nfldata/blob/master/data/games.csv) on game ID and the club in that game, including before a trade. A win requires two recorded scores and a higher final score. Defense qualifies as a unit. Player eligibility uses evidence of passing, rushing, receiving, fumbling, kicking or returning, including a target without a reception or a missed kick. A week with only unrelated activity counts toward games but earns no bonus.

If game logs are missing, season totals can still support rules that produce the same result without game-by-game rounding. An unknown team result suppresses the affected average only if a win bonus could change it. Matching game counts and scoring totals can restore missing detail on a frozen roster without changing draft rank, availability or pick order.

## Refreshing the offline copy

From the repository root with Node 24 and access to both sources, choose the NFL season start year. Review the resulting seeds, dates and player count before committing. This file also identifies which season the server tracks.

```sh
node --input-type=module <<'JS'
import { writeFile } from 'node:fs/promises'
import { fetchField } from './apps/server/src/nfl-field.ts'
const field = await fetchField(2026)
console.table(field.teams)
console.log(new Date(field.asOf), field.players.length)
await writeFile('apps/server/src/nfl-data/field.json', JSON.stringify(field, null, 2) + '\n')
JS
node apps/server/test/nfl-field.test.ts
```
