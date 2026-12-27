# Product foundation

Start at [My leagues](../validation/primary-home/README.md) for all product tests. The [private NFL pilot](16-nfl-leagues.md) is live on mobile and desktop web. These documents guide implementation and future product decisions. The first tournament is the January 2027 postseason. A broader release is targeted before the 2027 NFL season. See the [repository README](../../README.md) to run the working local app.

[Rehearse all four playoff rounds](23-three-games.md#fantasy-playoff-absorption) · [Week 16 live rehearsal](16-nfl-leagues.md#week-16-live-rehearsal) · [Open the device checklist](https://howieszn-preview.onrender.com/updates)

The first audience is established friends leagues with unusual rules. Mobile web is available today. A native daily experience remains a goal. Desktop web is a first-class experience for commissioner league setup, draft day for every member, and game-day power use. Its draft client must be designed specifically for desktop. League history is a migration requirement.

| Artifact | Purpose |
| --- | --- |
| [23 — Three games](23-three-games.md) | Rehearse playoff transfers, assign bracket slots, manage weekly lineups and revisit a rivalry |
| [22 — Game handoffs](22-game-handoffs.md) | Follow a drafted team through its region and review a Season Long league archive |
| [21 — My leagues and friend groups](21-friend-groups.md) | Choose a season, join friends without another invite and compare head-to-head records across games |
| [20 — Season results](20-season-results.md) | Follow a winning team through a spread decision or check a 14-week football schedule and standings with fictional data |
| [19 — Shared draft rehearsal](19-season-draft.md) | Practice picking tournament slots or football players, run two drafts independently and test interrupted picks |
| [18 — My leagues](18-league-membership.md) | Web review branch. Private season invitations, returning football managers, guest access and the database upgrade |
| [17 — Web design system](17-web-design-system.md) | Component gallery, shared controls, typography, interaction patterns and device checks |
| [16 — Private NFL leagues](16-nfl-leagues.md) | Current play guide, playoff field, invitations, draft safeguards, live scoring and end-to-end checks |
| [Release log](CHANGELOG.md) | Dated changes, screenshots and walkthroughs. Also available in the [web preview](https://howieszn-preview.onrender.com/updates) |
| [01 — Product brief](01-product-brief.md) | Audience, product promise, platform responsibilities, and success |
| [02 — League and rules model](02-league-rules-model.md) | Vocabulary, composition, lifecycle, and worked rule examples |
| [03 — Core experiences](03-core-experiences.md) | Three journeys, low-fidelity layouts, and failure states |
| [04 — History migration](04-history-migration.md) | Coverage investigation, paper import prototype, and per-league acceptance |
| [05 — Pilot backlog](05-pilot-backlog.md) | Ordered discovery work, proposed implementation scope, and acceptance criteria |
| [06 — Decisions and questions](06-decisions.md) | Confirmed requirements, recommendations, uncertainties, and next decisions |
| [07 — Playoff roster absorption](07-playoff-absorption.md) | Selected template defaults, commissioner options, and unresolved bracket/ownership boundaries |
| [08 — Commissioner setup walkthrough](08-commissioner-setup-walkthrough.md) | Seven setup screens, sample league, interactive design prototype, and review tasks |
| [09 — Draft-room walkthrough](09-draft-room-walkthrough.md) | Lobby, desktop draft room, mobile participation, pick confirmation, and simulated recovery |
| [10 — Lifecycle and exceptions](10-lifecycle-and-exceptions.md) | Happy/unhappy paths, capture boundaries, correction gates, and unresolved live policies |
| [11 — Technical plan](11-technical-plan.md) | Shared domain, React/React Native clients, commands, persistence, and production boundaries |
| [12 — Lineups and absorption](12-lineups-and-absorption.md) | Game-day design study and its relationship to current rules |
| [13 — Build status and decisions](13-build-status-and-decisions.md) | Implemented behavior, validation evidence, limitations, and next gates |
| [14 — Sports-data evaluation](14-sports-data-evaluation.md) | Provider evidence, pricing/rights comparison requirements, and blocked official-page access |
| [15 — Draft room hierarchy](15-draft-room-hierarchy.md) | Current React draft layout, team scope, mobile workspaces, and interaction validation |

Start with the brief, then review the worked QB rule and import prototype. Those make the product's hardest decisions concrete. Review the backlog after those decisions; it is not a promise to build every listed capability.

## Status language

- **Confirmed:** explicitly requested or selected by the user.
- **Proposed:** a recommendation for discussion; not an approved policy or scope commitment.
- **Open:** a decision still needed.
- **Unverified:** a factual capability or assumption that needs evidence.

The [Season Long importer](22-game-handoffs.md#commissioner-import-on-the-multiplayer-branch) is on the web review branch. Validation on this branch uses fictional data. The hosted service reads ESPN and nflverse data. See the [private league guide](16-nfl-leagues.md) for verification and operating limits. No customer interviews, usability sessions, migration execution, production performance test, or physical-native-device interaction test has been conducted. Exact league rules still need commissioner verification. The linked Reddit discussion was inaccessible during the earlier planning session; no ideas here are attributed to it.

## Working practice

For each shipped milestone, add a dated entry to [the release log](CHANGELOG.md) in the release commit. Include the user impact, one device walkthrough, important limits and relevant screenshots. The protected web page and downloaded log both use that file. See the [deployment guide](../deployment/hosted-preview.md#publish-a-reviewed-milestone).

Keep rules, experience designs, and acceptance criteria aligned when a decision changes. Record substantive decisions in [06](06-decisions.md), including why and what evidence supported them. Preserve open questions rather than silently converting them into defaults. Completed planning work is distinct from validated product behavior.

The working app lives in `apps/` and `packages/`; these documents do not publish it or change environment configuration. The earlier [commissioner setup](../prototypes/commissioner-setup/index.html), [draft room](../prototypes/draft-room/index.html), and [game-day](../prototypes/game-day/index.html) prototypes are independent interactive design studies with no backend, persistent save, or live publication. Their fixture configurations are separate and are not imported into the application. Where their historical behavior differs from a later decision, the current rules and implementation report take precedence.
