# NFL draft field

`field.json` is a dated startup and offline copy of the projected 2026 playoff field, retrieved during Week 14 on December 15, 2026 UTC. It includes 240 players and 14 team defenses. The running server polls for a fresh field independently of the scoring feed.

## Sources

- [ESPN standings](https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=2026) supply the top seven playoff seeds per conference, including division winners and tiebreakers. This projection answers who would qualify if the season ended at the time of retrieval. It becomes final when all 32 teams have completed 17 games.
- [nflverse rosters](https://github.com/nflverse/nflverse-data/releases/tag/rosters) supply team assignments and player identities. Each player's ESPN athlete ID links to the game feed. A game-day inactive designation is specific to the latest roster report. Reserve, practice squad and cut players are omitted.
- [nflverse player summaries](https://github.com/nflverse/nflverse-data/releases/tag/stats_player) and [team summaries](https://github.com/nflverse/nflverse-data/releases/tag/stats_team), generated with nflfastR, supply regular-season production. The reference ranking uses total full-PPR points for offensive players, one per extra point and three per field goal for kickers, and one per sack, two per interception and six per defensive touchdown for defenses. Inactive players follow active players. The per-game number uses games recorded by nflverse, rounded to one decimal place. Actual playoff scoring uses each league's own rules.

## Draft FPPG

The player and team summaries also provide games played and regular-season totals for each scoring category. In the dated copy, 241 of 254 options have a recorded average. A player without recorded production has no average. A recorded game with zero points counts toward the average.

FPPG applies the league’s scoring rules, including position overrides, to the season totals and divides by games played. The offense totals combine lost fumbles on sacks, runs and catches. Only team defenses receive defensive stats. When the league uses per-game whole-yard scoring or a win bonus, the season summaries cannot reproduce those rules. The entire table then uses the reference averages above. Older drafts or incomplete stat breakdowns use the same fallback. Sorting the table leaves the reference ranks and automatic pick order unchanged.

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
