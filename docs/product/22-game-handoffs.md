# Following a bracket and reviewing past seasons

**Earlier handoff at 7c18771** · See [the next rehearsal](23-three-games.md) for playoff practice, random assignment and full lineups. These changes extend [My leagues](21-friend-groups.md). The NFL pilot remains on its current release. All examples use fictional data.

| Game | Reviewed handoff | Integrated on the shared branch | Still open |
| --- | --- | --- | --- |
| Fantasy Playoff Absorption | [3dbeac6](https://github.com/nkjchamp/howieszn/commit/3dbeac6) | Already present in the starting [platform revision](https://github.com/nkjchamp/howieszn/commit/3feaff1). Original room links, seats and scoring are unchanged. | Game-day scoring latency and interrupted-session checks with the pilot group |
| Fantasy Bracket | [412b0b5](https://github.com/nkjchamp/howieszn/commit/412b0b5) and [d0dd81d](https://github.com/nkjchamp/howieszn/commit/d0dd81d) | Regional views, Final Four, team and manager labels, ownership and score drill-down use the shared draft and scorebook. | Play-in resolution, random assignment, live data and line locking, correction policy and physical tablet testing |
| Season Long | [059b3d3](https://github.com/nkjchamp/howieszn/commit/059b3d3) | Private, league-specific review, import, filters and undo for past results. | Verify each original matchup against the private archive. Port the eight-round roster, lineup changes and individual scoring onto the shared draft. The current rehearsal still uses three picks and team totals. |

The bracket and Season Long branches share an older base, `9a5290c`, 63 commits behind the starting platform revision. The shared branch keeps its current access model, draft controls, league vocabulary and decision log. The original branches preserve the design studies, earlier rules and prototype implementations for comparison.

## Try the solo rehearsal

Run `npm run preview:draft` and open `.local/Howie-SZN-Draft.html`. This file runs in one tab. With session storage available, game progress survives a refresh. Private archive imports always clear on refresh.

### Follow an advancing team

[Desktop bracket](../validation/game-handoffs/tree-web.png) · [Phone bracket](../validation/game-handoffs/tree-mobile.png)

1. As Lee, open **Spring Invitational → Open East play-in → Away win → Apply play-in**. Casey keeps the East slot with Summit Tech. Select **Open matchup → Win by 3 → Apply final**. Open **Bracket** and the East region. Cedar Heights won 80–77 but Casey controls it because the margin was below six.
2. Switch between **Teams** and **Managers**. Follow Casey. Open Game 2 and choose **Push → Apply final**. Return to the bracket. Game 33 now has two entrants. Both can belong to Casey. A meeting between two teams with the same manager contributes no rivalry result.
3. Choose **Back to league** and select 2026 for Spring Invitational. Open that season and switch to **Bracket → Final Four** to see the settled tournament. The original picks are still in **Draft recap**.

The [bracket view](../../apps/web/src/TournamentTree.tsx) shows the complete path even when only one side is known. Future positions stay in the same place as scores arrive out of order. Opening an available pairing uses the existing score screen and its edit protections. Only commissioners can post finals on the multiplayer branch. See [how spread scoring works](20-season-results.md).

### Review a league archive

[Desktop review](../validation/game-handoffs/archive-web.png) · [Phone review](../validation/game-handoffs/archive-mobile.png)

1. Switch **View as** to **Commissioner**. Under Fall Football choose **League history → Try sample → Save matchups**. Review the four results across 2024 and 2025.
2. Filter 2025 to Hawks. Check the 1–1–1 record, 330.00 points for and 333.00 against. Switch to 2024. The archive describes only the imported games. It cannot establish a full season or a champion.
3. Try the same sample again. The preview skips duplicates. Return to the archive and open **Manage imports → Undo import** to remove one batch. The other league, draft, standings and friend records stay unchanged.

## Commissioner import on the multiplayer branch

A signed-in commissioner opens **League history** on a Season Long league. Choose a CSV using the downloadable header, or select saved Yahoo weekly recap HTML files for one named league and season. Use UTF-8, at most 1 MiB per file and up to 22 recap files in one review. The supported recap format uses weekly email score data. Verify extracted results against later corrections. No external account or inbox connection is required.

The browser reads the files as text. The [recap reader](../../packages/domain/src/yahoo-recap.ts) never loads remote content. Only confirmed matchups with year, week, names, scores and source go to the [server](../../apps/server/src/archive.ts). Review sources for unwanted personal information before saving. The limits are 500 rows per import, 256 KiB per request and 5,000 rows per league. Split large files into smaller batches.

The [review](../../packages/domain/src/history.ts) treats a reversed matchup with identical scores as a duplicate. A conflicting score or second opponent for one team in a week blocks the whole batch. Doubleheaders need a separate policy. Display names within a season do not identify people across years. Imports confer no group access, change no competitive outcomes and never enter the friend ledger.

**Storage and rollback** · Schema v10 adds a separate archive for each Season Long competition ID. Revision checks prevent a stale review or retry from overwriting a change or resurrecting an undone import. A new season under the same league ID retains its archive. Access is limited to the current preview commissioner role. Multi-commissioner tenancy requires a separate permission check before broader release. Use an isolated database and follow the [upgrade checklist](18-league-membership.md#validation-and-rollout).

## Verification

- [Bracket tests](../../apps/web/test/tournamentModel.test.ts) cover all six supported manager counts, both scoring rules, partial rounds and champions. The original 14 handoff simulations also passed separately.
- [Archive tests](../../packages/domain/test/leagueArchive.test.ts) and [platform tests](../../apps/server/test/platform.test.ts) cover conflicts, undo, stale edits, concurrent submissions, v8 and v9 upgrades, private access, persistence, restart and independent leagues on SQLite and PostgreSQL.
- Chromium checks on synthetic data covered phone and desktop layouts, manager and guest access, a returning football seat, a transfer in group history and commissioner-only import review. Physical devices, live tournament data and private archive reconciliation remain unverified.
