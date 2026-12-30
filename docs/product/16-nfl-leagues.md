# Private NFL leagues on web

[Play on a phone or desktop](https://howieszn-preview.onrender.com/) · [Device test log](https://howieszn-preview.onrender.com/updates) · [Release history](CHANGELOG.md)

The 2026 league follows the NFL season beginning in 2026 and ending in February 2027. Use **Create league** on Home. Use **Multiplayer rehearsal** to play a separate season with friends today. **Practice draft** is a solo draft against simulated opponents. The example league under **My leagues** uses sample data.

## Week 16 live rehearsal

On Home, select [Create league → Week 16 live rehearsal](../validation/week-16/create.png). Pick the manager count and save the setup. Invite friends with one group link. The three-slide guide ends with weekly scoring. Save a passkey or backup code to return from another device.

- **Draft together.** Everyone can queue players and tap **I’m ready**. The commissioner can start immediately once everyone checks in. **Fast forward** uses queues and draft ranks to finish the current round or all remaining picks. The 14 projected playoff clubs freeze at draft start. Use each player's actual Week 16 opponent, including for the top two seeds.
- **Plan for two different times.** The [draft lobby](../validation/week-16/lobby.png) shows local times for the first NFL kickoff and the first game involving a club in the draft pool. As of December 23, Houston at Philadelphia on Thursday, December 24 at 8:15 p.m. ET closes group signup, new drafts and pool splits. The first game in the current pool is Green Bay at Chicago on Friday, December 25 at 1 p.m. ET. A changed projection or schedule can change that time.
- **Set starters.** Start the draft before the opening kickoff. Any draft underway, even paused, finishes automatically at kickoff. A suggested split applies if you leave a pool unassigned. Within a team, starters and reserves lock individually at their own NFL kickoff. Reserves score zero for the team.
- **Follow the games.** Matchups opens eight head-to-head scores. Tap a matchup to see [each starter](../validation/week-16/detail.png) and expand a position to check the points. The NFL tab shows all 16 games. Standings rank managers by their combined starting points. Equal totals share a rank.
- **Review the results.** Complete final box scores publish results automatically. Wins, losses and ties update if the feed corrects a score later. This one-week league has no advancement or player transfers. Sample screens in the release log use illustrative scores.

The server reads ESPN’s 2026 regular-season Week 16 scoreboard and individual game summaries separately from both the rolling current week and the postseason. During play it targets a check about every 30 seconds, then sends changes to connected devices. ESPN reporting and network delays add time. If coverage is incomplete the league keeps confirmed stats, flags a delay and waits for complete data. Week 16 remains selected when the NFL moves to Week 17. The postseason and simulated rehearsal continue to use their own feeds.

## How to play

Once a group or private invitation succeeds, the first slide [confirms the league name](../validation/how-to-play/joined.png). The commissioner can already see the new manager on the list. Opening a link or submitting a name that is already taken leaves the guide closed. **Skip** opens Home immediately. Swipe or use **Next** and **Back** to read it. On a keyboard, use the arrow keys and Escape. Tap your initial → [How to play](https://howieszn-preview.onrender.com/how-to-play) to see the current rules again.

1. [Draft](../validation/how-to-play/draft.png) shows your team count, draft format, total picks and first pick. Pick #3 means the third pick overall, labeled 1.03 in the draft room.
2. [Lineups](../validation/how-to-play/lineup.png) shows starters and initial bench spots. Only starters score. Check for byes and eliminated NFL teams each round.
3. [Advancement](../validation/how-to-play/inherit.png) shows what you gain after a win. A shared manager bench stays with the losing manager. The winner takes the starters. With a separate bench per team, the winner takes the entire roster.

**League home** closes the guide and takes you to Home. Joining saves your spot. Checking in for the draft is a separate action. The automatic guide closes when the commissioner starts the draft. A new manager joining by private invitation during a draft can finish with **Draft room**. If they are already on the clock, the guide waits for another manager’s turn. It closes if their turn comes up while reading. Signing in again or recovering a spot takes you straight back to the league.

## Manager accounts

1. Open the league invitation and join with your display name. Your spot is yours as soon as you join. A friend can still play without setting up a passkey.
2. Tap [Set up sign-in](../validation/manager-accounts/welcome.png) on Home or open **Manager account** under your initial. Select **Create passkey**. Use your device’s normal verification to save it. Your device handles the PIN, fingerprint or face scan.
3. Select **Get backup code**. Save it somewhere private, such as your password manager. Anyone with the code can take over your spot. The code appears only when created. Replacing it retires the old one.
4. On a new device, open [Sign in](https://howieszn-preview.onrender.com/sign-in) and choose **Sign in with a passkey**. Choose the name and league you saved. A device with access to the same passkey can return directly to your league. An invitation for a full league also offers **Manager sign-in**.
5. Without that passkey, choose **Use a backup code → Recover my teams**. This consumes the code and removes the old passkey from the account. Create a new passkey and backup code. If you lose both, the commissioner can still issue a private link for your existing spot.

Each football sign-in covers one manager in one NFL league or multiplayer rehearsal. One browser session lasts up to 90 days. Switching browsers closes the previous session, including open draft connections. Your seats, private queue, teams, picks and lineups follow you. Check in again if the draft is still in the lobby. The clock continues during a live draft. My ranks, private practice and test progress are local to each browser.

Revoking access or redeeming a new private link clears saved sign-in methods. Neither releases a claimed spot. Signing out normally keeps your passkey and backup code. The commissioner continues to use the private preview credentials.

**In review** · On the [My leagues branch](18-league-membership.md), sign in with your passkey or football backup code before accepting a new season invitation. Revocation or redemption of a replacement private football link detaches the other seasons from that seat. Use the existing sign-in methods when returning as the same player.

## Following a season

- During the draft, [the latest pick](../validation/manager-accounts/latest.png) identifies the manager, player and pick number. Check your next turn and back-to-back picks. In **Queue**, add available players from My ranks or move a player straight to the top. Check the highlighted [autopick choice](../validation/manager-accounts/queue.png). The first eligible player can change as picks come in.
- After drafting, open [Your draft recap](../validation/manager-accounts/recap.png) on Home or Teams. Expand a team to review its picks. In Draft pool, use **Arrange teams** on Teams to edit and save your suggested split.
- In **Matchups → Scores**, expand [While watching](../validation/manager-accounts/changes.png) after a score update. Tap an update to inspect the matchup. It shows up to 32 changes observed during this visit, including lead changes and the biggest starter movement when both stat lines are available. A change can include multiple plays or corrections.
- After results are published, use the [round recap](../validation/manager-accounts/inherit.png) to see who advanced and which inherited players can still play. On Teams, review suggested swaps and save your lineup. Earlier round summaries remain available from the recap selector.
- On Home or Scores, open [League activity](../validation/manager-accounts/activity.png) to filter public picks, lineup changes, results and league decisions. Open a result to inspect the matchup. Private queues stay private. Resetting a draft starts a fresh timeline.

## Commissioner tools

Choose a league on [Home](https://howieszn-preview.onrender.com/). Open **Commissioner tools** on the league page or under your profile picture. Only the commissioner can make these changes. All managers see the saved updates.

### Refresh playoff teams

Before the draft, select **Refresh playoff teams → Refresh teams**. The draft lobby has the same shortcut. Review the AFC and NFC seeds, byes, source, date and pool size. The [updated field](../validation/commissioner-tools/fresh.png) highlights seed changes. The top seed in each conference sits out Wild Card weekend.

A refresh requests current standings, rosters and statistics for this season. It preserves the order of players still eligible in each queue, removes players who have left the field and leaves the fantasy bracket alone. An older or unavailable feed cannot replace the league's saved field. If the new pool cannot fill the bench, reduce the number of bench spots in Set Up before refreshing again. The demo uses sample data.

Live NFL leagues also update in the background. Rehearsals keep the field saved at creation or last refreshed by the commissioner. A new pull requires an open lobby. The player pool locks when the draft starts.

### Edit matchups

Open **Edit matchups** here or at the bottom of the [bracket](https://howieszn-preview.onrender.com/matchups) before the draft. Select a team, then select another team to swap them. [Dimmed choices](../validation/commissioner-tools/selected.png) would match a manager against themselves. Each of the 16 teams has exactly one spot. You can swap between sections, choose **Undo**, or **Reset to balanced**. Tap **Save matchups** to publish the new draw.

The eight Wild Card winners advance along the bracket. Winners in the same section meet in the Divisional round. The draft order is independent. A custom draw can repeat opponents more often or bring two of your own teams together sooner in later rounds.

### Reset draft

Use **Reset draft** after a draft starts, even after the final pick. A live league locks at the first NFL playoff kickoff. The demo and multiplayer rehearsals can restart at any point, including after the championship. Use **Pause draft → Undo last pick** if you only need to correct one selection.

1. Review the league name and pick count. Download the current picks as a CSV if you want a record.
2. A reset permanently clears picks, queues, check-ins, rosters and lineups. It also clears simulated games, results and the champion. It keeps the league, managers and their access, rules, draft order, scheduled meeting and opening matchups. League activity records the reset.
3. Check the acknowledgment and choose **Reset draft**. If another pick or change arrived, review the latest draft and confirm again. The clock keeps running unless you pause it.
4. Everyone returns to the lobby. Change the field, bracket, clock or setup as needed, then check in again. Review the time if the old meeting has passed. A completed draft from an earlier release without a saved clock reopens at the NFL default of 90 seconds. The demo defaults to no clock.

## Multiplayer rehearsal

1. On [Home](https://howieszn-preview.onrender.com/), choose **Create league → Multiplayer rehearsal**. Name your league and choose the number of managers including you. Each rehearsal saves the NFL field available at creation. It has its own draft, scores and champion. Live NFL results cannot change it.
2. Try **four managers**. In **Set Up → Rosters & Draft**, choose **Draft pool** and keep two bench spots. Save your setup. Each manager drafts once per round for 32 rounds and manages four teams. The league has 128 picks and 16 teams.
3. Open **Invite managers → Create group link**. Send that link to the group once. Friends choose a name and join in their own browser without the commissioner password. With four managers, the link accepts three friends. Use the same browser to return. To recover a seat on another device, ask the commissioner for a private link.
4. Have everyone open **Draft**, check in and queue players. Once everyone including you has checked in, choose **Start draft now**. Play every pick on the clock or try a few rounds and choose **Fast forward → Entire draft → Finish draft**. You can also finish just the current round. Automatic picks use the manager’s queue, then the draft rankings, subject to roster eligibility.
5. In [Teams](https://howieszn-preview.onrender.com/teams), use **Arrange teams** to preview swaps. Save the split and check each team’s starters. A bye means zero points. Bench players only score once you start them. Tap **I’m ready** when all your teams are set. Select **Not ready** to withdraw. Saving a lineup or a new split also clears your check-in.
6. The commissioner opens **Rehearsal** to watch check-ins. **Play to halftime** locks all saved lineups together, including those of absent managers, and closes Wild Card team swaps. In **Matchups**, open **Scores** for head-to-head totals or **NFL** for simulated games and player stats. Only the commissioner can move play forward. Halftime lasts as long as you need.
7. Choose **Finish games → Review results** and confirm the winners. For a tie, use **Review tie** and record a winner and reason. Each winning team inherits its opponent’s roster, bench included. Open the next round and let the remaining managers choose starters and check in again.
8. Repeat through Divisional, Conference and the Super Bowl. Select **Crown champion** after confirming the last result. Everyone can return to the bracket and scores. Reset to play again with this group, or create another rehearsal to preserve the finished season.

The NFL simulation uses 14 clubs, first-round byes and conference reseeding. Its 13 games generate two sets of stats per game, at halftime and final. League rules convert those stats to fantasy points across 15 bracket matchups. These scores are simulated and have no predictive value. See the [illustrated test checklist](https://howieszn-preview.onrender.com/updates).

## First game with friends

1. Name the league, choose 2, 4, 8 or 16 managers including yourself and enter your name. You are the commissioner. The manager count is fixed at creation. Each manager gets the same number of teams and picks. You can leave your friends’ names blank.
2. Use **Set Up** to change the default 90-second clock, custom order, scoring or way to play. For a slow draft, choose **Timing → Pick clock → 1 hour**. Under **Rosters & Draft**, set your [bench spots](#bench-spots) and choose Team bench (default), Shared manager bench or [Draft pool](#draft-pool). In [Draft order](#draft-order), choose Snake or Linear and set the seats. Settings save separately from invitations.
3. In **Invite managers**, choose **Create group link**. Copy it or use the share sheet to send the same link to your group chat. Friends enter a display name and tap **Join [league name]** in the browser they plan to draft in. They need no commissioner password. Watch the remaining spots and draft seats update as friends join.
4. Open **Draft → View players & queue**. Draft pool gives you one private queue for all your seats. The other formats give you one queue per team. **Practice draft** lets a manager try the current pool and their own seats against simulated opponents without making league picks. A private practice draft keeps the original player snapshot until a new practice starts.
5. Check who has joined and who is [ready to draft](#draft-night), then start the draft. Pick six starters per team, then draft reserves. With two bench spots that takes 128 turns across the league. A timeout takes the first legal player in the active queue and falls back to the remaining eligible player with the highest draft rank. The clock continues when browsers close. A paused draft can change the timer. With the clock off the commissioner can confirm one automatic pick for an absent manager.
6. Visit **Matchups** to [preview your bracket](#playoff-bracket) before the draft. Switch to **NFL scores** to follow current NFL games. Tap a game or choose **Player stats**. Search the draft pool, filter to starters and expand a player to check raw statistics and points under the league’s own rules. Regular-season scores never settle playoff matchups.
7. On [game day](#game-day), use **Teams** to set starters before kickoff. Tap a matchup to inspect its score. Once every game in a round has a complete final box score, the commissioner confirms each result and opens the next round. If points tie, more surviving NFL starters wins. A remaining tie needs a commissioner decision and recorded reason.
8. After a win, check inherited players. **Review swaps** suggests reserves for empty slots, eliminated players and byes. It preserves players still in play and can move flex starters to free a slot. **Use swaps** previews the changes in the editor. **Save lineup** publishes them. Review current injury news independently.
9. After the last result, choose **Crown champion**. The season remains available for review. Start a separate league without clearing the old draft, scores or history.

## Draft order

Open **Set Up → [Draft order](https://howieszn-preview.onrender.com/setup/order)**. The commissioner can choose either format for any roster mode. [Snake](../validation/manager-rounds/shared-order.png) reverses the order each round and is the default. [Linear](../validation/manager-rounds/pool-order.png) repeats it. Here’s how four manager seats work.

| Format | Round 1 | Round 2 | Round 3 |
| --- | --- | --- | --- |
| [Snake](../validation/manager-rounds/shared-board.png) | 1 → 2 → 3 → 4 | 4 → 3 → 2 → 1 | 1 → 2 → 3 → 4 |
| [Linear](../validation/manager-rounds/pool-board.png) | 1 → 2 → 3 → 4 | 1 → 2 → 3 → 4 | 1 → 2 → 3 → 4 |

- **Shared manager bench** gives each manager one pick per round. Starter picks rotate through your teams in their saved order. With four teams, your first four picks go to your first, second, third and fourth teams. Pick five goes back to your first team. Each team keeps its queue. Reserve picks go to your shared bench.
- **Draft pool** gives each manager one pick per round and a single queue. You can arrange the players into teams after the draft.
- **Team bench** keeps 16 seats per round. Swap two seats to adjust individual teams, or move a manager’s seats together.

Use the [rank selector or arrows](../validation/manager-rounds/pool-seats.png) to move a manager. Everyone else shifts to keep every seat filled exactly once. Switching from individual team seats uses each manager’s first appearance for their rank and preserves their teams’ relative order. Your playoff bracket stays the same.

Preview the first two rounds and expand the personal pick schedule. **Practice as** rehearses the order privately. Return to setup before reloading to keep unsaved changes. **Review → Save setup** publishes it. The format locks when the draft starts. Running, paused and completed drafts and previously saved practice runs retain their original sequence.

## Draft night

In your NFL league, open **Set Up → [Timing](https://howieszn-preview.onrender.com/setup/timing)**. Choose a future local time before the first known playoff kickoff. Review and save. Clear the fields to remove the meeting. A time is optional. The meeting time is a reminder. The commissioner starts the draft.

- A friend opening the [group invitation](../validation/game-day/invite.png) sees the meeting in their own time zone before taking a spot. Already joined managers can use **Copy details** from Home or Draft. The room link requires a signed-in browser and grants no access on its own.
- **Add to calendar** reserves an hour with a 15-minute reminder. If plans change, update the calendar entry. The downloaded file is a snapshot.
- Tap **I’m ready** in [Draft](https://howieszn-preview.onrender.com/draft). Expand the [count](../validation/game-day/checkin.png) for names. This is an explicit check-in. Reloading or disconnecting clears that tab’s check-in. Tapping Ready again clears it across your devices.
- When [everyone is ready](../validation/draft-ready/ready.png), including the commissioner, the commissioner can tap **Start draft now** in Draft, in the [player queue](../validation/draft-ready/queue.png) or on [Home](../validation/draft-ready/home.png). This opens [pick 1.01](../validation/draft-ready/first.png) immediately, even before the scheduled time. Choose **Review draft** to see the rules first.
- The server checks the room again when the commissioner taps. If someone withdraws or loses their only checked-in connection, the shortcut disappears. To proceed with absences, choose **Start draft**, review who’s missing and confirm. Live NFL drafts still close at the first playoff kickoff.
- Tap the bell for an optional [chime or browser notification](../validation/game-day/alerts.png). The tab title shows your turn. Notifications are for background tabs where supported. Browser and phone settings can suppress alerts. Keep your tab open and connected. Reloading resets alerts. The server clock always takes precedence.
- To fix a mistaken selection, the commissioner chooses **Pause draft → [Undo last pick](../validation/game-day/undo.png)** and gives the league a reason. The player returns to the pool and unchanged queues that included them. Queue edits take precedence. Picks made before queue recovery shipped lack saved queue positions. The room stays paused until the commissioner resumes. The restored turn gets a full clock. To go back several turns, repeat from the latest pick. The final pick and first playoff kickoff both close recovery.
- **[History](../validation/game-day/history.png)** lists accepted picks newest first. Search for a player, team or pick number, filter by manager or expand corrections. **All picks CSV** includes every current pick in draft order and its original destination. Private queues and commissioner notes stay out of the file.

## Sorting draft players

Open **Draft → View players & queue** before the draft, or **Players** during the draft. Tap [a column heading](../validation/draft-sorting/sorted.png) to sort and tap again to reverse. **Rank** restores the default order. **Player** uses the displayed name. **Pos** and **NFL** use the position and team abbreviations. **Queue** brings your [numbered priorities](../validation/draft-sorting/queue.png) to the top. In a completed Draft pool, [Pick](../validation/draft-sorting/picks.png) sorts by draft order. Sorting changes only your view. Autopick still checks your queue and then rank.

**FPPG** is regular-season fantasy points divided by games played. The first tap shows the highest averages. Tap [League FPPG](../validation/league-fppg/saved-rules.png) to check the saved scoring rules. Open [player details](../validation/league-fppg/wr-math.png) to see points and games. Live drafts, practice and reserve recommendations use the same league averages.

- Each game uses your saved scoring rules and the player’s position. For example, a receiver with 800 yards, 60 catches and four touchdowns over ten games earns (80 + 30 + 24) ÷ 10 = **13.4 FPPG** under the defaults. Set WR receptions to 1.5 points and save. That player’s average becomes (80 + 90 + 24) ÷ 10 = **19.4 FPPG**. The change leaves tight ends alone.
- Whole yardage scoring drops partial increments in each game. A team-win bonus counts when the player qualified and their club won that game. A recorded game with zero points still counts.
- A dash means the player lacks enough data for your rules. These rows sort last in either direction. Older drafts can recover game details that match their frozen totals. The demo uses fictional players without regular-season stats.
- **Rank** still uses [reference season totals](../../apps/server/src/nfl-data/README.md) and places inactive players after active players. A high average over a few games can come with a low rank.

## Draft research

Open **Draft → View players & queue** in an NFL league. The same tools work in practice.

- **Wild Card** shows the opponent under each [player’s name](../validation/draft-intel/sorted.png). Each conference’s first seed has a bye. Seeds 2, 3 and 4 host 7, 6 and 5 respectively. Projections use the current field. A scheduled game takes precedence and supplies the kickoff time. An unknown opponent stays pending. **Hide byes** filters the list. You can still draft a player with a bye after reviewing the [zero-point warning](../validation/draft-intel/confirm-bye.png).
- Tap a player for [recent scores](../validation/draft-intel/research.png). These use the same league scoring as FPPG for up to three recorded regular-season appearances. The NFL weeks identify gaps. A zero counts and a week without a recorded appearance doesn’t. When dates or required stats are missing, recent scores stay unavailable.
- **[Compare](../validation/draft-intel/comparison.png)** starts with available players at the same position, highest league FPPG first. Search for a name, position or NFL team to include other positions and drafted players. Both columns stay in place when [another manager picks](../validation/draft-intel/live-compare.png). Tap View under either player to return to their details.
- **Star** saves a player to **[My ranks](../validation/draft-intel/live-ranks.png)**. Use the arrows to reorder favorites. Your list belongs to your manager in this league and browser. Practice uses the same order with its own pick history. Clearing browser storage clears the list. Only the queue sets autopick priorities.
- **[Depth](../validation/draft-intel/after-pick.png)** counts open starters and reserves for your team or draft pool. Choose another team to review its needs. Several positions can fill the same FLEX slot. The Wild Card column counts remaining players with a first-round game, including projected games while seeding is unsettled. Select a position to show every available player there and clear other filters.

## Game day

After the draft, [Home](../validation/game-day/home.png) highlights an unfinished pool split, a lineup with cover on the bench, an approaching lock or results awaiting a decision. Tap a matchup for the scoring breakdown or its lineup link to edit the relevant team. Two of your teams facing each other share one matchup card with two roster links.

In **[Teams](https://howieszn-preview.onrender.com/teams)** tap **Start** beside a reserve. [Choose who sits](../validation/game-day/choose.png) and check any required FLEX moves. Review the staged changes and **Save lineup** to publish. A reserve already used in an unsaved lineup is held for that edit. Save or discard it before starting the player elsewhere. Kickoff locks apply at save time. Only starters score.

Use **Matchups → [Scores](https://howieszn-preview.onrender.com/matchups/scores)** for every fantasy game. **My games** filters to your matchups. Review previous rounds after advancement. When games are in progress, look for starters playing now and those yet to play. Tap a row to open its matchup and return to your filters. The **NFL** tab shows the underlying football games.

[Manager standings](../validation/game-day/standings.png) rank by deepest round reached, then teams still alive, published wins and total fantasy points across all teams and rounds. Equal records under these criteria share a rank. Provisional points can move the table. A same-manager matchup gives that manager one win and one loss. Bracket results determine the champion. An outcome under review retains its published score and winner until resolved.

## Sharing matchups

In **Scores**, choose any round, even before the draft. [Future games](../validation/share-scores/paths.png) show which winners will meet. Open a matchup to [compare starters](../validation/share-scores/head-to-head.png) by slot. Tap the row for both players’ [scoring details](../validation/share-scores/breakdown.png), including byes. Published results preserve the lineups from that round.

Use **Share** inside one matchup or on the [round scoreboard](../validation/share-scores/round-scores.png). Review the message before sending. The [full round](../validation/share-scores/round-message.png) includes everyone even if **My games** is selected. The [championship message](../validation/share-scores/champion-phone.png) names the champion once the result is settled. The example screenshots show a local test address. Your links use the league site.

Anyone who receives the text can see the names and scores it contains. The link opens the game or round with current scores in the browser where you joined. It cannot admit a new member. Use a group invitation for friends who still need to join. If the score changes after you copy, copy again to send a fresh snapshot.

## Playoff bracket

[Matchups](https://howieszn-preview.onrender.com/matchups) opens on the full 16-team draw. Choose your league on Home first if you have more than one. Find your teams in dark green on the [phone overview](../validation/bracket-zoom/preview.png). On [desktop](../validation/bracket-zoom/desktop.png), names appear beside the codes.

N1 means Neil’s Team 1. The number stays with the team regardless of draft seat. Managers with [shared initials](../validation/bracket-zoom/names-zoom.png) get extra letters from their names when possible. If those still match, each gets a distinct letter. The same codes follow teams through every round.

1. Tap anywhere in [a section](../validation/bracket-zoom/zoom.png) to see names and scores for two Wild Card games and their Divisional matchup. The arrows move between sections. Tap [Final four](../validation/bracket-zoom/champion-final-four.png) in the center of the full draw to see both Conference games and the Super Bowl.
2. Choose a [matchup](../validation/bracket-zoom/matchup.png) to see draft seats, picks or pool progress. After drafting, check starting lineups and open a starter for their scoring breakdown. Future matchups show the games that decide who advances.
3. Use the section name to return to those three games, then **Full bracket** to zoom out. Browser Back also returns one level at a time.

The balanced draw is the default. [Custom matchups](#edit-matchups) can change the opponent mix.

| Managers | Teams each | Wild Card opponents per manager | Earliest two of your teams could meet |
| --- | --- | --- | --- |
| 2 | 8 | 1 opponent in all 8 games | Divisional |
| 4 | 4 | All 3 opponents, one of them twice | Conference |
| 8 | 2 | 2 different opponents | Super Bowl |
| 16 | 1 | 1 opponent | Never |

For example, Taylor’s first four teams face Maya, Jordan, Chris and Maya. The repeat is on the opposite side of the draw. Each quarter has one team per manager. The same draw applies across all roster formats and survives changes to the draft order. Existing leagues that started drafting keep their original matchups.

A published winner appears in the next round immediately. The commissioner still needs to confirm every result to open that round. An outcome under review keeps its published score and winner until an authorized correction changes it. The champion appears under the trophy.

## Bench spots

Before drafting, open your league and choose **Set Up → [Rosters & Draft](https://howieszn-preview.onrender.com/setup/rosters)**. Use the [minus and plus controls](../validation/bench/spots.png) to change **Bench spots per team**. Check the new totals, then choose **Review → Save setup**. Only the commissioner can save changes. Drafting locks this setting, including during a pause.

| Spots per team | Team bench rounds | Shared or pool rounds with four managers | League picks | Picks per manager with four teams |
| --- | --- | --- | --- | --- |
| 0 | 6 | 24 | 96 | 24 |
| 1 | 7 | 28 | 112 | 28 |
| 2 (default) | 8 | 32 | 128 | 32 |
| 3 | 9 | 36 | 144 | 36 |

The first 96 picks fill starting slots. With reserves, the bench starts at pick 7.01 in Team bench or 25.01 in a four-manager Shared manager bench or Draft pool league. From then on, [any remaining player or defense](../validation/bench/confirm.png) can go on the bench, even if that position is already filled. Custom seat order, queues, timers and automatic picks continue through the extra rounds. [Practice](../validation/bench/practice.png) uses the selected bench size.

- **Team bench** keeps each reserve with the team that drafted them.
- **Shared manager bench** combines each manager’s reserves. With four teams and two spots each, you have [eight shared reserves](../validation/bench/shared.png).
- **Draft pool** gives every team the configured number of reserves at the [initial split](../validation/bench/pool.png). You can swap players across teams until the first playoff kickoff.

Only starters contribute points or count toward the surviving-starters tiebreaker. To start a reserve, open **Teams**, choose the starter to replace, select an eligible reserve and save the lineup before the applicable lock. Winning a matchup can grow your bench beyond its starting size.

The maximum leaves enough players for all 16 teams to complete every round. If a field update makes the saved setting too large, reduce it before starting. A new league with fewer than 128 available players starts with as many complete bench rounds as it can support, up to two. Leagues and practice drafts created before this setting keep six picks per team until the commissioner changes an undrafted league or you start a new practice with different settings.

## Draft pool

Pick for all your teams first. Decide who plays together when you know everyone you drafted.

1. Before the draft, the commissioner selects **Set Up → Rosters & Draft → Draft pool → Review → Save setup**. Choose Snake or Linear in **Draft order**. With four managers and two bench spots per team, you have one seat and 32 picks across 32 rounds. You can take two quarterbacks in a row if both fit across your teams.
2. Use **Teams** to see your picks and remaining slots. Each manager has one private queue. The draft checks that everyone can still fill their starting positions.
3. After the last pick, every team gets six eligible starters and the selected number of reserves. The suggested NFL split considers Wild Card availability and league FPPG. It uses eligible backups to cover byes where possible and spreads the risk across teams. Preview each swap’s effect on the starting lineups before saving. A player on a bye still earns zero that round. You can keep the suggestion without opening the app.
4. In **Teams → Arrange teams**, tap a player and choose a swap. Only swaps that keep both teams legal appear. Flex slots can adjust automatically. Use **Undo** or **Save teams**. Each player belongs to exactly one team. Changes refill the starters on the teams you change and preserve the others.
5. You can revise the split until the first Wild Card kickoff. After that, set each team's lineup separately each round. Players you sit stay on that team's bench, and a winning team takes its opponent's entire roster, including reserves. Those players stay with the winner.

[Practice privately](https://howieszn-preview.onrender.com/practice) with **Four teams → Draft pool** to try the entire flow. The [phone and desktop walkthrough](CHANGELOG.md) includes screenshots.

## Inviting friends

- **Group signup** lasts seven days or until the draft starts. Opening the link shows the league name and available spots. Only tapping **Join [league name]** claims one. In a four-manager league you have room for three friends. If several people submit for the last spot, only the first accepted signup succeeds.
- **Show group link** lets you copy the same invitation later. Anyone with the link can claim an open spot, including someone it was forwarded to. **Replace group link** invalidates the previous link. **Close group link** stops new signups. Neither affects managers who already joined.
- **Draft seats** stay attached to each manager spot. A friend whose display name matches an open spot gets that spot. Otherwise they take the next open spot in the original manager list and replace its placeholder name. You can adjust the draft order in **Set Up** until the draft starts.
- **Private links** reserve specific spots. To guarantee a friend’s seats, make their private link before sending the group link. A name alone cannot hold a spot. A private link works once for 24 hours. Revoking an unused reservation or letting it expire makes the spot available again.
- **Returning managers** keep their spots even after signing out, expiry or access revocation. Use a [passkey or backup code](#manager-accounts) to switch devices. A replacement private link is the fallback. Redeeming it replaces the previous session and deletes any saved sign-in methods. One browser session per manager lasts up to 90 days. Co-managers are unavailable.

## Competition decisions

- The projected field answers who would qualify if the season ended now. It follows the AFC and NFC playoff seeds, including division leaders and tiebreakers. The two No. 1 seeds have a Wild Card bye. The draft pool follows field and roster changes until draft start. A pre-draft queue drops players who leave the pool.
- Drafting early carries risk. The draft pool freezes when the commissioner starts the draft. If the official field changes, players on teams that missed the playoffs earn zero. A newly qualifying team does not replace anyone already picked. Managers who want a confirmed pool should wait for the final standings.
- At the first recorded playoff kickoff, the server closes unfinished drafts using queues and rank, including paused or untimed drafts. A stored deadline survives a restart. A late live or final game also triggers closure. A missing upstream schedule can delay detection.
- Ranking uses regular-season production and moves players inactive in their last game behind active players. [Draft averages](#sorting-draft-players) show the scoring system in use. [Roster sources and ranking details](../../apps/server/src/nfl-data/README.md) explain the calculation.
- Team benches transfer the defeated roster. Shared benches transfer defeated starters and leave other reserves with their manager. Suggestions respect the shared assignment deadline and individual kickoff locks. The commissioner can set the automatic correction window from 24 to 48 hours. It closes at the next round’s kickoff if that comes first. Later changes that affect published results go to review.
- NFL team-win points are optional. Individual players qualify through a passing, receiving, rushing, kicking, fumble or return entry in the game summary. A defense qualifies as a unit. This is a box-score participation rule. A player who only blocks may have no entry. Team defense touchdowns use the provider’s recorded total.

## Data and operating limits

The protected web service reads [ESPN standings](https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=2026), [nflverse](https://github.com/nflverse/nflverse-data/releases), the [NFL scoreboard](https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard) and [game summaries](https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401772988). Live games normally poll every 30 seconds. The server sends playoff score changes over WebSockets. The regular-season view checks independently every 30 seconds while visible. Provider, network and browser delays can add time.

On startup a dated Week 14 field is available before the first successful refresh. Only announced playoff pairings with valid kickoff times appear as games. When a box score is unavailable, previously recorded playoff player facts stay saved and incomplete matchups remain provisional. Final scores can change with later box-score revisions. No external credentials or paid data plan were added. Public endpoints can change without notice. A commercial launch still needs a rights and service-level review.

This release supports a private commissioner and invited friends on mobile and desktop web. People with the commissioner password control every league on the installation. Friends see only their invitation’s league. League-specific passkeys and backup codes support self-service recovery. A new private invitation remains available through the commissioner. The native client still targets development. No login emails, public signup or paid scoring guarantee are included.

## Web design verification on December 16, 2026

- The [web design system](17-web-design-system.md) and [seven screenshots](CHANGELOG.md) cover the commissioner and friend experience from invitation to game day. The local Chromium review covered widths from 320 to 1920 pixels.
- A fresh four-manager league on isolated PostgreSQL over HTTPS and WSS completed group signup, replacement and closure, a race for the last spot, the first two picks and turn handoff. Screenshots, release checks and dialog focus worked after navigating on both mobile and desktop.
- Recorded playoff stats on local SQLite covered score expansion, saving a lineup change, settling a matchup, roster transfer and lineup locks. The rehearsal used historical games. A physical device check and scoring during an actual 2026 postseason game remain open.
- All 209 automated checks passed with PostgreSQL 18 and zero skips. Workspace typechecking, the production web build and the existing native export passed.

## Verification on December 15, 2026

- TypeScript, production web build and 207 automated checks passed with disposable PostgreSQL 18. No tests skipped. The preceding 200-check release also passed native export. Group invitations change only server and web behavior.
- A [four-manager rehearsal](../validation/group-invites/host.png) on HTTPS and WSS verified copying the same link after reload, replacing and closing it, duplicate names, signup in mobile and desktop Chromium, live counts, a [full league](../validation/group-invites/full.png) and the first two picks. The manager who missed the last spot already had the form open. Automated tests cover all four league sizes, private reservations, schema upgrades and two PostgreSQL connections competing for the final spot.
- With separate Chromium profiles on local HTTPS and WSS, a commissioner created a four-manager league. An invited manager joined, queued players and picked from a second browser. A queue edit during the commissioner’s pick confirmation preserved the intended pick. Both saw pause and reconnect. The regular-season view used captured ESPN Week 14 data. No points entered the bracket.
- An isolated rehearsal used the 2025 NFL field and all 13 postseason games played in January and February 2026. Each supported manager count completed 96 unique picks and reached a champion. In a two-browser PostgreSQL run both saw the same 65.80 to 61.20 Wild Card result, followed by 15 settled matchups and an archived champion. A separate run stopped after Wild Card to verify inherited player suggestions, discard, save, reload and the other browser’s roster.
- The [deployment record](../deployment/hosted-preview.md) covers public health checks. No picks, test invitations or scored rehearsals were entered into the hosted league. The current NFL playoffs have yet to start.
