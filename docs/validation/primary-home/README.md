# One home for product testing

[Repo C58–C69](../../product/06-decisions.md#confirmed-product-requirements) · December 28, 2026

See the [current Playoff Push walkthrough, screenshots and risks](../playoff-push-ux/README.md). Earlier captures below document the feature checks at the time of each change.

Start at **My leagues** on the combined account host listed in the private product hub. Use that address for every product review. Sign in and choose **New league** to try Playoff Push, Fantasy Bracket or Season Long. Bracket and Season Long use sample gameplay. The protected Classic football service still serves its existing leagues separately.

[Phone home](home.png) · [Create a league](create.png) · [Reopen from home](saved.png) · [Rules, rosters and draft](../push-commissioner/README.md)

## Draft preparation and manager tools · January 2, 2027

These checks use disposable accounts and simulated games on the combined host. The NFL pilot uses real player data. Season Long and Fantasy Bracket continue to use sample players, teams and results.

| Where | What to try | What to check |
| --- | --- | --- |
| [My leagues](pick-timing.png) | Schedule a slow draft, then put the same manager on the clock in another league. | Upcoming turns appear first, with the earliest deadline at the top. Times use the viewer's time zone. A pending NFL week has no published kickoff. |
| [Switch league](switch-league.png) | From a signed-in game, open another league, switch back and sign in on a second device. Try the search with five or more seasons. | Each destination uses its own permissions. A guest gets no account switcher. Changing accounts in another tab cannot load the new account's leagues into an old switcher. |
| [Playoff Push](push-queue.png) | Select **League → Build queue** before kickoff times are confirmed. Add two players, reorder them under **Players → Queue** and reload on another device. | Only that seat sees its list. An automatic pick uses the first eligible player, then league rank. Once the opening draft ends, finalists can prepare a new list for the playoff draft. |
| [Season Long](season-pickup.png) | Use a full lineup. Finish Week 1, open **Players**, choose a free agent and review the drop. Have two managers try to add the same player. | Only one pickup succeeds. The prior week's starters, bench and points remain intact. Immediate pickups default to on for new full lineups. Existing saves require the commissioner to enable them. There is no waiver bidding in this rehearsal. |
| [Fantasy Bracket](transfer-history.png) | Under **My teams** or **Teams**, choose a manager and follow a winner through two changes of control. | **In play** shows opponents and what it takes to keep a team. **Results** and **Transfers** explain each change. Check both managers after a reload. |

The browser pass used Chromium at 320, 390 and 1280 CSS pixels, with separate manager sessions. Automated checks exercised SQLite and disposable PostgreSQL databases, including a simulated clock expiry, stale edits, restarts and an unavailable NFL feed. The [queue rollback notes](../../../rehearsal/live/README.md#queue-storage-and-safe-rollback) explain the required privacy guard. The next live check is a full draft after the NFL confirms the Week 18 slate.

## Check the full flow

1. Open the root in a clean browser. Create an account and select **New league → Playoff Push → Set up Playoff Push**.
2. Enter the league name and choose the start week. The commissioner name comes from the signed-in username shown below those fields. A signed-out creation bookmark returns to the account home. Signed-in creation and joining save to that account on every device.
3. Confirm **One pool per manager** and check [the matching playoff roster](matched-roster.png). Both tabs start with one RB, WR, TE, Flex and Superflex plus two bench spots. Increase a regular-season slot and confirm the playoff count follows. Clear **Match regular season** to try a separate playoff roster. Save and refresh the lobby, then turn matching back on and check both rosters on another device.
4. Open the invitation in a second browser. A guest can join directly and cannot change settings. A signed-in invitee confirms with **Join [league name]** and sees the new league in My leagues. The original invitation format still works.
5. Return via the wordmark and open the same league. Sign in from a different browser and verify the same settings. A linked URL alone grants no membership. As commissioner, use **League → Copy invite** on either device.
6. For an earlier seat, choose **My account → Link Playoff Push** and select a saved seat or enter its recovery code. From the signed-out page, **Open or recover a Playoff Push league** restores local access. Only link your own seats.

## Slow drafts and overnight auto-pause

[Repo C79](../../product/06-decisions.md#confirmed-product-requirements)

[Playoff Push settings](slow-draft.png) · [Picking overnight](overnight-pick.png) · [Season Long summary](season-clock.png) · [Fantasy Bracket review](bracket-clock.png)

The screenshots use test accounts and simulated schedules on the combined host. The browser checks covered 320, 390 and 1280 CSS pixels. Live NFL score changes and physical-device testing are separate checks.

1. Open **New league**. Select each mode and expand **How it works**. Check that the live NFL and sample games are identified. Create a league and return to it from **My leagues**.
2. In Playoff Push go to **Settings → Draft settings**. In Season Long and Fantasy Bracket open **Draft setup**. Try the available formats, then select **Slow draft**. Check 1, 2, 4, 8, 12 and 24 hours. Enable **Overnight auto-pause**, change both times and select the league time zone. Equal times should block saving.
3. Review the pick count, order and expected finish. Try a deadline shorter than the draft. A pending Week 18 kickoff allows saving Playoff Push settings but prevents a live start. Scheduled times are meetings. The commissioner starts each draft.
4. Save before the last manager joins. Refresh, open a second device in another time zone and check the same league settings. Verify an invite still works and its recipient cannot edit the plan.
5. Start just before quiet hours. Let the turn span the pause and check the remaining time on both devices. Pick overnight and check that the next turn has the full interval when the clock resumes. A manual pause still prevents picks. Verify a hard deadline during quiet hours wins.
6. Test **Standard** with a short clock and no timer. Review **Autopick**, cancel and verify zero picks. Confirm on a disposable league and verify all open spots fill. Check Fantasy Bracket random assignment separately. Repeat Playoff Push at the cut with a different clock, open slots and a keeper-only field.

Playoff Push resolves one overdue turn when the room reopens. Season Long and Fantasy Bracket reconcile elapsed turns from their saved deadlines. The new season plan table is separate from draft results so saving a plan keeps invitations open. Previous saves without a plan remain valid.

## Change the start week

1. Join a Week 17 lobby from a second account. Confirm **Start week** appears only for the commissioner in [Settings](week-settings.png).
2. Save [Week 18](week-change.png) while kickoff times are pending. Reopen both seats. Verify the same managers, rules and draft order, with only Week 18 counting for qualification.
3. Open the original invitation in a clean browser. Check the [pending message](week-pending.png), join and confirm that check-in and drafting remain locked. Practice stays available.
4. Publish a complete future test schedule, then poll from both accounts. Verify one saved deadline and a usable draft. Repeat the switch from an expired, undrafted Week 17 lobby. Confirm an active draft rejects the change.

## Signup from an invitation

[Repo C75–C76](../../product/06-decisions.md#confirmed-product-requirements)

1. In a disposable league, choose **Slow draft → 1h** for the pick clock. For Playoff Push use **Settings → Draft settings** and save. Confirm the invitation shows **1 hour per pick**. Set the playoff clock separately at the cut.
2. Open the private link signed out. Register with a password, then repeat with a different test account using simulated phone verification. Each path should return to the same invitation. Check the name, account and **Join [league name]** button on phone and desktop. Registration alone should leave the manager count unchanged.
3. Confirm once. In Playoff Push, check **League → Overview → Managers** for one new name. Reopen **My leagues** with the same account on another device. Repeat signup and confirmation for Season Long and Fantasy Bracket.
4. Check guest access, retry after a failed preview, a very long league name and a link that no longer works. Never put an invitation or recovery code in a screenshot.

## Commissioner access on another device

The [phone lobby](commissioner-invite.png) shows a fictional league on a second device. The private link is masked.

1. Start with an existing account-linked Playoff Push lobby and an unused invitation from the previous build. Sign in as its commissioner on a fresh browser with no saved league data. Open the league in **My leagues**. Before anyone else joins, the invitation appears above the settings.
2. Choose **Copy invite**, reload and repeat on another device. Verify the same link after a settings change. Confirm that only the private join link is shared. The signed-in league URL and recovery code stay private.
3. Join once as a guest and once with a separate account. Check that a previously shared link still reaches the same league, and that neither kind of link can give an existing account a second seat. Check both managers have no invitation controls. Start the draft and confirm invitations close.
4. Sign out in another tab on the first device. The linked lobby should close there. The independent session on the second device should retain commissioner access. Test a new signed-in creation and join with local storage and session storage blocked. Check guest recovery separately.

## Commissioner draft controls

1. Start at **My leagues → New league → Playoff Push**. Change a field in Step 2 and then select **Edit draft**. Schedule a [meeting in local time](draft-time.png), choose Linear and a 30-second clock. Save and check the earlier field. Finish setup. Join with another manager.
2. In **Settings → Draft settings**, change the [manager order and preview](draft-order.png). Save and reopen on another device. Check the meeting in a second time zone and download the calendar event. Compare both managers’ order, ready status and access. Verify the commissioner can start early or after the meeting time.
3. Check that the correct manager picks first. On a phone, scroll down to [the player list and timer](draft-clock.png). Pause the draft, undo one pick with a public reason and resume. Verify an expired pick resolves exactly once across browsers. Confirm the clock can be turned off while paused.
4. Use a disposable league to [review a reset](draft-reset.png), export picks, cancel, then repeat and confirm. Reopen the league through both original seats. Finish a draft and verify reset also works via **Settings** until kickoff. Check that a stale confirmation cannot clear a newer pick.
5. At the playoff cut, change the finalist order independently. Check the [playoff reset](../../../rehearsal/live/README.md#draft-controls) preserves keeper assignments, opening picks, Week 18 results and matchups. Verify reset is unavailable at Wild Card kickoff.

## Commissioner scoring

1. Change the manager limit in Step 2. Open [Edit scoring](scoring-desktop.png), select **Full PPR** and set passing TDs to 6. Check the example total. Under **Edit rules for**, select **Tight end** and set [Receptions to 1.5](scoring-phone.png). Confirm WR still uses 1. Enable a 300–399 passing bonus of 3 under **League defaults → Game bonuses**.
2. Save scoring. Confirm the new manager limit is still selected, finish setup and reopen via **My leagues** in a second signed-in browser. Check **Settings → Scoring settings**. Try restoring defaults and cancel. Check the original custom rates are still saved.
3. Have a guest open **Settings → Scoring & lineup locks**. Check for the TE rate and bonus and confirm there are no edit controls. Leave the commissioner editor open in another browser and start the draft. The stale editor should close and the server must reject late changes.
4. Verify five TE catches earn 7.5 points for receptions and five WR catches earn 5. Check bonuses, lineup totals and final results against the [scoring rules](../../../rehearsal/live/README.md#league-scoring). Use a separate untouched league to check half PPR.

## Optional K, DEF and K/DEF Flex

Add a [K/DEF Flex slot](optional-slots.png) in step 3. Check the matching playoff lineup, save, invite another manager and draft. Filter by [K/DEF](k-def-filter.png) to see both positions. Start a kicker or a defense and check the saved lineup after refreshing. Leave all three at zero in a second league and verify both drafts exclude these positions. See [scoring and availability](../../../rehearsal/live/README.md#kickers-and-team-defenses).

The local walkthrough covered both configurations at 320, 390 and 1280 pixels. The screenshots show fictional leagues. A separate 112-season rehearsal used the 2026 player pool with synthetic schedules and scores, including both playoff draft formats, limited defenses, keeper-only fields and absorption through the championship.

## Routing and maintenance

- The combined root serves the account directory. A plain `/leagues.html` normalizes to the root on this host. Season, archive, invite and Classic football paths keep their own checks.
- `/push?create=1` uses the single commissioner flow in `rehearsal/live`. Old `/?create=1` bookmarks redirect there. The bare `/push` path is reserved for recovery and invitations. After successful account linking, reloading opens the same authorized seat.
- Integrate from `platform/league-memberships` and compare with the exact live SHA and `pilot/push-nfl-2026` before publishing. Bring forward both histories. Avoid concurrent releases of stale branches. Keep both databases and the existing origin. See [account host configuration](../account-home/README.md#deployment-boundaries).
- Use standalone and simulated builds for focused engineering checks. Direct testers to the account home. Keep existing league access paths available and keep recovery codes, invite fragments and private test URLs out of handoffs.

## Evidence

The Repo C68 walkthrough used disposable accounts and leagues created on the previous build (`a03cfd8`) and the updated combined host. Chromium at 320, 390 and 1280 CSS pixels covered commissioner invitations, joining with an account and as a guest, and separate sessions. A separate run denied both local and session storage. Tests also covered a previous invitation, account sign-out, recovery of an interrupted save, rejected unlink attempts and reconnecting with the correct code. The clipboard check used a test double. PostgreSQL checks verified the same room across independent connections.

The local release combined the account host at `7198851` and the three-step setup at `5869a52`. Chromium at 320, 390 and 1280 CSS pixels exercised registration, account recovery navigation, league creation, saving two custom rosters, refreshing the same lobby, joining via an older invitation, guest recovery, automatic account saving for an invited manager and reopening the linked league on a clean desktop profile. The commissioner username persisted after refresh and matched what invited managers saw. No horizontal overflow or client errors appeared. Images show fictional test data. Hosted health and browser checks are distinct. A physical iPhone and live January scoring remain separate acceptance checks.
