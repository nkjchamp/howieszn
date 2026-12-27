# Three games in My leagues

**Web review branch · December 27, 2026** · Start from [7c18771](https://github.com/nkjchamp/howieszn/commit/7c18771). The private NFL pilot stays on its current release. These exercises use fictional data. Game settings here are rehearsal defaults.

[Phone home](../validation/three-games/games-mobile.png) · [Multiplayer directory](../validation/three-games/three-home.png) · [Group rivalry](../validation/three-games/games-rivalry.png)

Run `npm run preview:draft` and open `.local/Howie-SZN-Draft.html`. Start as Lee. Return to **My leagues** between games. Keep the same tab open to retain progress. Reload to start over.

## Start with a rivalry

1. Choose **See rivalries**. Casey leads Lee 14–13 across Spring Invitational and Fall Football.
2. Choose **Leagues → Bracket → Push → Apply final**. Cedar Heights wins by six. Lee keeps control of the advancing team.
3. Choose **Back to league → Groups**. Lee and Casey now have 14 wins each in 28 meetings. Filter the series by game to see where each win came from.
4. Try **Morgan** in the role selector. Morgan has one bracket seat. Joining the friend group lets Morgan see records and openings. Joining a season is a separate action.

Each league uses a single game across its seasons. Switch the year on the league row. With four or more leagues, search by league or friend group alongside the mode filter. Active picks come first. The multiplayer directory links straight to the draft, lineup or results. Open the league row for membership and invitations. Winter Classic and The Office League stand alone. Neither contributes results to Fourth & Friends.

## Rehearse each game

### Fantasy Playoff Absorption

[Wild Card result](../validation/three-games/games-winter.png) · [Rehearsal commands](../../apps/web/src/playoffRunModel.ts)

Choose **Playoffs**. Manage Lee’s four teams in Winter Classic. Change a starter or fill gaps, simulate the first half, then finish the round. Inspect the winning team’s transfers. The winner absorbs the losing roster including the bench. Eliminated players remain visible and cannot start another round. Advance to the Divisional round, set the next lineup and continue to a champion. Return to prior rounds to review the original settlement.

This standalone example runs the existing playoff engine in the browser. If the usual tiebreakers still leave a tie, the sample records a commissioner decision for the earlier draft seat. The hosted pilot’s rules and live scoring are unchanged. Verify feed timing and interrupted sessions separately.

### Fantasy Bracket

[Original assignments](../validation/three-games/three-assignment.png) · [Draw logic](../../packages/domain/src/bracketAssignment.ts)

Switch to **Commissioner**. For Spring Invitational choose **New draft → Random assignment → Assign teams → Confirm assignment**. That resets the selected sample season. Each of four managers gets 16 of 64 tournament slots. Compare **Assignment recap** with the bracket after a transfer. The original owner stays in the recap. A play-in winner will inherit the assigned slot. Play-in results, live lines, corrections and the final product name remain open.

The multiplayer commissioner can choose a regular draft or a one-time draw in a full lobby. The server supplies the random numbers and locks the seats and assignments in one transaction. A retry returns the stored draw. A second draw is rejected. There is no multiplayer reset button.

### Season Long

[Scored week](../validation/three-games/three-scored.png) · [Lineup and scoring rules](../../packages/domain/src/lineupSeason.ts)

As Lee choose **Season Long**. Fall Football starts after a 12-manager, 96-pick draft. Start a reserve and choose an eligible starter to bench. Select **Simulate week 1 → Lock and score**. Inspect a player’s stats and points. Set the next lineup and go back to the first week to verify that its score stayed fixed.

The full draft uses eight rounds, six starters and two reserves. It checks position coverage and skips ineligible queued players. Simulated half-PPR stats determine the points for each starter. Only settled matchups enter standings and opted-in group records. The season runs 14 weeks with byes for odd-sized leagues. The Office League and existing three-round saves keep the quick format. Real player feeds, keeper rights, playoffs and verification against a private league archive remain open.

## Multiplayer and upgrade checks

Follow [the invitation walkthrough](18-league-membership.md) with separate browser profiles. Use a disposable database. A manager can swap only their own starters. Only the commissioner can lock a full week. The server derives scores, rejects manual totals in this format and preserves each week’s lineup. The role switcher, solo scoring shortcuts and Winter Classic exist only in the standalone rehearsal.

Schema v11 backfills the draft format, pick count, rounds and final count from prior saved seasons. Subsequent updates happen in the draft transaction. The summary has no private queues, player scores or access grants. Follow [backup and rollback steps](18-league-membership.md#validation-and-rollout) before any deployment.

- [Server coverage](../../apps/server/test/platform.test.ts) includes v8, v9 and v10 upgrades, authorization, concurrent assignment, duplicate commands across restarts, frozen scores, group visibility and removal on SQLite and PostgreSQL.
- [Playoffs](../../apps/web/test/playoffRun.test.ts), [random assignment](../../packages/domain/test/bracketAssignment.test.ts), [lineups](../../packages/domain/test/lineupSeason.test.ts) and [directory checks](../../apps/web/test/leagueList.test.ts) cover the fictional playthroughs. Browser checks used Chromium phone and desktop sizes. Physical devices and live data remain unverified.

This follows [Repo C52–C55](06-decisions.md) and the [three game handoffs](22-game-handoffs.md). The optional social layer uses explicit participation. Keep the unrelated private archive out of shared rivalry records.
