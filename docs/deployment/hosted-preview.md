# Protected hosted preview

The selected architecture is one Render Node application serving React, HTTP commands, and WebSockets, with a managed PostgreSQL database. The user approved this approach to keep setup straightforward and preserve a path to background workers and real leagues. Local development retains SQLite. Both adapters share the same rules, command/revision contracts, and clients.

The preview password grants commissioner access to all hosted leagues. Keep it private. The original demo league still uses fictional games. Choose **Create league** on Home for [real NFL leagues](../product/16-nfl-leagues.md) with isolated rosters, seats, rooms and clocks. Use [one group link](../../README.md#invite-a-manager-on-web) before the draft or private links for reservations and recovery.

## Live preview and verification

[Commissioner sign-in](https://howieszn-preview.onrender.com/sign-in) · [Open the protected preview](https://howieszn-preview.onrender.com) · [Matchups](https://howieszn-preview.onrender.com/matchups) · [Practice a draft](https://howieszn-preview.onrender.com/practice) · [Rosters & Draft](https://howieszn-preview.onrender.com/setup/rosters) · [Draft order](https://howieszn-preview.onrender.com/setup/order) · [Scoring & Ties](https://howieszn-preview.onrender.com/setup/scoring) · [Release log](https://howieszn-preview.onrender.com/updates) · [Check the running release](https://howieszn-preview.onrender.com/healthz)

On December 15, 2026, fresh public health checks verified the release labels and exact commit prefixes for both NFL releases. [Feed health](https://howieszn-preview.onrender.com/healthz?nfl=1) reported 14 projected playoff teams, 254 players and defenses and 15 Week 14 games. Regular-season success timestamps advanced on repeat checks. The postseason schedule loaded without confirmed game pairings. The seven public application entry points still served the sign-in form over HTTPS. [Authenticated checks](../product/16-nfl-leagues.md#verification-on-december-15-2026) used disposable PostgreSQL data and separate browser sessions.

Fresh public health checks via Firecrawl on December 13 and 14, 2026 returned HTTP 200 for the first nine releases below. The workspace shell cannot reach the service directly. The invitation page also returned HTTP 200 and showed guidance for a missing link without disclosing any league data. After release 2026-12-13.4, fresh requests to both the homepage and `/sign-in` returned HTTP 200 with the commissioner sign-in form. The user confirmed access after that release. After release 2026-12-13.5, fresh requests to the homepage, `/sign-in` and `/practice` all returned HTTP 200 with the sign-in form. Release 2026-12-13.6 also returned the form and HTTP 200 at those three addresses and at `/setup` and `/updates`. Release 2026-12-13.7 returned HTTP 200 and the sign-in form at all five addresses and at `/setup/order`. The draft order link preserved its destination in the form action. On December 14, release 2026-12-14.1 returned HTTP 200 and the commissioner form at all six addresses. Practice, setup, order and release log links kept the correct destination after sign-in. Release 2026-12-14.2 returned HTTP 200 and the sign-in form at all six addresses and at `/setup/scoring`. The scoring form kept the correct return path. Authenticated checks used a separate local PostgreSQL rehearsal.

| Release | Running commit | Change |
| --- | --- | --- |
| 2026-12-13.1 | `3ed677b8a1c6` | Draft layout, published lineup locks, draft history and connection recovery |
| 2026-12-13.2 | `728883ba9834` | Private manager invitations, seat permissions and revocation |
| 2026-12-13.3 | `e2b55a803a16` | Optional pick clocks, server autopicks and recovery after a restart |
| 2026-12-13.4 | `388929c74de0` | [Mobile browser sign-in](../validation/hosted-preview/mobile-sign-in.png) and independent commissioner sessions |
| 2026-12-13.5 | `71eeb679bcd2` | [Private practice drafts](../product/15-draft-room-hierarchy.md#private-practice) with one or four teams, undo, tab resume and a team recap |
| 2026-12-13.6 | `56eef7ce9d95` | [Guided commissioner setup](../product/13-build-status-and-decisions.md#guided-commissioner-setup) and the [downloadable release log](../product/CHANGELOG.md) |
| 2026-12-13.7 | `cf954f732ba1` | [Custom draft order](../product/13-build-status-and-decisions.md#custom-draft-order) with individual swaps, manager ranking and seat validation |
| 2026-12-14.1 | `43f6e53a5dbc` | [Practice saved or proposed draft seats](../product/13-build-status-and-decisions.md#private-practice-drafts), personal pick schedules and a browser checklist in the release log |
| 2026-12-14.2 | `08d1d58aac2f` | [Position scoring](../product/13-build-status-and-decisions.md#position-scoring) restores base inheritance after deselection and clears the custom badge |
| 2026-12-15.1 | `e536ee6fed08` | Separate NFL leagues, friends’ invitations, projected playoff rosters, weekly stats and live postseason scoring |
| 2026-12-15.2 | `4f38109c652d` | Draft cutoff at first kickoff, concurrent queue edits during pick review and lineup swap suggestions |
| 2026-12-15.3 | `e20ac3647239` | [Group signup](../product/16-nfl-leagues.md#inviting-friends), live capacity, private reservations and permanent membership |
| 2026-12-16.1 | `eac1c719ec47` | [Mobile and desktop web design system](../product/17-web-design-system.md), personalized home, draft room, scoring and [test gallery](../product/CHANGELOG.md) |
| 2026-12-17.1 | `b403a34e7fe6` | [Draft pool](../product/16-nfl-leagues.md#draft-pool), private practice, suggested teams and [phone and desktop walkthrough](../product/CHANGELOG.md) |
| 2026-12-17.2 | `02d90d7fdb7d` | [Playoff bracket](../product/16-nfl-leagues.md#playoff-bracket), balanced Wild Card opponents, [Matchups](https://howieszn-preview.onrender.com/matchups) and [device checks](../product/CHANGELOG.md) |
| 2026-12-17.3 | `db09972633f6` | [One-screen bracket](../validation/bracket-zoom/preview.png), [section zoom](../validation/bracket-zoom/zoom.png), team codes and [device walkthrough](../product/CHANGELOG.md) |
| 2026-12-17.4 | `933f5a23034e` | [Configurable bench spots](../product/16-nfl-leagues.md#bench-spots), reserve rounds, [Rosters & Draft](https://howieszn-preview.onrender.com/setup/rosters) and [device walkthrough](../product/CHANGELOG.md) |
| 2026-12-17.5 | `04769f14806b` | [Draft scheduling, live check-ins, pause and undo](../product/16-nfl-leagues.md#draft-night), [game-day Home, lineup moves, league scores and standings](../product/16-nfl-leagues.md#game-day) |
| 2026-12-17.6 | `7ab1f94f8b6a` | [Starter comparisons and sharing](../product/16-nfl-leagues.md#sharing-matchups), protected links to all games and rounds, and [device checks](../product/CHANGELOG.md) |
| 2026-12-17.7 | `9c787fb255e2` | [One slot per manager in shared and pool drafts](../product/16-nfl-leagues.md#draft-order), [Snake or Linear](https://howieszn-preview.onrender.com/setup/order), [practice](https://howieszn-preview.onrender.com/practice) and [device checks](../product/CHANGELOG.md) |
| 2026-12-17.8 | `bf559deef38a` | [Sort draft players and see FPPG](../product/16-nfl-leagues.md#sorting-draft-players), [draft room](https://howieszn-preview.onrender.com/draft) and [device walkthrough](../product/CHANGELOG.md) |
| 2026-12-17.9 | `4cec8eef6dd4` | [League-scored FPPG](../product/16-nfl-leagues.md#sorting-draft-players), [scoring setup](https://howieszn-preview.onrender.com/setup/scoring) and [draft walkthrough](../product/CHANGELOG.md) |
| 2026-12-20.1 | `66abf1419a10` | [Draft research](../product/16-nfl-leagues.md#draft-research), [draft room](https://howieszn-preview.onrender.com/draft) and [test log](https://howieszn-preview.onrender.com/updates) |
| 2026-12-20.2 | `bb3244eac4e1` | [Multiplayer rehearsal](../product/16-nfl-leagues.md#multiplayer-rehearsal), [create a league](https://howieszn-preview.onrender.com/) and [test log](https://howieszn-preview.onrender.com/updates) |
| 2026-12-21.1 | `4b6b4de89bee` | [Commissioner tools](../product/16-nfl-leagues.md#commissioner-tools), [bracket](https://howieszn-preview.onrender.com/matchups) and [test log](https://howieszn-preview.onrender.com/updates) |
| 2026-12-21.2 | `ef79a71e97b9` | [Start when everyone is ready](../product/16-nfl-leagues.md#draft-night), [draft lobby](https://howieszn-preview.onrender.com/draft) and [test log](https://howieszn-preview.onrender.com/updates) |
| 2026-12-23.1 | `d57933e7861b` | [Manager accounts](../product/16-nfl-leagues.md#manager-accounts), [draft and playoff recaps](../product/16-nfl-leagues.md#following-a-season) and [seven-step checklist](https://howieszn-preview.onrender.com/updates) |
| 2026-12-23.2 | `bd7e8ea38594` | [Three-slide invitation guide](https://howieszn-preview.onrender.com/how-to-play), [manager instructions](../product/16-nfl-leagues.md#how-to-play) and [five checks](https://howieszn-preview.onrender.com/updates) |
| 2026-12-23.3 | `b6773f542261` | [Successful join confirmation](../validation/how-to-play/joined.png) and [first-visit checks](https://howieszn-preview.onrender.com/updates) |
| 2026-12-23.4 | `6eaaa9bc548b` | [Week 16 live rehearsal](../product/16-nfl-leagues.md#week-16-live-rehearsal), [draft deadline](../validation/week-16/lobby.png) and [six device checks](https://howieszn-preview.onrender.com/updates) |

For 2026-12-23.4 both health endpoints returned `ok` and commit `6eaaa9bc548b`. The field had 14 projected playoff teams and 246 draft options. The pinned Week 16 feed returned 16 games, zero stat lines before play and a first kickoff at 2026-12-25 01:15 UTC. All four feed checks succeeded. All 34 protected routes returned the expected sign-in form. The invitation page offered recovery for incomplete links and included the live Week 16 description. Fresh mobile and desktop browser sessions verified return paths, passkey origin and backup-code controls. No hosted leagues or accounts were created for these checks.

All 476 tests passed with SQLite and PostgreSQL. The clean archive reproduced the tested build and native export succeeded. On isolated PostgreSQL, four independent browsers joined, checked in, made eight manual picks, finished 128 unique picks, arranged teams and followed synthetic scores over WSS. A fifth signup was blocked. The clients retained points through a feed outage and received corrected scores. An expanded starter’s league points matched the NFL stats search on another device. The manager filter returned 24 starters and four managers appeared in the final standings. All six checklist items and five screenshots worked on both layouts, including saved progress, download and navigation. A separate replay used 425 actual Week 15 stat lines from ESPN’s 16 games to finalize eight matchups. Week 16 provider latency cannot be measured before kickoff.

For 2026-12-23.3 both health routes returned `ok` and commit `b6773f542261`. All three NFL feeds refreshed. All 34 protected routes returned HTTP 200 and the expected sign-in forms. The live invitation page included the updated successful join redirect and recovery for incomplete links. Fresh phone and desktop Chromium sessions verified sign-in options and return paths without accessing hosted league data.

The clean archive build matched the tested files. All 460 checks passed with PostgreSQL and SQLite. In disposable leagues, the commissioner saw a new manager before the guide was dismissed. Duplicate names, full leagues, invitation previews and recovery did not trigger the guide. Two managers joined by private invitation after the draft started. The guide waited for one manager’s pick and closed when the other manager came on the clock. The [test log](https://howieszn-preview.onrender.com/updates) passed mobile and desktop checks for five tasks, four screenshots, downloaded progress and tutorial replay. Phone checks used browser emulation.

For 2026-12-23.2 both health routes returned `ok` and the expected release commit `bd7e8ea38594`. All three NFL feeds refreshed. The projected field had 14 teams and 247 draft options. The regular-season feed covered 16 games in Week 15. No postseason games had confirmed pairings.

All 34 protected entry routes returned HTTP 200 and the expected sign-in forms. The incomplete invitation showed recovery guidance. Fresh Chromium sessions at phone and desktop sizes verified the tutorial return path and manager sign-in options. The hosted checks used no league credentials.

A clean archive built the same files as the tested workspace. All 457 checks passed with SQLite and PostgreSQL. On a disposable PostgreSQL service, the [four-manager rehearsal](../product/13-build-status-and-decisions.md#how-to-play) covered first joins, skipping, replay and draft start. A separate manager joined through a private invite, signed out and returned with a second invitation without repeating the welcome. Switching to Linear and Shared manager bench updated an open guide and its replay. Both layouts passed the gallery, checklist persistence and download checks. Touch input used device emulation.

For 2026-12-23.1 the protected service returned `ok` and commit `d57933e7861b` on both health routes. The refreshed field included 14 projected teams and 247 draft options. Of those, 238 had season totals, dated game logs and win results. The regular feed recorded 425 stat lines across 16 Week 15 games. No postseason games had confirmed pairings.

All 33 protected entry routes returned HTTP 200 with manager and commissioner sign-in and the expected return paths. An incomplete invitation offered recovery. Fresh mobile and desktop Chromium sessions verified both forms, the backup code option and a passkey request for the correct Render hostname with user verification required. No hosted league was used for sign-in or gameplay tests.

The clean archive build matched the tested web output. All 453 checks passed with PostgreSQL and SQLite. The [two local rehearsals](../product/13-build-status-and-decisions.md#manager-accounts-and-the-playoff-rehearsal) included a browser handoff on pick 11.03 and a 128-pick draft with no autopicks. Both screens verified seven independent checks, downloaded progress, 11 screenshots, four destinations and reloads. Physical passkey sync and actual live NFL latency remain outstanding.

For 2026-12-21.2 both health routes returned `ok` and commit `ef79a71e97b9` after the push to `preview/protected-hosting`. All three NFL feeds refreshed. The field contained 14 projected teams and 258 draft options, 243 with dated game logs and win results. The regular schedule returned 16 Week 15 games. The postseason feed had no games yet.

All 33 protected links returned HTTP 200 with the expected sign-in forms and destinations. A missing invitation token showed recovery guidance. Fresh Chromium sessions checked 14 routes at phone width and three at desktop width. No private hosted leagues were changed.

A clean archive build matched the tested web output. All 430 automated checks passed including PostgreSQL, and headless exports passed for iOS and Android. A [four-manager rehearsal](../product/13-build-status-and-decisions.md#starting-when-everyone-is-ready) on disposable data verified a start two days early, withdrawals, reconnection, the first pick, and restarting from the queue and Home. Mobile and desktop checks covered all eight gallery images, three links, checklist persistence and the downloadable log.

For 2026-12-21.1 both health routes reported commit `4b6b4de89bee` and a healthy service. The three NFL feeds refreshed successfully. The projected field had 14 teams and 258 draft options, including 243 with dated game logs and win results. The regular schedule reported 16 games in Week 15. No postseason games were scheduled yet.

All 33 protected entry points returned the expected sign-in forms and return paths. The invitation route without a token showed recovery guidance. Fresh phone and desktop Chromium sessions verified sign-in and return links. No hosted leagues were edited.

All 423 automated checks passed, including PostgreSQL, with zero skips. A clean install passed type checks and reproduced the web build. The [four-manager test](../product/13-build-status-and-decisions.md#commissioner-tools) ran on an isolated local league with a fresh provider pull. Phone and desktop checklist testing covered nine screenshots, three links, the saved checkmark and downloaded Markdown.

For 2026-12-20.2 both health routes reported commit `bb3244eac4e1` and a healthy service. The three NFL feeds reported success. The projected field had 14 teams and 250 draft options, including 237 with dated game logs and win results. Week 15 had 16 games. The postseason schedule had no published games.

All 33 protected routes served the expected sign-in form and preserved return paths. The bare invitation route offered recovery guidance. Fresh Chromium sessions verified the sign-in layouts and links at phone and desktop widths. Hosted checks were read-only.

All 405 automated checks passed with PostgreSQL and no skips. A clean offline install passed type checks and reproduced the web assets. The [four-browser rehearsal](../product/13-build-status-and-decisions.md#multiplayer-rehearsal) used disposable PostgreSQL data and went from group signup to a shared champion. The mobile and desktop release log checks covered all 11 screenshots, four links, a saved checkmark and the downloaded checklist.

For 2026-12-20.1 both health routes reported commit `66abf1419a10` and a healthy service. The live field contained 14 projected playoff teams and 250 draft options. All 237 options with season totals also had dated game logs and win results. The other 13 lacked a recorded average. All three NFL feeds reported success. The playoff schedule had no published games yet.

All 33 protected routes returned sign-in forms with the expected return paths. An incomplete invitation showed recovery guidance. Fresh phone-sized and desktop Chromium sessions verified the Draft, Practice and What’s new links through the public sign-in screen. Signed-in rehearsals used disposable leagues on local PostgreSQL. The [test log](../product/CHANGELOG.md) includes seven screenshots from those rehearsals.

For 2026-12-17.9 both health routes returned HTTP 200 with commit `4cec8eef6dd4`. The live field contained 14 projected playoff teams and 252 draft options. All 240 options with season totals had complete game logs and results for win bonuses. The other 12 lacked a recorded average. All three NFL feeds reported success. All 33 protected routes returned sign-in forms, deep links kept their return paths and an empty invitation showed recovery guidance.

All 365 automated checks passed with PostgreSQL and no skips. An independent decimal calculation on fresh public data matched the 240 averages in each of six scoring configurations, including custom QB, WR, TE and defense rules. A clean offline install passed type checks and reproduced the web assets. In an isolated league [two browsers verified the saved scoring rules](../product/13-build-status-and-decisions.md#league-scoring-for-fppg). The six screenshots, three test links, persistent checklist and downloadable log passed mobile and desktop checks.

For 2026-12-17.8 both health routes returned HTTP 200 with commit `bf559deef38a`. The three NFL feeds reported success with 14 projected teams, 252 draft options, 16 Week 15 games and no confirmed playoff games. A separate fresh pull of the public data through this release’s field parser returned 240 league-scored averages and 12 missing averages under default rules. All 33 protected entry routes served sign-in forms, deep links preserved their return paths and an invitation without a token showed recovery guidance.

All 356 automated checks passed with PostgreSQL and no skips. A clean offline install passed type checks and reproduced the web assets. The [authenticated draft rehearsal](../product/13-build-status-and-decisions.md#sortable-draft-columns-and-fppg) used a disposable league. Mobile and desktop browser checks covered the test log, six screenshots, both draft links and the downloaded checklist.

For 2026-12-17.7 both health routes returned HTTP 200 with commit `9c787fb255e2`. All 33 protected entry routes returned the sign-in form. Setup, Draft order, Practice and the other deep links retained their return paths. Opening the invitation page without a token showed missing-link guidance. The three NFL feeds reported success with 14 projected teams, 252 draft options, 16 Week 15 games and no confirmed postseason pairings.

All 346 automated checks passed with PostgreSQL and no skips. An offline install passed workspace type checks and produced identical web assets. Two [128-pick draft rehearsals](../product/13-build-status-and-decisions.md#one-seat-per-manager-and-selectable-draft-order) used disposable data. The test log, its six screenshots, three setup and practice links and the downloaded checklist passed on desktop and mobile layouts. Hosted checks were read-only.

For 2026-12-17.6 both health routes returned HTTP 200 with commit `7ab1f94f8b6a`. All three NFL feeds reported success. The projected field included 14 teams and 252 draft options. The schedule had 16 Week 15 games and no confirmed playoff games. All 33 protected entry routes served a sign-in form, including all 15 game and four round links with the correct return destinations. The invitation page without a token showed missing-link guidance.

All 323 automated checks passed. A clean offline install passed workspace type checks and reproduced the web assets. [Signed-in testing](../product/13-build-status-and-decisions.md#compare-starters-and-share-scores) used local HTTPS and disposable PostgreSQL. It covered the same game link in two browsers after a 128-pick draft, all 15 simulated playoff decisions, the champion, earlier rounds, the mobile and desktop walkthrough and its six screenshots. Hosted verification used read-only requests.

For 2026-12-17.5 both health routes returned HTTP 200 with commit `04769f14806b`. The field showed 14 projected teams and 252 draft options. Each NFL feed reported success, with 16 Week 15 games and no confirmed playoff games. Fourteen entry routes served the commissioner sign-in form. The invitation page without a token showed missing-link guidance. The new Timing, Draft, Teams, Scores and NFL pages each preserved their sign-in destination.

All 309 automated checks passed. A clean offline install passed workspace type checks and reproduced the web assets. Two [signed-in profiles](../product/13-build-status-and-decisions.md#draft-night-and-game-day) rehearsed scheduling, generic signup, check-ins, undo, all 128 picks and a bench substitution in an isolated PostgreSQL NFL league. No hosted league state changed during verification.

For 2026-12-17.4 both health routes returned HTTP 200 with commit `933f5a23034e`. The projected field included 14 teams and 252 draft options. All three NFL feeds reported successful refreshes, with 16 Week 15 games and no confirmed postseason games. The nine web entry points returned the sign-in form for browser requests. The new roster link preserved its destination through the form action. An incomplete invitation showed missing-link guidance.

All 262 automated checks passed, including both databases. A clean install reproduced the web assets and passed type checks. [Signed-in testing](../product/13-build-status-and-decisions.md#bench-spots) used isolated leagues. Another 48 simulated postseasons covered all three formats and every manager count with zero, one, two or five bench spots. Each retained every drafted player exactly once and preserved team scores after settlement. No hosted league settings, picks or scores were changed during verification.

For 2026-12-17.3 both health routes returned HTTP 200 with commit `db09972633f6`. The feeds refreshed with 14 projected teams, 252 draft options, 16 games for Week 15 and no confirmed postseason games. Matchups, the release log and the other six application entry points showed the protected sign-in form. A request without a complete invitation returned the missing-link instructions.

All 245 automated checks passed. A clean install reproduced the web build byte for byte. Signed-in testing used disposable leagues, recorded NFL scores and a simulated postseason. Browser checks covered all five sections, all 15 games, shared initials, nine screen sizes and the downloaded checklist. Both Expo bundles built. Physical device testing is still open.

For 2026-12-17.2 both health routes returned HTTP 200 and commit `02d90d7fdb7d`. All feeds refreshed successfully, with 14 projected playoff teams, 252 draft options, 16 Week 15 games and no postseason games on the schedule yet. Matchups and the seven existing entry points returned the protected sign-in form. An incomplete invitation showed missing-link guidance.

All 241 automated checks passed. A clean install reproduced the web assets byte for byte. [Signed-in testing](../product/13-build-status-and-decisions.md#playoff-bracket) used isolated PostgreSQL leagues, a recorded NFL week and a simulated postseason. At startup the service upgrades original automatic draws in eligible four- and eight-manager lobbies and records an activity entry. Started drafts keep their draw. No hosted test picks or results were submitted.


For 2026-12-17.1 on December 17, 2026 UTC, [health](https://howieszn-preview.onrender.com/healthz) and [feed health](https://howieszn-preview.onrender.com/healthz?nfl=1) returned HTTP 200 with the expected release and running commit. All three feeds had successful refreshes. The field showed 14 projected playoff teams and 252 draft options. The Week 15 schedule covered 16 games. The playoff feed had no scheduled games yet.

Home, sign-in, practice, setup, order, scoring and updates all returned HTTP 200 and the commissioner sign-in form. An incomplete invitation showed missing-link guidance. Signed-in checks used isolated local PostgreSQL data for [a four-manager draft and two private rehearsals](../product/13-build-status-and-decisions.md#draft-pool). No hosted league was modified. All 229 automated checks passed, and a clean install from the release commit produced byte-identical web assets.


On December 16, 2026, fresh public requests to [health](https://howieszn-preview.onrender.com/healthz) and [feed health](https://howieszn-preview.onrender.com/healthz?nfl=1) returned HTTP 200, the expected release and the matching commit. All three feeds reported successful refreshes. The projected field included 14 teams and 252 draft options. The regular season showed 16 games for Week 15. No postseason game was underway.

Home, sign-in, practice, setup, order, scoring and updates returned HTTP 200 with the updated commissioner form. The bare invitation route showed the missing-link guidance. Signed-in checks used isolated local data, including the [full group signup and draft rehearsal](../product/16-nfl-leagues.md#web-design-verification-on-december-16-2026). No hosted invitations or picks were created. A clean install and production build from the release commit reproduced the local JS and CSS asset names.

The December 15 group release returned HTTP 200 with the matching release and commit on `/healthz?nfl=1`. All three NFL feeds reported successful refreshes, with 14 projected clubs and 252 draft options. The public home, sign-in, practice, setup, order, scoring and updates routes showed the commissioner form. The invitation page without a token showed **Invitation unavailable**. The signed-in signup and draft rehearsals ran on isolated PostgreSQL 18. No hosted manager spots were used for testing.

The user deployed revision `97e2c10` through Render and confirmed the following live browser checks on November 11, 2026:

- Preview sign-in succeeds.
- The application shows Connected.
- Saving a league-name change updates a second tab without refreshing.
- The saved name remains after reloading.

These user-reported checks predate the December releases. Live persistence after a restart remains unverified.

## Publish a reviewed milestone

1. Use Node 24.22.1. Run `npm ci`, `npm run typecheck`, `npm run test:postgres` with a disposable test database, and `npm run build`. Run `npm run export:native` for shared or native changes. Rehearse affected flows on desktop and mobile web using isolated data.
2. Use the UTC date and next sequence for `HOWIESZN_RELEASE` in [render.yaml](../../render.yaml). Add the same label and a plain-language entry at the top of the [release log](../product/CHANGELOG.md). Use the existing heading, description, **Try it**, **Good to know** and link format. Include only reviewed screenshots from disposable leagues. Add any new screenshot paths to the allowlist in [ReleaseLog.tsx](../../apps/web/src/ReleaseLog.tsx). Run the tests and web build with the final entry and check the gallery, test checkbox and downloaded checklist. Commit the label, entry and tested changes together.
3. Fast-forward `preview/protected-hosting` using `git push origin HEAD:refs/heads/preview/protected-hosting`. Render's [Blueprint sync](https://render.com/docs/infrastructure-as-code) applies the changed environment value and redeploys the service. Application auto-deploy stays off for ordinary source and documentation pushes.
4. Read a fresh `/healthz` response. Check HTTP 200, `ok`, the release label and the first 12 characters of the release commit before sharing the link. A successful push alone cannot confirm deployment. If the service still reports the old build, check Blueprint sync and service build logs.
5. Check the public entry point in a fresh browser session. Verify the home page, `/sign-in`, `/how-to-play`, `/draft`, `/teams`, `/matchups`, `/matchups/scores`, `/matchups/nfl`, `/setup/timing`, `/practice`, `/setup`, `/setup/rosters`, `/setup/order`, `/setup/scoring` and `/updates` show the commissioner form without a browser prompt, HTTP error text or private league data. Give commissioners the direct `/sign-in` URL or use `/practice` to return them to practice after sign-in. Managers join via a group or private invitation and can return with their own passkey or backup code.

## Upgrading the football pilot

Use the [v6 to v11 upgrade and recovery drill](rollout.md) before deploying the platform review branch. The current release serves the original football experience. The candidate adds a public `/leagues.html` entry and its public assets. A signed-out `GET /api/platform` returns an empty directory. Membership checks still gate private season data.

## Resources and cost boundary

[render.yaml](../../render.yaml) declares two resources in the same Oregon region:

| Resource | Prepared configuration |
| --- | --- |
| Application | Native Node 24.22.1, Starter plan, one instance |
| Database | PostgreSQL 18, `basic-256mb`, 5 GB storage, private application access |

These are billable-plan identifiers, not price quotes. The user created the application and database through Render; exact charges and retention/backup settings remain unavailable to the assistant. Review current dashboard charges before changing resources. No hosting account or purchase was made by the assistant.

The application has no persistent local disk requirement. Its database connection comes from Render's private `fromDatabase.connectionString` binding. `ipAllowList: []` disables external database connections while allowing Render's internal connection. Keep the application and database in the same region.

## Initial account and deployment setup

1. Create a Render account at [the official registration page](https://dashboard.render.com/register), using GitHub sign-in if available.
2. Authorize access to `nkjchamp/howieszn` once the prepared branch is available. The deployment branch is `preview/protected-hosting`.
3. Import the repository as a Blueprint using its root `render.yaml`, selecting that branch. Current dashboard labels may differ; the resource preview should show one Node application and one PostgreSQL database.
4. Review the displayed application/database charges and configuration before creating resources. Deploy the Blueprint when acceptable.
5. After deployment, open the application's HTTPS URL. The preview username is `preview`; the password is generated in the application environment settings. Obtain it there and keep it private. Do not paste it or a database URL into chat.
6. Confirm that the page shows Connected. Share the public application URL and any sanitized error text if assistance is needed.

The existing preview already has these resources. Keep the application and database bindings intact when releasing updates. The PostgreSQL adapter performs additive schema initialization before the application starts listening.

## Startup contract

Build with `npm ci --include=dev && npm run build`. Development tools are required during the build even though `NODE_ENV=production`. Start with `npm run preview`.

| Setting | Source / requirement |
| --- | --- |
| `DATABASE_URL` | Managed PostgreSQL private connection; required, with no SQLite fallback |
| `PREVIEW_USERNAME` | Defaults to `preview` |
| `PREVIEW_PASSWORD` | Host-generated secret, at least 32 UTF-8 bytes |
| Allowed origin | Render's `RENDER_EXTERNAL_URL`; an exact `PREVIEW_ORIGIN` can override it |
| `HOWIESZN_DB_SCHEMA` | Defaults to `howieszn`; tests use their own namespaces |
| `PORT` / `HOST` | Host-provided port, bind address `0.0.0.0` |
| `HOWIESZN_RELEASE` | Reviewed release label set by the Blueprint |
| `/healthz` | Public liveness, optional release label and shortened Render commit ID. No league or credential data |

The preview gate, exact origin, and built web directory are validated before connecting to PostgreSQL or running migrations. Invalid database URLs and database initialization errors produce safe messages without logging credentials. A valid session or existing commissioner Basic credentials protect the built application, league API and WebSocket handshake. The public routes serve only the health check, sign-in experience and invitation exchange.

A signed-out browser navigating to the homepage sees the same form as [the direct sign-in URL](https://howieszn-preview.onrender.com/sign-in). The direct URL also works when an embedded browser omits HTML request headers. A standard form posts to `/sign-in` from the configured origin. Valid credentials create a seven-day HttpOnly, SameSite=Lax cookie with Secure enabled on the HTTPS preview. Signing out ends this browser's session across its open tabs. Other devices stay connected. Basic credentials remain supported for compatible clients. Unauthenticated API requests still return HTTP 401.

Managers open `/api/join` with a league UUID in the query string for NFL leagues. The demo uses the same route without a league parameter. The browser reads the token from the URL fragment and clears it. For a group link, a same-origin POST to `/api/join/preview` validates the token and returns the league name and capacity. It does not claim a spot. Only the explicit join action exchanges the token via a same-origin POST for a Secure, HttpOnly cookie. Keep invitation URLs out of logs, tickets and screenshots.

Manager accounts use WebAuthn through @simplewebauthn/server. Registration requires a live manager session. Both ceremonies require user verification, the configured origin and a one-use challenge lasting two minutes. An unfinished prompt expires on restart. Passkeys are bound to the site hostname. Before changing domains, have managers save a backup code or use a private invitation on the new site. Avoid logging account and sign-in request bodies.

Public allowed origins must use HTTPS and contain only scheme, hostname, and optional port, without a path or trailing slash. Loopback HTTP is supported for local testing. A custom domain requires updating the configured origin before using commands or WebSockets through that domain.

## Persistence and future scaling

PostgreSQL stores JSONB league snapshots, command receipts, revision events, and schema migrations. Every command locks the league row and atomically commits its accepted state, receipt, and event. Repeated command IDs resolve before stale-revision rejection; a failed transaction rolls back all related writes. Restarting preserves accepted state and original command identity.

Schema version 3 adds manager access records. Version 4 adds separate commissioner sessions per browser. Version 5 adds a permanent membership flag and one group invitation record per league. Signup locks the league, checks the current link, draft phase, membership, reservations and display name, then saves the manager, team names, session and join event in the same transaction. The migration carries forward identifiable memberships, including expired and signed-out sessions. Manager history and existing queues also protect a spot from reassignment. Old revocations that left no record cannot be reconstructed.

Version 6 adds nullable passkey ID, public credential data and backup hash columns to manager access. Unique indexes route a returning manager to one league without disclosing its name. A return checks the saved credential under the league lock and replaces the session in the same transaction. Recovery consumes the code and clears the old passkey. The only copy of a new backup code sent to the browser is the creation response. Sign-out retains the methods. Private invitation redemption and revocation clear them.

Private invitations and sessions store only token hashes. Group invitations store a random nonce and expiry. The protected preview signs the nonce and league ID with a separate HMAC domain so the commissioner can recover the same link after a restart. Changing preview credentials invalidates existing commissioner cookies and previously shared group links. Use **Show group link** to share the newly signed URL. Legacy commissioner command IDs remain valid and manager receipts are scoped by actor. Earlier binaries reject the newer schema. For rollback, use a compatible build or forward fix and preserve the database.

The cloud preview retains the demo and creates a new row per private league. The root commissioner session is shared. Manager sessions, invitations, receipts, events, deadlines and WebSocket changes are scoped to the selected league. Restart loads each saved league and restores outstanding draft timers. The hosted migration leaves the local SQLite database untouched. If actual SQLite records later need transferring, migrate snapshots, memberships, revisions, receipts, and events together through a reviewed paused-write cutover.

Keep the preview application at one instance. PostgreSQL protects writes from independent stores, but current WebSocket broadcasts are process-local. Multiple API instances or a scoring worker will require shared delivery/fanout over the durable events, with reconnect recovery. Multi-commissioner accounts and distributed scheduling remain separate work.

## NFL feed checks

The single application instance polls the public sources. No new secrets are needed. Check `/healthz?nfl=1` for aggregate counts and epoch millisecond timestamps. A null success timestamp immediately after a restart means a poll has yet to succeed. An unavailable feed merits a fresh check after one minute. A live game normally polls every 30 seconds. With no live games the service can wait 15 minutes. Field refresh is hourly before the bracket is final. Upstream data can lag.

Before changing seasons, refresh the [dated startup snapshot](../../apps/server/src/nfl-data/README.md), verify schedule week mapping, update the season-specific cold-start guard in `league-rooms.ts` and review league routing. Archived leagues keep their existing season and field. Keep the demo for safe synthetic replays. Never use test scores or test credentials on hosted leagues.

## Validation and live acceptance

The complete suite runs with `TEST_DATABASE_URL` set to a disposable PostgreSQL 18 database and `npm run test:postgres`. Missing configuration fails rather than silently skipping database coverage. Normal `npm test` explicitly skips the integration cases when that variable is absent. All test schemas are independently named and removed by their owner.

Local integration checks used a real PostgreSQL 18 database. They cover simultaneous initialization, concurrent commands from separate stores, duplicate retries, no-op receipts, rollback after a late SQL failure, non-destructive migrations, private queue views, and persistent restart behavior. HTTP/WebSocket tests cover the async storage boundary and protected access. The actual hosted launcher is checked for configuration failures, credential-safe errors, and state retention after restart.

Chromium also exercised the PostgreSQL-backed application behind a local HTTPS terminator with real WSS connections. Two tabs synchronized without refresh. Custom position scoring, all ninety-six picks, final scores, and capture survived refresh and backend restart; the 390px view had no overflow or JavaScript errors. Temporary credentials, certificates, servers, and QA schemas were cleaned afterward. [Desktop capture](../validation/hosted-preview/postgres-capture.png), [after restart](../validation/hosted-preview/postgres-after-restart.png), and [mobile](../validation/hosted-preview/postgres-mobile.png) show that local rehearsal, not a live Render deployment.

Before calling the live preview ready, verify its HTTPS sign-in form, Connected status, two-tab updates, mobile layout, and persistence after one live restart or redeploy. A successful local rehearsal does not validate the actual hosting account, database binding, TLS routing, or current charges.

## Configuration evidence

Current prices and exact signup screens remain unverified. The following official examples document the configuration.

- [Native Node service](https://github.com/render-examples/express-hello-world/blob/main/render.yaml): service and build/start keys.
- [PostgreSQL connection binding](https://github.com/render-examples/django/blob/main/render.yaml): `fromDatabase` with `property: connectionString`.
- [PostgreSQL plan and private access](https://github.com/render-examples/wikijs/blob/master/render.yaml): `basic-256mb`, storage size, and `ipAllowList: []`.
- [PostgreSQL 18 configuration](https://github.com/render-examples/sim-on-render/blob/main/render.yaml): the selected database plan, major version 18, and connection binding.
- [External application URL](https://github.com/render-examples/9router-render-template/blob/main/render.yaml): `RENDER_EXTERNAL_URL`.

These sources verify the recipe's component shapes. Availability and charges still need dashboard validation before deployment.
