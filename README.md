# Howieszn

Commissioner-first fantasy football, with React web and Expo/React Native clients sharing a TypeScript rules engine. The private web release supports 2, 4, 8 or 16 managers, a real NFL playoff pool, live drafting, scoring, stat tracking and postseason roster transfers. Local development uses SQLite. The protected hosted preview uses PostgreSQL.

[Create a league from Home](https://howieszn-preview.onrender.com/) · [Play with friends](docs/product/16-nfl-leagues.md) · [What’s new](https://howieszn-preview.onrender.com/updates) · [Release log in this repository](docs/product/CHANGELOG.md)

**In review** · [My leagues](docs/product/18-league-membership.md) lets a football manager and a guest join the same private season, [rehearse a draft](docs/product/19-season-draft.md) and [play through sample matchups](docs/product/20-season-results.md). Choose a year in each league or compare [rivalries and titles across optional friend groups](docs/product/21-friend-groups.md). Explore [the tournament bracket and private league archives](docs/product/22-game-handoffs.md). Run `npm run preview:draft` for a [standalone rehearsal of all three games](docs/product/23-three-games.md). Use a separate test database for the server. Startup upgrades the schema to v11.

Open **Home → [Commissioner tools](docs/product/16-nfl-leagues.md#commissioner-tools)** to refresh the NFL field, customize first-round fantasy matchups or reset a draft. A reset preserves league membership, settings, draft order and bracket pairings.

To [rehearse the playoffs with friends](docs/product/16-nfl-leagues.md#multiplayer-rehearsal), open **Home → Create league → Multiplayer rehearsal**. Share one group link. Have everyone, including the commissioner, tap **I’m ready** in Draft. The commissioner can then [start immediately](docs/product/16-nfl-leagues.md#draft-night). After drafting, open **Rehearsal** to play through the Super Bowl with simulated scores.

In an NFL league, open **Draft → View players & queue** to [sort players by fantasy points per game](docs/product/16-nfl-leagues.md#sorting-draft-players) with your scoring rules. Tap a player to [compare recent scores and Wild Card opponents](docs/product/16-nfl-leagues.md#draft-research). Star favorites in **My ranks** and open **Depth** for remaining starters and bench spots. Tap **League FPPG** for the saved scoring rules.

## Run locally

Use Node **24.22.1** (`.nvmrc`) and npm.

```sh
npm ci
npm run dev
```

The web client listens on loopback port **5173**; the HTTP/WebSocket API listens on loopback port **4000**. The web development server proxies API requests and subscriptions. Stop both with Ctrl+C. `PORT` changes the API port; `HOWIESZN_API_TARGET` can override the web proxy target.

SQLite state, command receipts, and public activity persist in `.local/howieszn.sqlite`. Restarting retains the draft and results. To explore a fresh fixture without replacing existing work, stop the server and run with a different database path:

```sh
HOWIESZN_DB_PATH=/tmp/howieszn-another-preview.sqlite npm run dev
```

The API supports separate leagues and a demo. Without a manager cookie the development server grants commissioner access. Keep it on loopback. Use the protected hosted preview to test on a phone.

The [web design system](docs/product/17-web-design-system.md) includes a [local component gallery](http://127.0.0.1:5173/design-system). Run `npm run dev:web` to use it without a league or database.

## Native app

```sh
npm run dev:native
```

Expo starts Metro for the React Native app. The app's **Server** control changes its development API address; `apps/native/.env.example` documents the public endpoint variable. A physical phone needs an address that reaches the API machine, rather than the phone's own loopback address. `HOST` controls the API bind address when a reachable development interface is needed. Native clients use the same SQLite commands and WebSocket snapshots as web.

The native launcher stores Expo's local settings under `.local/expo-settings` without changing `HOME`. Local exports need no Expo account. iOS/Android bundles have been exported; physical-device and simulator interaction testing remains pending. These exports are JavaScript bundles, not signed installable/store releases.

## Protected hosted preview

[Sign in to Howieszn](https://howieszn-preview.onrender.com/sign-in) as the preview commissioner. The username defaults to `preview`. Use the existing password from **Render → howieszn-preview → Environment → PREVIEW_PASSWORD**. Keep that password private. Commissioner sessions last seven days and survive preview deployments. Use **Sign out** at the bottom of the page to end access on that browser.

The [hosted preview guide](docs/deployment/hosted-preview.md) describes a Render Node application with managed PostgreSQL and a generated preview password. [render.yaml](render.yaml) is the deployment recipe. `npm run preview` serves the built website, API, and WebSockets together and requires `DATABASE_URL` plus its password/origin settings before startup. The host supplies the database connection privately; it never belongs in the client bundle. Creating these files does not deploy or create billable resources.

## Play the 2026 NFL postseason

Open Home and choose **Create league**. Pick a manager count that includes you. Enter your name, review the draft seats, then choose **Invite managers → Create group link**. Friends can join from one group chat message. The original demo is still available under **My leagues**. Open [Matchups](https://howieszn-preview.onrender.com/matchups) in your league to see the full draw before drafting. Tap a section to zoom in, then choose a matchup to see both teams or trace their path through the playoffs. Switch to **NFL scores** for current games and player stats. Only playoff games count in the bracket. Read the [play guide](docs/product/16-nfl-leagues.md) for deadlines, scoring decisions, verification and limits.

[Plan draft night](docs/product/16-nfl-leagues.md#draft-night) in **Set Up → Timing**. Invite friends with the group link, check in from Draft and turn on alerts with the bell. Pause to correct a pick. After drafting, [follow your teams](docs/product/16-nfl-leagues.md#game-day) on Home. Use **Teams → Start** for bench swaps and **Matchups → Scores** for all games and manager standings.

## Set up the league on web

Choose **Set Up** inside the selected league to adjust its name, bench, order, timing and scoring. In [Rosters & Draft](https://howieszn-preview.onrender.com/setup/rosters), set the number of [bench spots per team](docs/product/16-nfl-leagues.md#bench-spots). New leagues default to two. Each team gets six starters before the reserve picks begin. Every position is eligible for the bench and only starters score. **See a round** uses sample players and your proposed scoring to show a playoff result. **Review** lets you edit each group. **Save setup** applies changes together. You can leave the screen and return in the same open app. Reloading before saving can lose edits.

Choose the manager count and names at creation. The demo can resize until invitations, manager sessions or saved queues lock its seats. Once drafting starts, use **Try setup privately** to explore another configuration. Managers can always read the saved rules.

Open **Set Up → [Draft order](https://howieszn-preview.onrender.com/setup/order)**. Snake reverses each round by default. Linear repeats the first-round order. [Shared manager bench and Draft pool](docs/product/16-nfl-leagues.md#draft-order) have one seat per manager. Set a manager’s rank to move them. Team bench has 16 seats. Tap two to exchange teams or move a manager’s seats together. **Review → Save setup** shares the order with the league before the draft. Players in Draft pool use one private queue per manager. Reordering seats preserves every team’s owner and playoff matchup. Everyone can check their seats in the draft lobby.

In **Scoring & Ties**, a position follows Base again when you edit its rule back to the same setting. Turning off **NFL team wins** for QB clears the badge if Base is off. If Base is on, the badge shows that QB is excluded. Choose **Use base rule** to include QB again.

Open [What’s new](https://howieszn-preview.onrender.com/updates) for a checklist with dated walkthroughs and screenshots. **Mark as tested** stores each check in that browser for the signed-in manager and league. **Download log** includes your progress in the Markdown [release log](docs/product/CHANGELOG.md). Screenshot links in the download require a signed-in preview browser.

## Invite a manager on web

1. On **League home**, expand **Invite managers**. Choose **Create group link**, then **Copy link** or **Share**. Anyone with the link can enter a name and take an open spot. It works for seven days or until draft start. Use **Show group link** to share it again.
2. To hold a particular spot for someone, create a private link for that spot first. Send it only to them. Unused private links expire after 24 hours. The demo supports private links under **Manager access**.
3. To test both roles yourself, open the link in a different browser or private window and tap **Join league**. Managers can inspect rosters, edit their own eligible starters, manage private queues and pick on their turns.
4. Review the joined and reserved counts in **Invite managers**. Replacing or closing the group link leaves existing members in place. One browser session per manager lasts up to 90 days in NFL leagues and seven days in the demo. Joining with a new private link signs the previous browser out and clears its saved sign-in methods.

5. On Home, a friend can choose **Set up sign-in** or **Manager account** from the profile menu. Save a passkey and a private one-time backup code. Use [Sign in](https://howieszn-preview.onrender.com/sign-in) on another device. Signing in moves access to that browser. See [manager accounts](docs/product/16-nfl-leagues.md#manager-accounts) for recovery.

Use mobile web for invitations and accounts. Managers never need the commissioner password. The native app still targets the development API. Follow the [seven-step rehearsal](https://howieszn-preview.onrender.com/updates) through a championship and download your progress.

## Practice a draft on web

[Open practice](https://howieszn-preview.onrender.com/practice) or choose **Practice draft** on **League home**. Commissioners and invited managers can both play. Managers should use the browser where they joined.

1. **My league** uses the saved draft order and format. Expand the round schedule to see your team numbers and picks. For a quick draft, choose **One team**, Snake and seat 16 for back-to-back picks at 1.16 and 2.01. With two bench spots, **Four teams** gives you 32 picks across eight Team bench rounds or 32 Shared manager bench or Draft pool rounds. Try **Draft pool** to queue for all four teams together, then **Finish draft → Finish practice → Arrange teams** to swap and save a private split.
2. Tap a player to review and confirm a pick. Simulated opponents draft between your turns. **Autopick** uses the first eligible player in the active queue, then the best eligible draft rank.
3. Use **Undo pick** to try another strategy or **Finish draft** to see your lineup and the full board. **Draft again** varies the opponents' choices.

To test an unsaved order as commissioner, open [Draft order](https://howieszn-preview.onrender.com/setup/order). Highlight a manager and tap **Practice as** beneath the seat grid. Review the seats, start practice and expand **My picks**. Use **Back to setup** to return to your edits. If you already have a practice draft, starting a different one requires confirmation.

Practice leaves the shared league untouched. To continue, use **Resume practice** in the same tab. Closing the tab or signing out can clear your run. The league's pick clock continues during practice. Use **Return to draft** to get back to a timed draft.

## Rehearse with sample games in the demo

1. In **Set Up**, save the league name, scoring, position overrides, and a 24–48-hour correction window. NFL team-win scoring starts disabled and is available to every natural position.
2. Start the **Draft room**, inspect the sixteen-team board, manage Alex's per-team queues, and confirm a player for the displayed team. For an untimed draft, replay controls can autopick or fill the other teams.
3. In **My teams**, manage SFLEX/WR/RB/TE/DEF-K/FLEX and empty slots. Eligibility, duplicates, ownership, and game locks are checked by the server.
4. Use **Local replay controls** to play the sample round. **Matchups** explains points and pending facts; settling a replay requires a recorded reason.
5. Review the post-win roster receipt. Both lineups lock when their matchup settles. Settle the remaining fixtures and advance to edit the next lineup. **My teams** shows the expanded roster, while **Draft room** keeps the original picks. Historical receipts remain intact after later elimination.

The default splits sixteen teams among four managers. Team bench (default) and Shared manager bench both draft by team. Commissioners can also choose **Set Up → Rosters & Draft → Draft pool → Review → Save setup** before the draft starts. Each manager keeps every seat and drafts into one pool with one private queue. [Arrange teams](docs/product/16-nfl-leagues.md#draft-pool) until the first Wild Card kickoff. Then manage each team and its bench separately.

## Try a timed draft

In **Draft room**, the commissioner can set **Pick clock** to 30, 60, 90 or 120 seconds before starting or while paused. New NFL leagues default to **90 seconds** and demo leagues default to **Off**. To test, queue an eligible player for the team on the clock and let its timer expire. The server picks from the active queue first, then by eligible rank. It keeps drafting even with every browser closed. Pause before leaving if you want to keep the turn open.

Pausing saves the remaining time. Selecting a different limit gives the current turn the full new interval. Turn the clock off while paused and resume to use manual replay controls. Completed drafts stay intact.

## Validation

```sh
npm run typecheck
npm test
npm run build
npm run export:native
```

Run `npm run check:rollout` to rehearse the [football upgrade and rollback](docs/deployment/rollout.md) on fictional data with local PostgreSQL 18 tools.

The automated suite covers domain rules, the web draft order editor, pick schedules, practice, release checklists, transport, both database adapters, HTTP/WebSockets, native countdown and receipt reconstruction, and protected hosted startup. Database integration cases explicitly skip without `TEST_DATABASE_URL`. Set that variable to a disposable PostgreSQL 18 database and run `npm run test:postgres` for the complete suite. This command fails if the variable is missing. Tests create and remove their own isolated schemas. Never point the test suite at a live league database.

Browser scenarios also exercised desktop/mobile layouts, cross-tab updates, stale forms, corrections, lost acknowledgements, and the preview gate over HTTPS/WSS backed by real PostgreSQL. See the [implementation report](docs/product/13-build-status-and-decisions.md) for evidence and limitations.

## Structure and product work

| Path | Responsibility |
| --- | --- |
| `apps/web` | React/Vite commissioner, desktop draft, roster, matchup, and review screens |
| `apps/native` | Expo/React Native daily-use client |
| `apps/server` | Local SQLite and hosted PostgreSQL persistence, validated commands, and WebSocket recovery |
| `packages/domain` | Pure draft, eligibility, scoring, capture, and correction rules |
| `packages/client` | Shared typed transport, revision handling, and uncertain-command recovery |
| `packages/tokens` | Shared visual foundations; components remain platform-specific |
| `docs/product` | Brief, rules, UX walkthroughs, migration coverage, decisions, and build status |
| `docs/prototypes` | Earlier independent HTML design studies, separate from persisted app state |

Start with the [product index](docs/product/README.md), [technical plan](docs/product/11-technical-plan.md), and [current build status](docs/product/13-build-status-and-decisions.md). The larger scoring catalog, imports, social features, engagement currency, power-ups, personal accounts, distributed draft scheduling, production hosting, and live provider integration remain future work.

Provider selection is deliberately open. The [evaluation matrix](docs/product/14-sports-data-evaluation.md) records blocked official-page access and the evidence needed to compare coverage, rights, and pricing.
