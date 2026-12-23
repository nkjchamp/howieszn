# Implementation and next decisions

## Current web release · December 23, 2026

[Private NFL leagues](16-nfl-leagues.md) covers the current product, evidence and limits. The Render service supports separate leagues, group signup and private reservations, real NFL rosters, drafting, live game data and playoff advancement. The original demo remains available. The [web design system](17-web-design-system.md) covers entry, setup, invites, the live room, practice, lineups, scoring and the test log. The latest full run passed 460 checks including PostgreSQL. See [What’s new](CHANGELOG.md) for device walkthroughs.

### [Week 16 live rehearsal](16-nfl-leagues.md#week-16-live-rehearsal)

The live rehearsal is available on web for the 2026 Week 16 slate. The December 23 feed check returned 16 scheduled games, 32 clubs and 246 draft options across 14 projected playoff teams. The [release checklist](https://howieszn-preview.onrender.com/updates) covers setup through the final standings.

Four independent Chromium sessions on local HTTPS and PostgreSQL joined a group, blocked a fifth manager, checked in, drafted eight picks manually, completed 128 unique picks and saved four pool splits. Injected scoring updates reached all four sessions. The outage test retained the prior scores, the next update changed them and finals survived a reload. These tests use illustrative game states with the real schedule and player pool. A separate offline league scored all 16 completed ESPN Week 15 games from 425 provider lines and settled all eight matchups. Live provider latency remains to be checked during the games.

### [How to play](16-nfl-leagues.md#how-to-play)

New invitees see [confirmation of the league they joined](../validation/how-to-play/joined.png) and a three-slide introduction to their draft, lineup and playoff bracket. The [guide](https://howieszn-preview.onrender.com/how-to-play) is also available from the profile menu. The [test log](https://howieszn-preview.onrender.com/updates) includes five checks and four example screens.

In an isolated four-manager rehearsal, one friend skipped the guide, another finished it and a third kept it open until the commissioner started the draft. The automatic guide closed at draft start. Touch, keyboard and replay checks covered widths from 320 to 1366 CSS pixels. Group and private claims appeared in the commissioner’s manager list before the new manager dismissed the guide. A separate test used two late private invitations. The tutorial waited while one manager picked and closed for the next when their turn arrived.

### [Manager accounts and the playoff rehearsal](16-nfl-leagues.md#manager-accounts)

Manager sign-in, live draft improvements, draft and round recaps, score changes and a shared timeline are available on web. The account release in the [test log](https://howieszn-preview.onrender.com/updates) tracks seven checks independently and exports progress with 11 screenshots.

A virtual WebAuthn authenticator in Chromium completed registration and passwordless return. A second browser recovered the same spot from the draft link, ended the old session and cleared its check-in. Reusing the code or retired passkey failed. SQLite and PostgreSQL checks covered concurrent recovery, session replacement and revocation.

Four separate browser sessions joined a disposable PostgreSQL league, made four opening picks and fast-forwarded the remaining 124. All four saved their team splits. The rehearsal covered lineup changes, score updates, published results, inherited players and all 15 matchups. The champion persisted after reload. The screens were checked at widths from 320 to 1366 CSS pixels.

A second rehearsal used the freshly pulled 14-team field with 247 draft options. Four phone-sized Chromium sessions at 360, 390, 412 and 430 CSS pixels made all 128 distinct selections through the player and confirmation screens. At pick 11.03 a new browser recovered one manager’s seat with a backup code and made the pick. No selections used autopick. All four managers saved team splits and lineups, followed simulated games through all four rounds and saw the same champion after reload.

An independent calculation from the regular-season feed matched all 177 scored players and defenses in the refreshed field under default half-PPR rules. Week 15 had 16 finals and no live game. Actual in-game feed latency, physical phones and cross-device passkey sync remain unverified. Native checks were limited to type checks, tests and headless builds. The multiplayer runs used simulated playoff results.

### [Starting when everyone is ready](16-nfl-leagues.md#draft-night)

The last check-in gives the commissioner a [one-tap start](../validation/draft-ready/ready.png) even before a scheduled meeting. The server rechecks each manager’s live status when it processes the request. The commissioner can still review the room and confirm a start with absences.

Four Chromium sessions in a disposable PostgreSQL rehearsal joined the same league and checked in for a draft scheduled two days ahead. Withdrawing and reloading removed the shortcut. One tap opened the first pick for everyone, and the selection reached the other managers. After resets, the commissioner also started from the player queue and Home. Layout checks used browser emulation from 320 to 1366 CSS pixels. Native checks covered client logic, type checks and headless iOS and Android exports. Physical phones were outside this run.

### [Commissioner tools](16-nfl-leagues.md#commissioner-tools)

Commissioners can refresh the NFL field before drafting, swap Wild Card matchups or reset a draft before the first NFL playoff kickoff. A multiplayer rehearsal can restart after the championship. Reset keeps manager access, draft order, league rules and the saved Wild Card draw. The [confirmation](../validation/commissioner-tools/reset-season.png) offers a picks CSV and lists what the league will lose.

Four isolated Chromium sessions on local PostgreSQL used the group link and a [custom bracket](../validation/commissioner-tools/custom.png). A fresh pull from ESPN and nflverse changed the dated sample from 254 to 258 draft options. Jacksonville and Cincinnati switched seeds. During the draft a remote pick forced a new reset review. All four managers came back to an empty lobby, checked in and drafted again. The group reached the championship, exported 128 picks, reopened the same league and restored balanced matchups. Phone and desktop layouts were checked from 320 to 1366 CSS pixels. Tests used browser emulation and disposable leagues, with no changes to private hosted data.

The [server tests](../../apps/server/test/commissioner-tools.test.ts) cover manager permissions, interrupted saves, stale or unavailable feeds, simultaneous draft start, check-ins, restart persistence and kickoff restrictions. The new controls are on the web. Type checks and headless exports passed for both native platforms.

### [Multiplayer rehearsal](16-nfl-leagues.md#multiplayer-rehearsal)

A group can play an entire postseason in a separate web league. Managers draft against a saved NFL field, review suggested starters, swap players and check in for each round. The commissioner can finish a round or the entire draft, start the simulated games, review final scores and advance to the [championship](../validation/rehearsal/champion.png).

Four isolated Chromium sessions on a disposable PostgreSQL league covered two phone layouts and two desktops. Three guests joined with one link and a fifth manager saw the capacity limit. Everyone picked, then the commissioner used both draft shortcuts. All 128 picks were distinct. Managers saved teams and checked in, tracked halftime scores and reviewed the same champion after reload. The run covered 13 simulated NFL games and 15 fantasy matchups. A separate API run used all 128 manual picks.

The [four-manager server test](../../apps/server/test/multiplayer-season.test.ts) also passed on SQLite and PostgreSQL with two server restarts, simultaneous check-ins, rejected stale writes, private sessions, roster transfers and persisted results. Native exports were checked without adding native rehearsal screens. These checks used local test leagues and browser emulation. No physical phones or private hosted leagues were used.

### [Draft research and personal rankings](16-nfl-leagues.md#draft-research)

Managers can [compare players](../validation/draft-intel/comparison.png), check their last three games and see projected Wild Card opponents and byes. Web adds [My ranks](../validation/draft-intel/live-ranks.png) for each manager in this browser and [Depth](../validation/draft-intel/after-pick.png) for roster needs and remaining players. The personal list carries into practice. A live feed check returned 250 options with dated logs for 237.

Two Chromium sessions joined disposable PostgreSQL leagues using a group link. Tests covered Draft pool, Shared manager bench, a remote pick while comparing quarterbacks, a bye pick, a clock change, ordering favorites, reloading, practice and layouts from 320 to 1910 CSS pixels. With a WR override, whole yardage points and a win bonus, both sessions showed 29.5, 11.0 and 50.5 points for the same receiver, averaging 30.3. The screenshots use the dated sample field. Native checks were headless. These rehearsals used no physical device or private hosted league.

### [League scoring for FPPG](16-nfl-leagues.md#sorting-draft-players)

FPPG uses the playoff scoring engine on regular-season game logs. This supersedes the full-PPR fallback from the previous release. The [draft room](../validation/league-fppg/saved-wr.png) and [practice](../validation/league-fppg/practice-restored.png) show the same values. The [rules summary](../validation/league-fppg/saved-rules.png) includes position overrides. Reserve suggestions use these averages when comparing otherwise eligible replacements. The draft rank and autopick policy are unchanged.

In a disposable PostgreSQL league the commissioner [saved a WR override, whole yardage points and team-win bonuses](../validation/league-fppg/review.png). Two browsers checked the same player after reloading. A separate calculation matched the [418.50 points over 13 games](../validation/league-fppg/wr-math.png), or 32.2 FPPG. Another run changed and restored the rules with both browsers open, completed 128 picks and reloaded practice. The screenshots use the dated offline pool. A fresh public field check found weekly data and results for all 240 rated options out of 252. Native checks ran headlessly. No physical device or private hosted league was used.

### [Sortable draft columns and FPPG](16-nfl-leagues.md#sorting-draft-players)

[Draft players](../validation/draft-sorting/sorted.png) sort by rank, displayed name, position, NFL team, FPPG and queue priority. The completed Draft pool shows [pick order](../validation/draft-sorting/picks.png). Averages use league scoring when the regular-season totals support it. [Scoring details](../validation/draft-sorting/info.png) distinguish league rules from reference averages. Missing stats stay last either way.

The full run included 122 domain, 20 client, 123 server, 18 native, 69 web and four launcher checks with no skips. In an isolated HTTPS and PostgreSQL league, two browser sessions followed scoring changes, a WR override, queue priority and live picks. Sorting stayed in place after a remote update. Autopick honored the first queued player. The rehearsal completed 128 picks and verified the private practice averages after a reload. The [desktop room](../validation/draft-sorting/desktop-draft.png) and phone screenshots use the dated sample NFL field. Chromium checks covered widths from 320 to 1910 CSS pixels, the six screenshots and the downloadable checklist. A separate headless native rehearsal exercised both directions on five headers. No physical device or hosted league was used.

### [One seat per manager and selectable draft order](16-nfl-leagues.md#draft-order)

The commissioner can choose Snake or Linear in **Set Up → Draft order**. Shared manager bench and Draft pool use [one slot per manager](../validation/manager-rounds/pool-seats.png). Team bench retains per-team seats. The lobby, personal schedule, practice, live board, turn alerts, undo, bracket, history and CSV follow the same order. Draft start freezes the round size. Earlier drafts without a saved width continue in 16-pick rounds. Previously saved practice runs replay their original turns.

The full run included 118 domain, 16 client, 121 server, 18 native, 69 web and four launcher checks with no skips. Tests completed all 24 combinations of manager count, roster format and draft style. In separate HTTPS and PostgreSQL rehearsals a commissioner moved a friend to fourth, saved the order, reloaded and invited them. The guest joined from a second browser. At pick 2.01 [Snake](../validation/manager-rounds/shared-board.png) returned to that guest for their second team and [Linear](../validation/manager-rounds/pool-board.png) returned to the commissioner’s pool. Each rehearsal verified undo, resume, the history download, the first reserve at 25.01, all 128 picks and all 16 six-player lineups. Screenshots use disposable leagues and a sample projected field.

Additional Chromium checks covered 320 through 1366 CSS pixels. A headless native component test exercised six 128-pick drafts. iOS and Android exports built offline. No physical device or hosted league was used for these rehearsals.

### [Compare starters and share scores](16-nfl-leagues.md#sharing-matchups)

[Matchups](../validation/share-scores/head-to-head.png) pair each team’s starters by position and show [the scoring math](../validation/share-scores/breakdown.png) on demand. There are stable links for the 15 games and four scoreboards. A manager can preview and copy [all scores from a round](../validation/share-scores/round-message.png) or send one game through the device share sheet where available.

The full run covered 106 domain, 16 client, 117 server, 16 native, 64 web and four launcher checks without skips. Server checks exercised each link signed out, as a member and from another league. In a disposable NFL league the commissioner and a guest opened the same game after 128 picks. A separate simulated postseason ran through 15 matchup decisions, the championship and a review of earlier rounds. Mobile and desktop browsers exercised the six screenshots, checklist persistence and downloadable test log. Browser fixtures covered live preview updates and clipboard fallback. The device share sheet was simulated.

### [Draft night and game day](16-nfl-leagues.md#draft-night)

The commissioner can set a time, check attendance and correct a pick. Managers can [check in](../validation/game-day/checkin.png), opt into tab alerts, review draft history and download picks. [Home](../validation/game-day/home.png) highlights lineup gaps. [Scores](../validation/game-day/scores.png) covers all fantasy matchups with round and manager filters and [standings](../validation/game-day/standings.png). A reserve can start directly from the bench after reviewing positions and [who sits](../validation/game-day/choose.png).

The integrated test used two isolated Chromium profiles over HTTPS and WebSockets with disposable PostgreSQL. A New York commissioner created a four-manager NFL league, scheduled it and downloaded the calendar file. A Los Angeles guest opened the generic invitation, saw the same instant in Pacific time and joined. Both checked in. Reloading the guest cleared one check-in without advancing the revision. Both clients saw the early start, pause, reversal, resume and all 128 final picks. The test restored both private queues without exposing either, made a replacement pick, filtered history, downloaded nine selections and checked score navigation and a saved lineup across clients. The seed field contained 254 draft options. No hosted league was used.

Automated checks covered 106 domain, 16 client, 113 server, 16 native, 54 web and four launcher cases with no skips. Additional checks reversed every available pick before completion in all three formats. A separate search checked 9,216 combinations of starter shapes, reserve positions and locks. Sample scores excluded bench points. Browser fixtures exercised long names, same-manager games, provisional and published results, corrections, earlier rounds and archives from 320 to 1366 CSS pixels. The release checklist, all ten images, direct links and Markdown download worked on both layouts.

Native iOS and Android exports built offline. Native check-ins, scheduling, paused undo, lineup moves and matchup navigation also ran in a headless component harness. Physical device behavior, background OS notifications and an actual live NFL postseason remain unverified. The protected web release remains the device test target.

### [Bench spots](16-nfl-leagues.md#bench-spots)

Commissioners can set the number of reserves per team in [Rosters & Draft](https://howieszn-preview.onrender.com/setup/rosters). New leagues start with two spots. Existing drafts and saved practice sessions keep their original length. Every reserve round follows the saved snake order, and only the six starting slots score. The [test log](CHANGELOG.md) includes eight screenshots.

Two browser profiles connected over HTTPS and WebSockets to a disposable PostgreSQL league. Changing two spots to three changed the draft from 128 to 144 picks. Both profiles saw the saved setting, manual reserve pick and nine-player rosters after reload. Isolated browser runs checked all six positions, shared reserves, pool swaps and scoring with a reserve producing stats. Zero and maximum settings, custom seats, timeouts, kickoff closure, practice replay and capture were also checked. The native controls passed simulated checks and both Expo bundles built. No physical device or live postseason results were used.

### [Playoff bracket](16-nfl-leagues.md#playoff-bracket)

Matchups opens the full draw from league creation through the championship. The preview and the actual round use the same stored pairings. On startup, SQLite and PostgreSQL upgrade only exact legacy pairings in eligible 4- or 8-manager setup lobbies. A single activity entry records the change. Draft seats, queues, invitations and existing results stay intact.

The [one-screen overview](../validation/bracket-zoom/preview.png) has four sections and a central Final four. Each opens three matchups. Browser checks across 2, 4, 8 and 16 managers covered all 15 games, duplicate initials, reduced motion, focus return, Back and reload. The smallest phone viewport was 320 × 568. The [release log](CHANGELOG.md) includes the test steps and six screenshots.

On isolated PostgreSQL over HTTPS, an NFL commissioner and an invited manager saw their own highlights. A second signed-in browser saw the new manager's name. Phone and desktop tests covered links, reload, keyboard navigation, tap targets, pool drafting and the NFL scores switch. Two browsers followed the demo through all 15 settled results, including a single confirmed winner awaiting an opponent. The native component harness checked section navigation through the final and both Expo bundles built. No physical device or live playoff game was used.

### [Draft pool](16-nfl-leagues.md#draft-pool)

The third format covers commissioner setup, personal queues, manual and automatic picks, private practice, suggested teams, legal swaps and separate benches. Existing leagues retain their selected format.

In an isolated PostgreSQL league, four browser sessions joined, a fifth manager was blocked and all 96 picks produced 16 legal teams. A mobile swap changed two teams and survived reload. A subsequent lineup change affected one team. Both desktop and phone layouts passed the [practice walkthrough](CHANGELOG.md) through a saved split and reload. Tests cover ownership, stale saves, kickoff locks, scoring and full-roster transfers. Expo bundles built for iOS and Android. Physical device checks are still separate.

## Earlier demo foundation

The following records the December 14 baseline. Its fixture and test counts describe that release.

The [protected Render preview](https://howieszn-preview.onrender.com) ran React web and PostgreSQL with fictional NFL data. Local development uses SQLite. Expo/React Native shares the TypeScript rules. The user verified sign-in, Connected status, two-tab updates and reload persistence on November 11, 2026. Public checks on December 13 verified the releases listed in the [deployment guide](../deployment/hosted-preview.md). Authenticated rehearsals of the new features used isolated data.

Run instructions are in the [repository README](../../README.md). The [technical plan](11-technical-plan.md) describes architectural boundaries; this report distinguishes executable behavior from future product scope.

The subsequent [draft hierarchy revision](15-draft-room-hierarchy.md) reorganizes the React workspace while preserving the draft command contract. It passed focused browser checks and web build/type checks locally. Release 2026-12-13.1 includes this layout. The earlier user verification predates this revision.

## What works

| Journey | Current behavior | Boundary |
| --- | --- | --- |
| Configure | Seven-step web setup with manager count, custom draft order, bench allocation, pick clock, assignment timing, fifteen scoring statistics, fractional yardage, Base/position overrides, correction window and an interactive round | Team-owned draft. Manager pools and advanced bonuses remain open. Settings lock at draft start. A paused draft still allows clock changes. |
| Invite | Commissioner creates and revokes single-use web invitations. Managers have separate sessions and private queues. | Existing fixture seats only. Native invitation handling, personal accounts and email delivery remain open |
| Draft | Sixteen team seats, six snake rounds, per-team private queues, explicit player/team confirmation, eligible autopick, pause/resume | Invited managers draft for their teams on web. The commissioner can enable timed picks or simulate untimed picks. Distributed scheduling and manager-owned pool assignment remain open |
| Practice | Rehearse saved or proposed seats with one, two, four or eight teams, follow personal picks, undo and replay | Private to the browser tab. Simulated opponents and sample rankings. Web only |
| Manage teams | Six starting slots, legal flex matching, natural positions, empty slots, bench, and per-game locks | Native and web use the same rules. Rich cross-team shared-pool assignment is pending |
| Follow scoring | Replayed facts update scores through WebSocket snapshots; score explanations reconcile, including rounding | Fifteen normalized statistics, fictional participation/outcome facts, no live vendor integration |
| Advance and absorb | Explicit reasoned fixture settlement, atomic capture, historical lineup/score snapshots, immutable roster receipt, and four-round replay | Final unresolved ties need an explicit local replay winner/reason. That does not select a production tie fallback |
| Recover | Durable command receipts on both database adapters, revision checks, private queue filtering, restart recovery, reconnect snapshots, and uncertain-delivery confirmation | No production manager authentication, push service, horizontal fanout, or operational outbox delivery |

Capture depends on bench allocation, independently of ownership. Team-specific benches transfer with the whole defeated roster. Shared manager benches transfer only defeated starters; unstarted reserves remain with the manager. Core regressions cover both scopes, same-manager outcomes, and conservation of all ninety-six drafted assets. Historical receipt views use settlement snapshots rather than a team's changing current roster.

## Guided commissioner setup

The [web flow](https://howieszn-preview.onrender.com/setup) starts with the league name and playoff format on [desktop](../validation/commissioner-setup/setup.png) and [phone](../validation/commissioner-setup/phone.png). Each of sixteen teams drafts six starters. Team benches transfer the entire defeated roster. With shared manager benches, defeated starters join the winner’s shared reserves. Commissioners can close shared assignment at round kickoff or at each player’s kickoff.

Splitting the teams among 2, 4, 8 or 16 managers gives each manager 48, 24, 12 or 6 picks respectively. Changing the manager count requires an unstarted draft, unchanged teams, empty queues and no active invitations or manager sessions. Commissioners can still reorder existing teams before drafting. The client keeps unsaved edits during in-app navigation and blocks starting a draft with pending setup changes in that tab. If another device saves different settings, the stale editor preserves its entries and offers to load the latest configuration.

[See a round](../validation/commissioner-setup/round.png) runs a separate sample draft and playoff matchup. With default scoring Jordan beats Alex 77.38 to 73.24. Under **Scoring & Ties**, select **QB**, enable **NFL team wins** in **Team results** and set the value to five. In the same sample, Alex now wins 78.24 to 77.38. Inspect individual scoring plays or the inherited players. A [single save after review](../validation/commissioner-setup/review.png) updates the league. It sends no invitations and starts no draft.

After drafting begins, the saved rules remain visible. A commissioner can try a different setup privately. The example uses fictional games and eligibility. Manager-owned drafting, adding scoring categories, custom starter counts and alternate tiebreaker sequences remain outside this release.

## Position scoring

[Scoring & Ties](https://howieszn-preview.onrender.com/setup/scoring) opens step five for commissioners. In a locked league it opens a private trial. With NFL team wins off in Base, [enable it for QB](../validation/scoring-reset/custom.png), then [turn it back off](../validation/scoring-reset/inherited.png). Team results reads “0 of 1 on”. The QB badge clears if there are no other exceptions. Review omits the bonus, and changing the base rate later updates QB too.

If Base is on, disabling the rule for just one position remains an override. Temporarily turning Base off and back on before saving preserves that choice. Earlier saves with a redundant Off are treated as inherited in setup. Viewing the page leaves the league unchanged. The next setup save omits the redundant entry.

## Custom draft order

Open [Draft order](https://howieszn-preview.onrender.com/setup/order) in **Set Up → Managers** or choose **Edit order** in the lobby. With four managers, Alex starts at 1, 5, 9 and 13. Select a manager to highlight their positions. [Swap seats 1 and 16](../validation/draft-order/seats.png) to give Alex the last pick of round one and the first pick of round two. Each team keeps its manager, private queue and playoff opponent.

[Manager order](../validation/draft-order/managers.png) ranks managers by their first pick. Moving a manager assigns them the full set of seats at the destination rank. Intervening managers shift one rank and their teams keep their relative order. Undo works inside the editor. Reset to default restores even spacing. Switching counts and back restores the unsaved order for that count.

**Review** shows seats by manager and a full list by team. **Save setup** publishes the first-round order to everyone. The server checks at save and draft start that all 16 teams appear exactly once and each manager has an equal share. Orders lock at draft start, including during pauses. The direct link then opens a private trial for commissioners. Invited managers always see the saved rules. The native app displays the saved order. Editing is available on web.

## Private practice drafts

[Practice](https://howieszn-preview.onrender.com/practice) creates a separate 16-team draft. New runs default to **My seats**, which follows the saved order and preserves each team’s number. The one-team and four-team shortcuts still offer a quick draft. From setup, commissioners can [practice proposed seats](../validation/league-practice/seats.png) as any manager, including during a locked league’s private trial. The simulation starts with fresh rosters, empty queues and no clock. It uses numeric positions to reconstruct the order. Replacing an existing practice from setup requires confirmation.

Expand [My picks](../validation/league-practice/picks.png) to follow all six rounds in practice or the shared draft. Each row shows the pick within its round, overall pick number, team and seat or selected player. The next turn is highlighted. A pass is labeled explicitly.

In practice, other teams pick automatically with small variations in how they value players. Practice preserves the first 18 fixture ranks, mixes generated offensive players by position and introduces kickers and defenses in the fifth round of the rankings. Managers can select them earlier. These sample ranks have no effect on shared picks or scoring.

The browser applies the usual roster and queue rules locally. Tab storage holds the configuration, a random seed, picks and the last queue for each edited team per turn. Reload replays those inputs. Undo returns to the state before a decision, including its queues. Finishing automatically counts as a single decision. Signing out clears the active practice run. The shared league subscription stays connected so a manager can return to a timed draft.

## Timed snake draft

The commissioner can enable a pick clock in the lobby or while paused. Existing drafts stay untimed. Pausing preserves milliseconds remaining. A different duration starts a fresh interval when play resumes. The server rejects picks, queue edits and pauses at or after the deadline until it resolves that turn. Manual replay shortcuts are unavailable during timed drafts.

At expiry, take the first eligible player from the team's private queue, otherwise the best eligible player by fixture rank. Pass only when no player fits. Attribute the pick to the system. Never charge the next manager for server downtime. Every subsequent turn gets a fresh deadline, even when the snake gives one team consecutive picks. An unpaused timed draft runs with all clients disconnected.

## Published lineups and draft history

Settlement closes lineup editing for both teams in that matchup, including empty slots and players on a bye. This also applies while a correction awaits review. Other matchups retain normal game locks. The winner can inspect the expanded roster immediately and edit the next lineup after advancement. Scores, tiebreak counts, and matchup details use the lineup saved at settlement. Older results without that snapshot use the recorded round lineup.

The web draft room reconstructs each team’s slots from accepted picks in draft order, skipping passes. My teams shows current ownership. A capture or elimination leaves draft history intact.

## Stat-correction contract and UX

Automatic winner/transfer changes require **both** gates:

1. Receipt is strictly before the configured deadline, calculated from the final NFL game's recorded round-completion timestamp. The supported range is 24–48 hours; 48 hours is a working local default.
2. The next NFL round has not begun: receipt is strictly before its first kickoff, and no game status establishes that play already started.

At either boundary or later, preserve the published winner, score snapshot, roster ownership, and later results. Missing authoritative completion/kickoff evidence also prevents an automatic reversal. Corrected facts remain available separately from the published result.

Web and native present a persistent in-app commissioner alert, the published versus proposed winner/scores, the reason automatic application stopped, and the deadline/next-round status. An early applied correction identifies changed advancement and asks managers to review affected next-round lineups. Reversal removes foreign lineup selections; it does not invent replacement starters or backfill historical decisions.

The local late-review action is **Keep published result**, with a required commissioner reason and durable audit record. Arbitrary late overrides, appeal/voting powers, push/email delivery, and an inbox with acknowledgement tracking remain separate work. A pending late correction prevents further replay advancement until reviewed; it does not freeze unrelated ongoing lineup edits. A new authoritative fact that restores the published result clears the obsolete pending proposal.

## Validation evidence

On December 13, 2026, a local SQLite rehearsal at 1366 × 768 and 390 × 844 exercised setup, all 96 picks using fixture fill, eight settlements and round-two editing. An unsaved bye-week change in a second tab stayed out of the settled lineup. An unrelated team could still edit a slot for a player on a bye. All sixteen draft rosters matched their picks after advancement and reload.

Two interrupted reads recovered through manual refresh and automatic retry while the socket stayed open. A dropped write acknowledgement required explicit confirmation and produced one revision. The shared client waits for a valid socket snapshot and current league data before restoring write access. Failed reads retry after 1, 2, 4 and then 8 seconds while the subscription is synchronized.

A second local rehearsal used the built site with PostgreSQL 18 behind HTTPS and WSS. Separate browser profiles exercised a commissioner inviting Jordan, a manager joining at 390px, reload persistence, a private queue, consecutive picks from different managers, immediate revocation, rejoining as Sam, and sign-out. The commissioner controls also worked at 360px.

A timed browser run used a 360px manager browser set three minutes ahead. Both clients showed the same frozen remainder and resumed together. A manual pick reset the next clock. At 30 seconds the server selected the queued player, the mobile confirmation for a different player became unavailable and the commissioner could pause and disable the clock. A separate PostgreSQL race between two expiry attempts and a late manager submission committed one pick.

The [mobile sign-in](../validation/hosted-preview/mobile-sign-in.png) rehearsal used Chromium in an iPhone-sized viewport over local HTTPS. It covered incorrect credentials, retry, reload, WebSocket updates from a second browser, inviting a manager and signing out across two tabs. Both the desktop commissioner and the invited manager retained access. The launcher test also confirmed that restarting preserves the session and rotating credentials invalidates it. Testing on a physical iPhone is still pending.

The table includes prior local rehearsals and the current automated suite.

| Check | Result and scope |
| --- | --- |
| Workspace TypeScript checks | All six packages/apps pass |
| Domain tests | 60 covering exact-order simulation, legacy practice saves, custom orders, seat validation, atomic setup, seat changes, private simulation, mixed sample ranks, replay, undo, timer rules, draft history, legal matching, published lineups, position win bonuses, decimal reconciliation, locks, captures, early/late/boundary corrections, missing facts, schedule merge, and complete playoff replay |
| Shared client tests | 10 covering session termination, refresh retries, reconnect ordering, response validation, uncertain acknowledgements, exact command identity, malformed WebSocket frames, and response-body timeout |
| Server tests | 65 covering custom orders, atomic settings, concurrent invitations and seating, protected setup, updates and practice navigation, browser sign-in, device-specific revocation, pick expiry, restart, invitation expiry and replacement, manager permissions, settlement locks, local and protected HTTP/WS behavior, async lifecycle, PostgreSQL adapter checks, and real PostgreSQL HTTP/WS integration. Covers migrations, concurrent writers, durable retries, rollback, privacy, and restart recovery |
| Web tests | 18 covering position scoring resets, base inheritance, seat swaps, manager moves, invalid boards, all six rounds, personal pick results, practice order mapping, checklist storage and downloaded progress |
| Native tests | 6 covering saved draft seats, active and paused countdowns, later-loss history, shared-bench destination, and changed-winner guard |
| Hosted preview tests | 4 covering the release log, startup and persistence. Invalid configuration cannot fall back to SQLite, database failures do not print credentials, and the PostgreSQL launcher preserves protected accepted state through restart |
| Web build | Production bundle generated successfully |
| Native exports | Android and iOS Metro/Hermes bundles generated successfully; no physical-device/simulator interaction test or signed distribution build |
| Commissioner setup and release log | Chromium over local HTTPS/WSS with PostgreSQL exercised all seven steps, 320px and 390px mobile widths, desktop, scoring overrides, stale sessions, saved seat counts, manager read-only access and a locked-draft walkthrough. Dropping the save response and retrying advanced the league exactly once. All fifteen gallery images opened and the nine-entry log downloaded with the expected checklist state. Checks survived a reload, synced across tabs and stayed local to the browser. Blocking storage left the checklist usable on the page. |
| Scoring reset | Local Chromium with PostgreSQL reproduced the stale QB badge. After the fix, phone and desktop checks covered custom and blank values, validation, no pending change after undoing an edit, explicit opt-outs, a saved redundant Off, independent positions, save and reload, and a private trial at 320px and 390px. |
| Custom draft order | On local PostgreSQL with HTTPS and WebSockets, a mobile commissioner swapped individual seats, changed manager rank, checked undo and reset, then saved with an invited manager connected. The manager saw the new order without refreshing. A competing edit showed a conflict. After reloading the saved settings, the first manager and all 96 picks matched the saved snake order. A post-draft private edit left the saved league unchanged. |
| Saved and proposed draft practice | On December 14, 2026, local Chromium with HTTPS/WSS and PostgreSQL exercised all four manager counts, 320px and 390px phone layouts and desktop. Tests covered swapping two teams with the same owner, a manager’s saved order after reload, replacing a practice, pause and resume, and picks 16 and 17. The locked-league walkthrough from the release log through practice and back to marking the entry tested made no POST requests and left the league snapshot unchanged. |
| [Practice on web](15-draft-room-hierarchy.md#private-practice) | Local Chromium over HTTPS/WSS with PostgreSQL. At 390px and 1366px, the shared league snapshot was identical before and after practice. Mobile request tracking recorded zero practice API writes. At 320px an invited manager saw a commissioner start the timed draft, returned to the untouched first pick and resumed the private recap. A separate tab started fresh and manager sign-out cleared the saved run. |
| Actual browser/API scenarios | Desktop and 390px mobile-web layouts, immutable pick targets, cross-tab updates without refresh, stale form preservation/conflicts, correction comparisons, and shared/historical capture receipts |
| Lost acknowledgement | Browser intercepted a POST after server commit and WebSocket advancement, then dropped its HTTP response. Recovery reused the original command ID and revision; exactly one pick existed. Repeated for the mobile pick dialog with inputs preserved |
| Protected PostgreSQL HTTPS/WSS rehearsal | Chromium behind a local TLS terminator authenticated the site and WSS with cached Basic credentials. Two tabs synchronized; custom scoring, all 96 picks, and capture survived refresh and backend restart; the 390px layout fit with no JavaScript errors. This is not a live hosting deployment |

An independent engineering review reproduced and verified fixes for unrelated shared-reserve preservation on reversal, preloaded schedule duplication, obsolete correction warnings, uncertain-action identity, and historical capture receipts. This is local implementation evidence; it establishes no provider latency, production load capacity, accessibility conformance, or customer usability result.

Representative screenshots of the actual app are in [local validation](../validation/local-foundation/README.md). Earlier HTML prototypes remain separate design studies; their state does not flow into this app.

The complete suite comprises 163 checks when `TEST_DATABASE_URL` points to a disposable PostgreSQL 18 instance. `npm run test:postgres` requires that setting. Ordinary `npm test` explicitly skips database integration cases if it is absent. PostgreSQL-backed [hosted rehearsal screenshots](../deployment/hosted-preview.md) are separate from a live hosting claim.

## Decisions and external gates

| Gate | What is still needed | Work that can continue |
| --- | --- | --- |
| Data provider and economics | Compare current official coverage, rights, delivery, corrections, and pricing before choosing. Public vendor destinations were denied by the environment proxy | Continue normalized fixture/replay contracts and coverage matrix in [14](14-sports-data-evaluation.md) |
| Live competition rules | Final tie fallback, survival measurement time, position participation rules for NFL win points, and late-review remedies | Use explicit fixture eligibility and reasoned replay decisions without claiming live defaults |
| Commissioner governance | Who can change strategic rules during competition, approvals, effective boundaries, appeals, and member notice | Preserve pre-draft rule editing and visible attributed local actions |
| Existing-league conversion | Authorized Yahoo/Sleeper/ESPN/niche samples and real pilot leagues' history acceptance sheets | Continue staged-import UX and [coverage investigation](04-history-migration.md); no importer exists yet |
| Real multiuser/mobile release | Authentication/membership, durable private subscriptions, distributed timer operation, notification delivery, measured recovery targets, physical-device UX, and distribution configuration | Continue client task testing and shared component patterns |

Next, observe commissioners using the setup, draft, and next-round flows and obtain authorized migration samples. Provider selection and a live pilot require their own evidence; a successful fixture replay does not establish readiness for a real season.
