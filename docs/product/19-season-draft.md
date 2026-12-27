# Shared draft rehearsal

**Web · In review** · A returning football manager and a guest can now make picks in the same private bracket. If the manager also joins a Season Long draft, each game has its own board, clock and private queue. Existing playoff drafts keep their saved order, seats, picks and rules. The hosted pilot has not changed.

[Commissioner controls](../validation/season-draft/draft-host.png) · [Private queue on a phone](../validation/season-draft/draft-queue.png) · [Season Long player pool](../validation/season-draft/draft-fall.png)

## Try both games by yourself

Run `npm run preview:draft` and open `.local/Howie-SZN-Draft.html` in a browser. It contains the draft room, rules, fonts and sample data. It makes no network requests. Game progress survives a refresh when tab storage is available. Choose **My leagues → Reset rehearsal → Reset all games** to start over.

1. The 2027 seasons open with completed sample drafts so you can [try a matchup](20-season-results.md) immediately. To draft as **Lee**, select **New draft** for Spring Invitational. Confirm the league, game, year and team. Other managers pick automatically while you are in the room.
2. Go **Back to league** and start a new draft in Fall Football. Return to Spring Invitational and check **Picks** and **Rosters**. Use **Finish draft automatically** to fill the remaining spots. Open **Draft recap** to revisit the draft.
3. Switch **View as** to **Morgan** to see the bracket guest's directory. Select **Commissioner → New draft** for setup and clock controls.

Role switching, simulated opponents and the reset buttons belong to this file only. The multiplayer branch verifies account access on the server.

## Run a multiplayer rehearsal

Follow the [private invitation walkthrough](18-league-membership.md) with separate browser profiles. Fill every spot, then open the season from **My leagues → Draft setup** as commissioner. For a manual draft the first round follows join order. Review the list before starting. Starting locks the seats and closes the invitation. Each season supports one rehearsal.

| Mode | Draft pool | Rehearsal allocation |
| --- | --- | --- |
| Fantasy Bracket | 64 fictional tournament slots including four play-in winners | Draft or [random assignment](23-three-games.md#fantasy-bracket) for 2, 4, 8, 16, 32 or 64 managers |
| Season Long · Full lineup | Fictional pool sized for 2 to 32 managers | [Eight rounds](23-three-games.md#season-long) for six starters and two reserves. A 12-manager rehearsal makes 96 picks |
| Season Long · Quick draft | 120 fictional football players | Three rounds for 2 to 32 managers. A 12-manager rehearsal makes 36 picks |

Choose snake or linear order and an untimed, timed or slow pick clock. At zero, the server selects the first eligible item in the manager's queue. The fallback uses pool rank and prioritizes filling open starter slots in a full lineup. **Pause** freezes the current turn. **Autopick** advances one turn using that same selection rule.

The optional **Draft deadline** applies to the whole competition, including while paused. It takes precedence over a simultaneous pick expiry. Leave automatic completion checked to fill all remaining picks. To close with unfilled seats, clear the checkbox. For manual picks only, also choose **Untimed** and avoid commissioner autopicks.

Refresh **My leagues** to see **Your pick**. Open the season and select **View draft**. Search the pool, add and reorder choices in **Queue**, and confirm a **Pick** on your turn. The confirmation names the game and season. Other members and the commissioner see the accepted pick. Only the player sees the queue and whether it determined an automatic pick.

## Recovery and boundaries

- The room checks the server every 2.5 seconds while visible and when the tab returns. After a disconnect or restart, the next authorized room read, directory refresh or draft action catches up elapsed turns using their scheduled times. There is no background deadline worker.
- If a response disappears, **Retry safely** resends the same command ID. Reopening the season shows the committed board. An accepted pick appears once. A changed turn invalidates confirmation. An older tab cannot overwrite a more recent queue order.
- Removing a member ends access to that season, including retries. The member's old picks remain, their queue clears and the seat stays locked. For an untimed draft, the commissioner can use **Autopick** on their turns. Recover a football sign-in with a passkey or backup code before considering a replacement seat link.

## Integration notes

[Repo C53](06-decisions.md) covers shared infrastructure. Guide C33 and C34 describe draft options and unfinished drafts. The existing NFL rules under Repo C33 and C34 retain their meanings. The [turn calculation](../../packages/domain/src/draftLayout.ts) is shared with the playoff draft. The [rehearsal rules](../../packages/domain/src/seasonDraft.ts) use [mode-specific sample pools](../../packages/domain/src/seasonDraftPools.ts). Final eligibility, rosters, official cutoff times, score feeds, transfers and historical results remain with each mode. Offline commissioner entry of completed, real drafts is still pending.

The [web client](../../apps/web/src/SeasonDraftLive.tsx) posts `action: "draft"` and `seasonId` to `/api/platform`. Writes add a command and unique command ID. The [server](../../apps/server/src/season-draft.ts) checks current membership before reading a receipt. The season, actor and command ID identify a retry. A different payload with that ID is rejected. Queue edits compare the previous private list as well as the public revision. Picks and their receipts share a transaction. [Sample results](20-season-results.md) resolve ownership by season and member ID.

Before rollout follow the [database upgrade checklist](18-league-membership.md#validation-and-rollout). Synthetic SQLite and PostgreSQL databases from `3dbeac6` (v6) and `cd5267e` (v7) upgraded to v8. Existing football snapshots, event history, sessions, saved queues and receipts survived. A pre-existing v7 guest retained only the Season Long membership after restart. The old applications rejected the new schema.
