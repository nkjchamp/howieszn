# My leagues

**Account home · In review** · [Open the phone and desktop walkthrough](../validation/account-home/README.md). When Playoff Push and the directory share a host, the root opens sign-in or the current account’s league list. A manager can create or join a league and return from another browser. League membership and commissioner powers are checked independently for each season. Playing across games never requires a friend group.

A guest can choose **Create account** to retain existing seats. A username and password work on multiple devices. Each session lasts up to 90 days. Signing out ends that session. Upgrading retires the previous guest code. Use the account menu to create a fresh backup code. Redeeming it replaces the code and ends the other sessions.

For Playoff Push, opt in when creating or joining, or choose **Link Playoff Push** on the home page. Select a saved spot on the original browser or enter that league’s private recovery code. Each account can link one spot in a room. Unlinking keeps the original spot and code valid. Account sign-out leaves separately saved local Push seats on the original browser. A linked session on a new device can play without receiving the original code. The commissioner needs the original seat or its recovery code to share an invitation.

The existing football sign-in stays available. A verified football manager can already join other seasons through the directory. Separate football and personal accounts cannot be merged by matching names. The [deployment drill](../deployment/rollout.md) is still required before changing a hosted football database.

**Web · In review** · A commissioner can add Fantasy Bracket or Season Long to an existing group or create a standalone league. A returning manager can join with their football sign-in. A guest can join just the new season. Both games support [draft rehearsals](19-season-draft.md) and [sample results](20-season-results.md). Season Long supports [private import review](22-game-handoffs.md). Live feeds for both new games are pending. The hosted football pilot is unchanged.

[Commissioner on desktop](../validation/friend-groups/social-web.png) · [Returning manager](../validation/friend-groups/social-mobile.png) · [Optional friend groups](21-friend-groups.md)

## Try it with three browser profiles

Use isolated test data and the protected preview configuration for account checks. The local development server normally treats a browser without a cookie as the commissioner. The sample fixture stays outside the directory.

1. **Commissioner** · From football Home, choose **All leagues & seasons → New league**. Choose Fantasy Bracket, a league name, year and capacity. Leave the league standalone for this test. Choose **Create league → Create invite link**. Copy the link while it is visible. Anyone with it can claim an available spot for seven days. Replacing or disabling the link closes the previous one.
2. **Returning manager** · Sign in to the football league first. Open the invitation in that browser, confirm the season and display name, then choose **Join [league name]**. Open the original football entry from **My leagues** and check the same seat, picks and history.
3. **Guest** · Open the invitation in a fresh profile. Join and save the one-time guest backup code. The directory shows the new season and its league name. Other seasons and their rosters stay private. Try signing out, selecting **My leagues and guest sign-in** on the sign-in page and restoring access. Save the replacement code.
4. **Commissioner** · Use **Refresh** to check the roster. Create a separate Season Long league. Neither player should see it until they join. Remove the guest from the bracket. That action also disables the invitation. Refresh the guest directory and verify the bracket is gone. Check that the football roster is unchanged.

## Access and recovery

- The preview commissioner organizes all lobbies. Use a separate player profile to take a seat. Rosters and turn reminders update on refresh. Draft start locks the seats and disables all invitations for that season. Removing a member after that point leaves their seat unavailable.
- A football sign-in still covers one NFL room. Joining another game attaches that season to the verified account. Normal sign-out, passkeys and football backup recovery preserve the link. Names never grant access.
- Revoking football access or redeeming a replacement private seat link detaches the previous account. The replacement manager cannot inherit the former manager's other games. Before draft start, the commissioner can remove an inaccessible lobby entry and invite the manager again. After draft start, lost access to a detached account has no self-service repair.
- Guests can accept more invitations on the same account. Their session lasts up to 90 days. Each recovery retires the old session and code. **Backup code** can replace a lost code while signed in. Sign out before switching accounts. Separate guest and football accounts cannot yet be merged.

## Handoff to game owners

Under [Repo C52 and C54](06-decisions.md), each league plays one game mode. Choose **New season** on the league to use the same league ID in a new year. [Friend groups](21-friend-groups.md) can span several leagues. Old rosters remain separate. A duplicate year is rejected. Existing football rooms keep their IDs, URLs and saved state.

| Owner | Next integration check |
| --- | --- |
| Platform | Use the server's active membership for the requested season on every future game read, write and subscription. Recheck on reconnect and removal. Scope command retries to the season. |
| Fantasy Bracket | Use the new season ID and member IDs to assign teams. Prove a guest can draft and see results without football access. The name remains open. |
| Season Long | Use a synthetic 12-manager season. Verify scheduling, keeper ownership and historical results independently of the playoff draft. |
| Playoff Absorption | Keep the existing football URL, recovery and live scoring paths. Check a saved draft and a fresh rehearsal before rollout. |

The [directory API](../../apps/server/src/platform.ts) serves `GET /api/platform` for the current viewer. The [web client](../../apps/web/src/leagueDirectory.ts) sends the returned viewer tag with same-origin actions to detect account changes in another tab. The server verifies credentials and role for each request. Invitation secrets travel in a URL fragment and the request body. Only their hashes are stored. Keep invite URLs, backup codes and session cookies out of screenshots and logs.

Lobby capacities are provisional. Bracket offers 2, 4, 8, 16, 32 or 64 managers and defaults to 16. Season Long allows 2 through 32 and defaults to 12. Each game still needs its own eligibility and draft checks.

## Validation and rollout

The [API tests](../../apps/server/test/platform.test.ts) and [storage tests](../../apps/server/test/platform-adapter.test.ts) cover existing accounts, guest isolation, concurrent joins, recovery, seat replacement, independent years and migration. Run `npm run typecheck`, `npm run build` and `npm run test:postgres` with `TEST_DATABASE_URL` pointing at disposable PostgreSQL. Browser checks used separate Chromium profiles at 1280, 390 and 360 pixels with synthetic league data. Native exports cover compatibility only. The new screens are web only.

The upgrade rehearsal started with synthetic football rooms written by `3dbeac6` on SQLite and PostgreSQL. After migration, the original sessions worked and retrying a saved queue command returned its original receipt. After a bracket join, a simulated passkey return and a restart, both seasons remained accessible. Football state and event history matched their pre-upgrade snapshots. The v6 application refused to open both upgraded databases.

**Before any rollout**, follow the [football upgrade and recovery drill](../deployment/rollout.md) on a copy of the target database, verify the backup can be restored and schedule a pause in writes. Stop all previous writers and take a final backup before starting v12. Startup adds the [membership, draft, friend, archive and progress tables](../../apps/server/src/platform-db.ts) and a nullable football account link. Version 12 adds personal credentials, per-device sessions, organizers and Playoff Push links in both SQLite and PostgreSQL. Verify [draft and result counts](23-three-games.md#multiplayer-and-upgrade-checks) against a prior save. Check an existing session, a recovery and a new invitation before reopening writes. Older binaries reject v12. To roll back before reopening, stop v12 and restore the pre-upgrade backup with the previous application. Reconcile any later writes before restoring. Follow the [hosted release checklist](../deployment/hosted-preview.md) separately.
