# Playoff Push NFL pilot

**Primary flow** · Start at [My leagues](../../docs/validation/primary-home/README.md) on the combined account host. Open **New league → Playoff Push**. Use this directory for changes to the shared setup, player pool, scoring, draft and roster rules. Follow the [two-database host configuration](../../docs/validation/account-home/README.md#deployment-boundaries).

## Open a league

- **League** opens **Overview** with the manager list and current league activity. Choose **Standings** for rankings and weekly results or **Bracket** for the projected or final field.
- **Team** shows your current lineup, playoff keepers and draft history. You can set starters from **Team** or **League**.
- **Players** lists the pool, claims and pickup activity.
- **Settings** holds league rules and access. Commissioners can open **Manage league** here to edit the available settings.

At the combined root, creating or joining while signed in automatically saves the new league to the account. Invited guests can join directly. Use **My account → Link Playoff Push** for an older seat. The bare `/push` path handles device recovery. Older `/?create=1` links open the same setup as `/push?create=1`.

The isolated server below is for local engineering checks. It uses device seats without platform accounts. It covers the 2026 regular season from Week 17 or 18 through the playoff bracket. Classic football data stays separate.

## Change the start week

The commissioner can open **Settings → Manage league → Start week** and save a different available week before drafting. An undrafted Week 17 league can move to Week 18 even after Week 17 kickoff. Only Week 18 then counts toward playoff qualification. Members, invitations and draft settings stay in place. Managers need to check in again.

If Week 18 shows **Kickoff times pending**, you can invite managers, configure the league and practice. The live room checks for the official schedule and enables check-in and drafting once all 16 games have confirmed future kickoffs. A feed outage cannot authorize a draft. If times are still missing at 00:00 UTC on January 9, 2027, the pilot pauses new entries until it can verify the schedule.

## Invitations across devices

A private link shows the league, deadline, scoring summary and cut before asking anyone to join. On the combined site, signing in or registering brings the manager back to the invitation. Tap **Join [league name]** to confirm a seat. Check **League → Overview → Managers** for the new name. **Joined** confirms a seat. **Ready** means the manager has also checked in. Expand the list to see everyone in a league with more than six managers. The preview does not reserve space or reveal managers or rosters. Guests can join directly.

Open **My leagues → your league → League → Copy invite** while the league has space and the opening draft is still open. The commissioner can do this on any signed-in device. **Share** is also available on supported devices. Earlier invitations continue to work. Only share the private invitation with people you want to join.

The account host resolves the verified membership on each request. In the lobby the server can issue a stable join link from the commissioner's server-side credential hash, including for pre-existing rooms. Both invitation formats resolve to the same room before account and retry checks. This uses the pilot’s bounded set of commissioner rows only during invitation previews and joins. Revisit that lookup before raising the 64-room limit. The invitation stays outside the game, history export and league directory. No database migration or room rewrite is needed.

New signed-in sessions use account permissions as soon as membership saves. Guests should keep a private recovery code. Anyone with that code controls the seat. Previously saved codes continue to work independently of signing out. Only unlink a seat if you have its working recovery code.

## For commissioners

The [setup walkthrough](../../docs/validation/push-commissioner/README.md) covers the review branch. Check the hosted revision before using these directions in a real league.

1. **Create league** with your league name and start week. The server uses the signed-in username for the commissioner. Invited managers still choose how their names appear. The league is saved immediately. The default limit is 32, including you.
2. In **Commissioner settings**, set the manager limit, qualifying cut, start week, total points or head-to-head ranking and playoff draft format. New leagues default to **One pool per manager**. Choose **Draft for each team** to assign picks separately. Use **Edit draft** for [order and timing](#draft-controls) and **Edit scoring** for [point values](#league-scoring). Each editor saves separately and returns here with other pending edits intact. Save to continue.
3. New leagues start with one RB, WR, TE, Flex (RB/WR/TE) and Superflex (also QB), plus two bench spots. There is no dedicated QB by default. In **Roster settings**, changes to regular-season positions also apply to each playoff team. For a separate lineup, open **Playoffs** and clear **Match regular season**. Turning it back on copies the current regular-season roster and keeps future edits in sync. Review keeper and pick totals before saving. Existing leagues keep their saved rosters.
4. Skip either screen to keep its saved values. Reopen **Settings → Manage league** before the opening draft or kickoff, whichever comes first. Use **League → Copy invite** to invite managers.
5. Start with 2–32 joined managers within the limit. Invitations close and the saved order takes effect. Empty spots disappear. If fewer managers join than the cut requires, wait or confirm a smaller cut. A new arrival during confirmation requires a fresh review. A room that never started closes at kickoff.
6. Check your starters against injury news before kickoff. The pilot locks each player at their own kickoff. Total points works well for a short season. Head-to-head ranks by win percentage, skips byes and counts ties as half a win.
7. Post each week when all box scores are final. The pilot does not revise posted results automatically. Week 18 also requires verified NFL seeding.
8. Set keepers and open the **playoff draft** before Wild Card kickoff. Eliminated managers release their rosters. Only players on playoff clubs enter that draft. Kept players who miss the playoffs occupy a spot and score zero. The 16 fantasy teams are divided among 2, 4, 8 or 16 qualifiers. If every spot is taken by keepers, proceed straight to Wild Card.
9. Post each final round to absorb defeated rosters. A tied score goes to the side with more starters advancing in the NFL, then the earlier playoff draft seat. The pilot cannot backdate a missed January draft deadline.
10. Choose **Settings → Download league data** for a private record of rosters, picks and results. To resume play, sign in or use your guest recovery code. The download cannot restore the league.

## Practice drafts

Choose **League → Practice draft** before the opening draft. You can start alone. Pick the number of managers, your position and snake or linear order. Simulated managers fill the other spots. Search the saved pool, undo a pick or finish automatically. After qualification, managers with playoff picks can use **Practice playoff draft** before the real draft starts. This uses the current qualifiers, keepers and playoff format.

Return to the same open tab to resume. Reloading, signing out, an incompatible rules change or starting the real draft ends practice. Practice never changes league picks, readiness, rosters or the draft clock.

## Players and waivers

Before the opening draft, choose **Commissioner settings → Edit waivers** or **Settings → Waiver settings**. A league that already drafted before this feature shipped keeps pickups off. During a regular-season week its commissioner can use **Settings → Enable player pickups** to choose rules once. Review the rules before saving. Managers can read them under **Player pickups**.

- **FAB** gives each manager a season budget in fantasy dollars. The highest valid blind bid wins. Only winning bids spend funds. Ties use rolling priority. New leagues start with $100 and allow $0 bids.
- **Rolling priority** awards the player to the highest priority claimant. Priority starts in reverse opening draft order. A waiver win moves the manager to the back. Instant pickups leave priority unchanged.
- With either system, allow instant free agency or send every pickup through waivers. Defaults allow instant pickups, unlimited weekly adds, at least 24 hours on waivers for drops and daily processing at 3 AM Eastern. Game waivers clear Wednesday by default. The commissioner can change the minimum bid, budget, hold, weekly cap, hour and game waiver day.
- **Free agents only** allows immediate moves up to kickoff. **Pickups off** keeps rosters closed to free agency and claims.

Use **Players → Browse** to search by team or player and filter by position or availability. After the opening draft, pick a player and review an eligible drop before confirming. Kickoff locks protect each week's lineup. Check the target week on a claim. A player who has already played in Week 17 can only join for Week 18 after Week 17 results post.

In **My claims**, change a bid, move a backup claim or cancel before processing. Higher bids take precedence. Your list order breaks ties between your own equal bids in the same run. A successful pickup cancels alternatives using the same drop. **Activity** shows successful pickups. Other managers cannot see your pending or failed bids. A stale schedule pauses processing. Late moves never change earlier scores.

Pickups end at the regular-season cut. Qualifiers take their final rosters into the playoff draft under the league's keeper rules. See the [phone and desktop walkthrough](../../docs/validation/playoff-push-players/README.md).

## Bracket

Open **League → Bracket** to see all 16 fantasy teams. The board shows seed and team numbers before scoring begins. Once games start, it projects the current qualifiers using the same points or head-to-head standings and tiebreakers as **League → Standings**. Posting Week 18 locks the field. Tap a section or the Final Four, then a matchup for the two teams, scores and feeder games. Posted results keep that round’s starters and absorbed players even when the roster changes later.

## Draft controls

Open **Settings → Draft settings** for the opening draft. Select **Playoff draft order** independently of the opening order and the snake or linear format. **Standings** gives first place priority by default. **Reverse standings** gives the last qualifier priority. **Custom** lets you move finishing positions. For example, putting seed 3 first gives priority to whoever finishes third.

During qualification, commissioners can still change that rule in **Settings → Playoff draft order**. **Bracket** shows the projected order below the field. At the cut, **Playoff draft settings** lets you reorder named finalists until the draft starts or the deadline passes. Keeper slots are skipped. Priority also decides the last playoff tiebreaker. Changing priority leaves the bracket and keeper assignments intact.

- **Order.** Start with join order, randomize, choose a rank or use the arrows. Later arrivals go to the end. Preview the first two rounds before saving. Snake reverses each round and Linear repeats. In team mode, a manager’s teams are spaced evenly and keeper slots are skipped. The opening order breaks otherwise tied standings in favor of the later seat. In the playoffs, the earlier draft seat wins the final tiebreak.
- **Time.** Choose **On demand** or set a meeting before kickoff. Managers see their local time and can download a one-hour calendar event with a 15-minute reminder. Replace the downloaded event if plans change. The commissioner always starts the draft manually, even when the meeting time passes.
- **Attendance.** Tap **I’m ready** in the lobby or at the cut. Keep the room open. Check-ins expire after about 20 seconds without a heartbeat and clear on a service restart. **Not ready** withdraws across devices. Start immediately when everyone is ready, or review missing managers and confirm. Only finalists check in for the playoff draft. A commissioner who missed the cut can still run it.
- **Draft type.** Standard offers 30, 60, 90 or 120 seconds and Off. New leagues start at 90 seconds. Slow draft offers 1, 2, 4, 8, 12 or 24 hours per pick. Autopick fills every open slot when the commissioner confirms the start. Existing leagues keep their saved settings. Configure the playoff draft separately at the cut.
- **Draft queue.** Before the opening draft, open **Players** and tap **Queue** beside a player. Finalists can build a fresh list at the playoff cut. In either draft, use **Queue** to reorder up to 100 players, remove one or pick directly on your turn. The private list follows your signed-in seat across devices. It never reserves a player. If someone drafts a player, that player leaves every queue. Undo returns them to the available pool. Managers can queue them again.
- **Autopick priority.** Each automatic pick checks the current manager's list from the top, skipping players who cannot fill that turn or would prevent another roster from filling. The first eligible player wins. Otherwise the draft uses league rank. Opening picks honor the manager's eliminated-team filter. A forced pick can still use a hidden team when no other player fits. Starting either draft rechecks the available pool and removes unavailable entries. A completed or reset draft clears all its queues.
- **Overnight auto-pause.** In Slow draft, turn it on and choose the pause time, resume time and league time zone. The suggested window is 2 AM to 10 AM Eastern. With a one-hour clock, a turn starting at 1:45 AM has 45 minutes left at 10 AM. If that manager picks at 5 AM, the next manager can also pick immediately and has a full hour left at 10 AM. Manual pause blocks picks.
- **Finish estimate.** Check the total picks and clock before saving. The projection assumes the room stays open and each turn uses its full time. When time expires, the next authorized request processes one automatic pick using the queue and eligibility rules above. Connected rooms poll automatically. After a disconnect, the next manager gets a full turn. At NFL kickoff every unfinished pick fills automatically, even if the clock was paused or untimed.
- **Correct a pick.** Pause, then open **Commissioner controls**. Undo the last selection with a reason visible in **Draft activity**. The player returns to the pool. Resume to give the restored turn a full clock. A pause otherwise preserves time remaining. Saving a different clock gives a fresh interval. While running, commissioners can finish the round or the entire draft, or make one automatic pick with the clock off.
- **Reset.** During the draft, open **Commissioner controls → Reset draft**. After the last pick, use **Settings → Reset draft**. Download picks first if needed, then review and acknowledge the permanent removal. The opening draft returns to the lobby with invitations reopened. A playoff reset returns to the cut with the regular season, opening picks, qualifiers, bracket and keepers intact. Both preserve managers, access and settings, clear check-ins and require a fresh start. A reset requires the current revision and a verified schedule before the relevant first kickoff.

## League scoring

Open **Settings → Scoring settings** as commissioner. Choose **Save scoring** before the opening draft or kickoff, whichever comes first. Everyone can check **Settings → Scoring & lineup locks**. The same rules apply through the championship. Existing leagues without saved scoring retain half PPR and posted results stay intact.

- **Standard**, **Half PPR** and **Full PPR** set the league rate to 0, 0.5 or 1 point per reception. Use **Receiving** for any other rate. To give tight ends a premium in a full-PPR league, choose **Edit rules for → Tight end** and set **Receptions** to 1.5. Five catches then earn 7.5 points, including when the TE starts in Flex. Use the league rate again to remove an override.
- Set any of 15 stat rules for the whole league or for QB, RB, WR, TE, K or DEF. Turn a stat off, enter positive or negative points, or set yards per point. Turning off fractional yardage counts only complete increments for each stat in each game. For example, 318 passing yards at 25 per point earn 12.72 points with fractions and 12 without.
- **Game bonuses** start off. Passing uses 300–399 and 400+ yards. Rushing, receiving and combined rushing plus receiving each use 100–199 and 200+. Only one band can pay in each category. A player with 110 rushing and 95 receiving yards can earn both the 100–199 rushing bonus and the 200+ combined bonus.
- **Team results** defaults off. Win points apply once the NFL game is verified final, for a winning team defense and eligible players with an individual box-score line for that club. A tie earns no win points.
- Custom draft rankings and averages use league scoring with individual game logs where needed. Players with incomplete history keep their standard rank with a blank average. Live scores come from the shared NFL box scores. If the source cannot verify the required stats, wait for a complete feed before posting.

The first release covers the core rates, position overrides and eight yardage bonuses. [Sleeper's broader menu](https://support.sleeper.com/en/articles/3998131-what-scoring-options-are-available) includes other stats such as first downs, two-point conversions, long plays, kick distance and misses, defense points and yards allowed, return production and individual defensive players. These remain outside the current Push scoring feed.

## Kickers and team defenses

In **Roster settings**, add **K** for a kicker, **DEF** for an NFL team defense or **K/DEF Flex** for either one. All three default to zero. A kicker or defense enters the draft pool only when it has an eligible starting slot in that phase. Use the K, DEF or K/DEF filter during the draft. Ordinary Flex and Superflex still accept only offensive players.

- By default, a made field goal scores 3 points and a made extra point scores 1. Team defenses earn 1 per sack, 2 per interception and 6 per defensive touchdown. Change these under **Kicking** and **Team defense**. Missing season averages stay blank.
- The commissioner sees when the current supply would limit signups. One dedicated K and one DEF use two draft picks. One K/DEF Flex uses one pick. Each NFL defense is unique.
- Of 14 NFL playoff clubs, only 12 play on Wild Card weekend. A 16-team fantasy bracket can run short of defenses. Consider a single K/DEF Flex to give managers more options. The playoff draft protects as many starter slots as the pool allows. Open slots, byes and eliminated players score zero.
- A keeper retains a roster spot even if a separate playoff lineup removes that position. Kickers and defenses follow the same kickoff locks, release and absorption rules as other players.

## Personal draft filter

During the opening draft, turn on **Exclude eliminated teams** to hide players from your list and Auto-pick. This preference stays with your seat. Other managers can still select those players. The pilot requires an explicit mathematical elimination in the ESPN standings. A low seed alone never hides a team. During a standings outage the pilot retains previously verified exclusions or shows the full list with the switch disabled if none were verified.

The draft checks remaining positions across all managers before accepting a pick. Turn off the filter to see all legal choices. When the commissioner chooses **Finish draft** or kickoff arrives, automatic picks honor the filter where possible and can use an eliminated club if required to fill a legal slot.

## Draft and game screens

Auto-pick names the eligible player before confirmation. Search and position filters narrow the list only. During a draft, the other tabs keep the current pick and a return shortcut in reach. Once games begin, check **League** for the projected cut and next lock. Check **League → Standings** for the full table and each posted week. A dash indicates a score is pending. Partial results can change. Review open starter slots on every playoff team, especially after the draft and each transfer.

See the [design review and test checklist](../../docs/validation/playoff-push-ux/README.md).

## Existing leagues

An earlier waiting room keeps its chosen number as the limit. Its invited managers keep the same seat numbers. A stale page asking to fill empty seats must be refreshed. Drafts already underway retain all existing turns and teams, including automated teams from earlier releases. The database layout, invitations and recovery codes are unchanged.

## Verification and operations

Use Node 24 with the workspace dependencies installed. From the repository root run

```sh
npm ci --omit=dev
node --check rehearsal/live/app.mjs
node --test rehearsal/live/*.test.mjs
```

Set PUSH_TEST_DATABASE_URL only to an empty disposable PostgreSQL database to exercise the independent connection test. For service startup set DATABASE_URL to a dedicated Push database. The startup probe creates and removes its own test room. The database guard rejects the Classic database and unrelated tables. Never point this pilot at an existing product database.

```sh
node rehearsal/live/server.mjs
```

Use the Blueprint in this directory. Keep automatic deploys and Blueprint sync off. The public landing page allows league creation. Invite links and recovery codes are high-entropy credentials. Protect browser data and avoid capturing links or private codes in test logs. The pilot has a limit of 64 rooms. The free web service may need time to wake after inactivity.

On December 28, 2026 the existing Push database moved to paid Postgres with 1 GB of storage. Render reports no scheduled expiry. The account database is separate. Before future syncs, check that the Push database keeps its identity and storage size. Monitor disk space and verify recovery on a separate instance before relying on it.

- GET /healthz reports the release and a database read. It does not poll the sports provider.
- GET /api/status checks nflverse rosters and production plus ESPN schedule coverage. During Week 16 the probe measures matched real players from ESPN box scores. Confirm provider readiness, 32 clubs, 16 Week 17 games and the correct first kickoff before opening invitations.
- Live scores refresh from ESPN while the app is open. Provider responses are cached. Each new summary replaces the prior stat line. A delayed feed can show incomplete scores. Partial or unverified final data prevents posting. The server checks lineup locks on every edit.
- For a release check use separate browsers for two managers. Confirm guest access without a host invite control, take consecutive picks, reload with a saved seat, switch a starter, then check the same revision on a new server process. At narrow phone width check long names, a focused search field and lower roster controls. On desktop check the pick panel alongside the player pool.
- Treat the January transition as unverified until the final NFL seeds, schedule and postseason box scores have been observed. A previously verified pool can supply the playoff draft during a roster outage. The current postseason field still gates eligibility.


## Queue storage and safe rollback

The combined host received the pre-queue guard in `cec6cb3` before the first queue-enabled version. That revision protects queue privacy if a downgrade is unavoidable. It predates Season Long pickups, so keep the current Season Long engine for any rehearsal with saved transactions.

The existing room JSON holds private priorities in `draftQueues` and a counter in `queueWrites`. Neither field can leave the server. Normal, partial, recovery and provider-outage responses can include only the authenticated manager’s own list as `game.queue`. No migration is needed. Each private edit advances the database revision for concurrency control. The shared board revision subtracts the private counter so those edits do not reveal activity or invalidate unrelated picks. A stale queue edit fails if the current order differs from the order that device last saw.

**Keep the redaction guard when rolling back.** An older server can return unknown room fields. Before *any* queue writes, ensure older instances have drained or have the guard below. For a rollback to a pre-queue version, backport this response-only guard to `server.mjs`, inside `dispatcher` → `state`, immediately after the view’s `try/catch` and before the `poolVersion` check. It covers both the normal response and the outage fallback, including seat recovery.

```js
view = { ...view };
delete view.draftQueues;
delete view.queueWrites;
delete view.queue;
```

Also remove those three fields in the older `game.mjs` → `toClient` if it is used independently of the dispatcher. Apply the guard only to client projections. Keep the stored room intact. Verify two different saved lists against a disposable room and check create or join retries, state, actions, partial polls and a failing feed before serving traffic. On the older build neither manager should receive any queue data. Refresh existing clients after a version switch because the older build uses the storage revision directly.

A guarded pre-queue server ignores saved priorities. Prefer rolling back only the UI or keeping the current queue-aware draft engine for active drafts. If an older engine advances a draft, revalidate saved priorities against its latest pool and clear any lists belonging to a completed or reset draft before re-enabling queues.
