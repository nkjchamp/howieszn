# Decisions, assumptions, and open questions

Working draft v0.1. Confirmed means explicitly requested by the user; proposed means a recommendation still subject to review. This register should change as evidence arrives.

## Confirmed product requirements

| ID | Requirement | Basis |
| --- | --- | --- |
| C1 | Commissioner-first fantasy platform, starting with football | Initial product request |
| C2 | Established friends leagues with fun/unusual rules are the initial audience | User's audience selection |
| C3 | League history migration is essential to conversion; investigate Yahoo, Sleeper, ESPN, and niche sources | User's migration requirement |
| C4 | Native mobile app using React Native plus React web | Explicit platform direction |
| C5 | Mobile gets most daily activity; desktop is essential for commissioner league setup, draft day for all members, and game-day power use | Explicit usage direction and desktop clarification |
| C6 | Live scoring without hard refresh; full drafting on mobile and desktop, with a draft client optimized specifically for desktop | Initial product request and desktop clarification |
| C7 | Custom scoring and optional currency/shop/power-ups belong to the vision | Initial examples; exact semantics and release scope not selected |
| C8 | Product taste and UX are central; aim to be ready before the next NFL season, with an optional upcoming January playoffs pilot; do not rush an unready release | Latest timing clarification supersedes the earlier no-deadline selection; working calendar interpretation is January 2027 and the 2027 season |
| C9 | Current work includes a working local product foundation alongside ongoing rules and UX work | User selected this deliverable and authorized routine implementation judgment; supersedes planning-only scope |
| C10 | Support social expression and engagement through league chat or peer-to-peer forum-style discussion, with Sleeper as a reference | User's clarification of the friends-league scenario |
| C11 | Commissioners may make engagement a substantial source of league points for power-up access; optional per league | User's engagement-based earning direction |
| C12 | Postseason absorption template defaults to team-owned rosters and per-team drafting; commissioners can configure shared-pool alternatives, including pool draft then assignment into team ownership | Latest explicit defaults; see [07](07-playoff-absorption.md) |
| C13 | Team-owned reserves default to the team's specific bench; manager-owned reserves default to the manager's shared bench; both are commissioner-configurable. Use a Team Defense-or-Kicker slot, allow empty slots, and allow same-manager bracket opponents | Reserve clarification; capture is resolved in C24, detailed cross-team movement remains open |
| C14 | Across every game mode, give commissioners as much freedom as possible to [build the league they imagine](01-product-brief.md#product-promise). Let them combine, change or turn off game mechanics and scoring rules. Keep recommendations overridable wherever the rules can work together. | Confirmed platform principle extending C1. Timing and approval for changes to published rules remain open. |
| C15 | Sixteen bracket teams across four NFL rounds, split equally among 2, 4, 8, or 16 managers | Latest explicit bracket clarification supersedes the earlier eight-manager cap |
| C16 | In manager-owned mode, team rosters are set before the round's first NFL game by default; within-team starter/bench changes remain available subject to game locks; commissioner can allow later cross-team moves for unstarted players | Latest movement and assignment clarification; shared-reserve eligibility and override details still open |
| C17 | Default first tiebreaker is **Starting Players still in NFL Playoffs**; commissioner-selectable alternatives include cumulative team or manager fantasy points | Starter-only scope and first criterion selected; measurement time and later fallback remain open; correction direction selected in C25 |
| C18 | Use a design system as the product develops, consistently applying design principles and reusable foundations/components/patterns; implementation need not happen immediately | User's design-system requirement and supplied references; no system selected |
| C19 | Call bracket participants teams; distinguish managers from the teams they control; use team-owned and per-team terminology | User's terminology change |
| C20 | Setup order: Set Up, Rosters & Draft, Managers, Timing, Scoring & Ties, See a round, Review. League Name belongs in Set Up; Managers focuses on count and future invitations | Latest setup walkthrough feedback; prototype does not send invitations |
| C21 | Scoring editor groups Passing, Rushing, Receiving, Kicking, Team Defense, Team results, Misc, and Custom with enable toggles, preset/custom values, yardage ratios, advanced bonuses, fractional/negative points, and positional reception premiums | User's Yahoo references and scoring requirements, with Team results added by the later position-scoring clarification; rates and source-data coverage remain unverified |
| C22 | Use SFLEX for the superflex lineup slot; View full new roster shows all original and inherited players at natural positions | Latest walkthrough feedback; QB/WR/DEF/K identify assets separately from lineup slots |
| C23 | NFL team-win points belong in custom position scoring and must be configurable for all supported positions, including QB/RB/WR/TE/K/DEF, rather than a standalone QB league bonus | User clarification; Base inheritance/whole-rule overrides are the prototype design, initial off/+5 values are illustrative, and participation/data semantics remain open |
| C24 | Capture follows bench allocation independently of ownership: a team-specific bench transfers with the whole defeated roster; a shared manager bench transfers only the defeated starters | User's explicit answer; non-starting shared reserves remain with their manager |
| C25 | Automatic result-changing corrections may reverse the affected transfer only within a configured 24–48-hour period after the previous NFL round completes and before the next NFL round starts. Otherwise preserve published outcomes and ownership, clearly warn, and notify the commissioner for an attributed decision | Latest clarification supersedes earlier automatic recomputation of already-played rounds; see [10](10-lifecycle-and-exceptions.md) |
| C26 | Evaluate data providers and pricing before selecting a provider | User's explicit answer; no existing Sportradar contract assumed |
| C27 | Prepare a protected hosted preview reachable from the user's browser | User selected hosted preview after this chat's cloud viewer proved inaccessible; no current hosting account, prior Vercel experience. Hosting charges and account access remain external prerequisites |
| C28 | Use Render with managed PostgreSQL for the first lasting cloud environment, initially serving React and the API together | User approved the architecture after comparing setup effort and future needs. The local SQLite workflow remains available; hosting account connection and displayed charges are user steps |
| C29 | Apply the [Howieszn design system](17-web-design-system.md) across mobile and desktop web with reusable controls and custom sports layouts | Approved web design direction, December 16, 2026 |
| C30 | Add [Draft pool](16-nfl-leagues.md#draft-pool) alongside Team bench and Shared manager bench. Keep the snake seats, draft together across a manager's teams, then assign all players to team-specific rosters and benches. | Product request for a third format. The suggested split takes effect at draft completion and managers can adjust it until the first Wild Card kickoff. |
| C31 | Preview the [entire playoff bracket](16-nfl-leagues.md#playoff-bracket) in Matchups, with a detail view for every game. Give each manager as many different Wild Card opponents as possible. | In a four-manager league each team faces a different manager from its own. Each manager faces all three others and repeats one in the opposite half. Draft order stays independent. |
| C32 | Show [four sections around a central Final four](16-nfl-leagues.md#playoff-bracket). Tap a section to zoom, then a game for details. Give each team a short, unique code based on manager initials and team number. | A full draw should fit on one phone screen. The entire section is a tap target, so managers can inspect each path without aiming at a tiny team label. |
| C33 | Start new leagues with [two bench spots per team](16-nfl-leagues.md#bench-spots). Commissioners can choose zero or more before drafting, up to the number of complete extra rounds the player pool can support. | Protect all six starting slots first. Each additional round accepts any position. Reserves contribute no points until started. Shared benches combine picks and pool splits allocate the same number to each team. This setting does not limit later captures. |
| C34 | Give each league an optional [draft time and live check-in](16-nfl-leagues.md#draft-night). Keep the start manual. | Friends in different time zones see the same instant. A claimed seat does not imply attendance. A dropped connection cannot block everyone else. |
| C35 | Allow commissioners to reopen the last pick while paused with a public reason. | Preserve snake order, each manager’s latest private queue edits and a full turn to pick again. Draft completion and kickoff are final. |
| C36 | Show [game-day lineup gaps, scores and manager standings](16-nfl-leagues.md#game-day). | The bracket decides advancement. The table summarizes all of a manager’s teams. A bench move shows who sits and any position changes before saving. |
| C37 | Let managers [share a matchup or an entire round](16-nfl-leagues.md#sharing-matchups). | Preview names, scores and the link before sending. Links identify the league and bracket position and carry no sign-in or invitation credentials. |
| C38 | Give Shared manager bench and Draft pool [one seat per manager](16-nfl-leagues.md#draft-order). Offer Snake by default and Linear for every mode. | Keep the number of players, team ownership and bracket unchanged. Preserve existing drafts and custom team order. This updates C20 and C30. |
| C39 | Let managers [sort every player column](16-nfl-leagues.md#sorting-draft-players) independently of rank and queue priority. Use league scoring for FPPG wherever season totals support it. | Keep one scoring system across the table, label fallback averages and keep missing values separate from zero. |
| C40 | Calculate [FPPG](16-nfl-leagues.md#sorting-draft-players) only under the league’s saved scoring rules, including win bonuses, whole yardage points and position overrides. | Use individual games for rules that require them. Leave insufficient averages blank for just those players. This replaces the C39 reference fallback. |
| C41 | Use [draft research](16-nfl-leagues.md#draft-research) to compare players, check opening opponents and review depth. | Separate projected matchups from published games. Score the last three recorded games with league rules. Warn before drafting a player with a bye and keep personal rankings independent of autopick. |
| C42 | Offer a separate [multiplayer rehearsal](16-nfl-leagues.md#multiplayer-rehearsal) with a saved NFL field, normal invitations, draft, lineups and scoring. The commissioner can finish picks and simulate each half. | A group can finish a season in one sitting. Check-ins signal readiness. The commissioner can continue with absent managers’ saved lineups. Rehearsal commands stay unavailable in live leagues. |
| C43 | Let commissioners [reset drafts](16-nfl-leagues.md#reset-draft) before real kickoff and restart rehearsals at any time. | Keep managers, access, configuration and pairings. Confirm against the current draft and offer a picks export before clearing play. |
| C44 | Allow an explicit [field refresh](16-nfl-leagues.md#refresh-playoff-teams) in NFL and rehearsal lobbies. | Refresh from the provider and keep still-eligible queue entries. Lock the pool at draft start to protect picks. |
| C45 | Allow commissioners to [edit Wild Card matchups](16-nfl-leagues.md#edit-matchups) before drafting. | Start with the opponent-balanced draw. Swaps preserve all 16 team spots, prohibit opening games between the same manager's teams and leave draft order independent. |
| C46 | Let the commissioner [start in one tap](16-nfl-leagues.md#draft-night) as soon as every manager checks in, even before the scheduled time. | Keep the commissioner in control of the first pick. Verify live check-ins under the league lock. When anyone is missing, keep the separate review and confirmation. |
| C47 | Offer optional [passkeys and a one-use backup code](16-nfl-leagues.md#manager-accounts) after signup. | Keep group signup to a display name. Link each account to one permanent spot. Moving access closes the old session. Recovery and revocation retire the previous credentials. |
| C48 | Show the next pick, draft recap, lineup actions and [round summaries](16-nfl-leagues.md#following-a-season) to each manager. | Managers can trace their own players across teams and rounds. Queue promotion and suggested swaps require an explicit action. |
| C49 | Separate public league history from score changes observed while watching. | Everyone can inspect published results. A browser cannot reconstruct a full play history from score snapshots. Keep private queue activity out of the timeline. |
| C50 | Welcome invitees after a first successful claim with three skippable slides using the saved league rules. | Keep signup short, distinguish shared and team benches, and leave readiness to the manager. Suppress the automatic guide when the draft begins. Keep replay under the manager’s initial. |
| C51 | Offer a separate [Week 16 live rehearsal](16-nfl-leagues.md#week-16-live-rehearsal) with the projected playoff pool and league scoring. | Managers play eight matchups in one week. Total starting points rank managers. Ties stand and complete NFL results update automatically. The postseason bracket stays independent. |
| C52 | Use one account to reach leagues across games. See C54 for league scope. Give managers access to each [season they join](18-league-membership.md). | A returning football manager and a guest can enter the same tournament. The manager keeps access to the original football season. The guest sees only the seasons they join. |
| C53 | Share [draft infrastructure](19-season-draft.md) across games and keep eligibility and competition rules with each game. | A manager can draft in two seasons without mixing up deadlines, queues or picks. Rehearsal settings and sample pools remain provisional. |
| C54 | Make [My leagues](21-friend-groups.md) the main view across game modes. Each league runs one mode over multiple seasons. | The same manager can switch leagues and years. A standalone league works without any friend group. |
| C55 | Let friends form optional groups across leagues, return without repeated invitations and track history and rivalries. | Social play is a core product priority. Group membership and competitive participation remain independent choices. |
| C56 | Aim for the best user experience in fantasy sports. Keep mobile and desktop simple, minimal and intuitive across all games. Lead with what the user needs next and make deeper controls easy to find. | Explicit design direction. Use Yahoo Fantasy and Sleeper as task benchmarks. Follow the [experience principles](01-product-brief.md#experience-principles). |
| C57 | Playoff Push commissioners can invite managers before they know the final headcount. Default to a maximum of 32 including the commissioner. Let the commissioner set a smaller cap. | Explicit product direction. Start with the managers who joined, including odd counts. Keep the playoff cut separate. The [NFL pilot](../../rehearsal/live/README.md) requires at least two managers and confirmation before reducing an oversized cut. |
| C58 | Make the Howie SZN home page a personal [cross-device league directory](18-league-membership.md). Sign in once to open the leagues you belong to across Playoff Absorption, Fantasy Bracket and Season Long. | Explicit product direction. Each league keeps its own seasons. Membership, commissioner permissions and optional group access stay separate. Existing Playoff Push seats need proof of access before linking. |
| C59 | In Playoff Push, create the league first. Let the commissioner set and revisit league rules, then configure roster positions in their own step. Call the January event the **playoff draft**. Give each manager the option to hide players on mathematically eliminated NFL teams. | Explicit product direction. See the [commissioner walkthrough](../validation/push-commissioner/README.md). The pilot locks edits at opening draft start or kickoff. A personal filter leaves the league pool intact. |
| C60 | Use a single [My leagues entry point](../validation/primary-home/README.md) for ongoing product testing. Iterate on the same signed-in creation and league experience across all three games. | Explicit direction to consolidate. Preserve existing access where possible. Old bookmarks, invitations and guest recovery remain supported. Use separate rehearsals for focused engineering checks. |
| C61 | Creating or joining a league while signed in always saves it to that account across devices. There is no save checkbox. | Explicit product direction. Existing guest seats require proof before linking. Never treat the same nickname, a copied URL or an invitation as proof of account ownership. |
| C62 | Use the verified account username as the commissioner name in newly created leagues. Never ask a signed-in creator for a separate nickname. | Explicit product direction. Apply to Playoff Push, Fantasy Bracket and Season Long. Preserve old league history and invited managers’ chosen names. |
| C63 | Default the Playoff Push playoff draft to **One pool per manager** for new leagues. | Explicit product direction. Keep **Draft for each team** available to commissioners. Preserve the format saved in existing leagues. |

## Postseason priority · December 27, 2026

The primary NFL use case is the four-round postseason after Week 18. Keep existing Week 16 rooms and results available under Repo C51. Give commissioners a clear path to invite managers before the field is final, then refresh and verify the playoff pool before the first pick. Starting a draft still locks its pool. See the [three-game rehearsal](23-three-games.md) for examples and pending live checks.

## Rehearsal implementation · December 26, 2026

For [sample results](20-season-results.md), derive ownership and standings from the completed draft and recorded finals. Recording a final twice must leave ownership unchanged. The first main tournament final fixes the bracket scoring mode. A play-in fills a slot and leaves that choice open. The fictional lines, points, schedules and ranking rules are test settings. Real providers, corrections, keeper rules and historical imports remain open.

## Private NFL pilot · December 15, 2026

The head of product requested playable private leagues with link invitations, real projected playoff rosters, live drafts, scoring and statistics. The [pilot play guide](16-nfl-leagues.md) records the decisions in effect for NFL leagues. The earlier fixture decisions below continue to describe the demo.

| Decision | Why |
| --- | --- |
| Let the commissioner share one reusable group link per NFL league, valid for seven days or until draft start. | The group can join from one message without sharing the commissioner's password. The commissioner can show, replace or close the link. |
| Count the commissioner in the fixed league size. A group signup takes one unclaimed, unreserved spot and its saved draft seats. | Even simultaneous signups cannot exceed the cap. Each manager retains the same number of teams. Co-managers remain out of scope. |
| Keep one-time private links for reservations and recovery. Membership survives sign-out and session expiry. | A reserved spot stays unavailable to the group for up to 24 hours. Returning managers keep their teams and private queues. Sessions last up to 90 days. |
| Use the seven current playoff seeds per conference. Freeze the draft pool at draft start. | Friends can draft early with explicit qualification risk or wait for the official field. |
| Default to 90 seconds. Finish outstanding picks at playoff kickoff even when paused. | Missing managers cannot stall the league indefinitely or use visible game results to make late picks. |
| Keep weekly NFL stats separate from playoff points. Confirm results only after complete final scores. | Managers can see how their rules score real games before the bracket starts. |
| Suggest replacements for eliminated players, byes and empty slots. Require Save lineup. | Managers can review legal swaps without automatically spending a shared reserve. |

## Implementation decisions · December 13, 2026

| Decision | Reason and evidence |
| --- | --- |
| Lock both teams’ starting lineups when their matchup settles. Keep them locked during correction review. Open a separate lineup for advancing teams when the next round begins. | A winner could remove a starter on an NFL bye after publication, changing the survival count used for tiebreaks. Scores and survival counts now use the saved settlement lineups when available. Other matchups retain their normal game locks. |
| Derive draft history from accepted picks. Show current ownership in My teams. | Absorption left winners showing 12/6 drafted and eliminated teams showing 0/6. The draft record preserves the original player destinations across transfers. |
| Automatically retry failed reads while the real-time subscription is active. Require explicit confirmation of uncertain writes. | A failed refresh could leave both clients unable to make changes despite a working socket. [Recovery checks](13-build-status-and-decisions.md#validation-evidence) cover interrupted reads and a lost write acknowledgement. |
| Invite people to existing fixture seats by single-use links valid for 24 hours. Allow one seven-day browser session per manager. | This supports a small mobile and desktop rehearsal without distributing the commissioner password. A replacement takes effect on redemption. Revocation preserves teams, picks, queues and lineups. |
| Publish tested preview milestones through the existing Render Blueprint and check the running commit. | The user requested periodic device testing. A release label change triggers a service sync while ordinary code pushes keep automatic application deployment off. |
| Make the pick clock optional. Default to off and allow 30, 60, 90 or 120 seconds. Resolve deadlines on the server. | Existing drafts stay untimed. Timed turns reward queue preparation, then fall back to the best eligible rank. On restart only the overdue turn resolves, so the next manager gets the full interval. See [draft timing](13-build-status-and-decisions.md#timed-snake-draft). |
| Give the commissioner a web sign-in form with independent seven-day browser sessions. Keep manager access invitation-only. | An iPhone in-app browser displayed a raw authentication error instead of a prompt. The form works without browser-specific prompts. [Mobile checks](13-build-status-and-decisions.md#validation-evidence) cover retry, persistence and sign-out. |
| Give every signed-in web manager private, untimed [practice](13-build-status-and-decisions.md#private-practice-drafts) with quick options for one or four teams. Resume it in the same tab. | One team teaches the snake turn. Four teams let a manager rehearse multiple queues. Local simulation leaves the shared draft intact and a visible warning leads back to a running league clock. |
| Save [commissioner setup](13-build-status-and-decisions.md#guided-commissioner-setup) in one step after review. Keep sending invitations and starting the draft separate. | A failed validation or stale edit cannot leave a partial configuration. A commissioner can test proposed scoring before it takes effect. |
| A position edit matching Base restores inheritance. An explicit Off still counts when Base is on. | A commissioner saw “1 custom” after deselecting a QB bonus that was already off in Base. Clearing redundant entries keeps the badge, review and saved rules in agreement. See [scoring checks](13-build-status-and-decisions.md#position-scoring). |
| Allow 2, 4, 8 or 16 managers on unoccupied seats before drafting. Active links, sessions and saved queues lock the manager count. | Changing the count reassigns all 16 teams. The database checks access under the same lock as invitation changes. After drafting, commissioners can try a private setup and managers can read the saved rules. |
| Default to evenly spaced seats. Let commissioners [swap two teams or reorder managers](13-build-status-and-decisions.md#custom-draft-order) before starting. | A swap fills every seat and keeps every manager’s share equal. Each team keeps its queue and bracket position. Recording the first round determines every snake round. |
| Default new web practice runs to the manager’s saved seats. Commissioners can also rehearse any manager’s proposed order before saving. | A team can return immediately at a snake turn. Rehearsing the actual seats lets managers plan across teams. Copy only numeric positions into a new simulation with empty queues. |
| Show every round under **My picks** and flag consecutive picks. | A multi-team manager needs to know which team picks next, how many turns remain before it and what each team already selected. |
| Make the release log a private browser checklist with downloadable progress. | The head of product can revisit each walkthrough and record what was tested. Checking an item leaves league data unchanged. |
| Maintain a [release log](CHANGELOG.md) with dates, screenshots, limits and a short walkthrough for each milestone. | The head of product requested a reusable artifact and milestone notifications. The app and Markdown download use the same entries. |

These decisions apply to the working replay. The timing of initial live publication and the final tiebreak fallback remain open.

## Proposed decisions

| ID | Recommendation | Rationale / evidence still needed |
| --- | --- | --- |
| P1 | Target complete redraft + custom scoring + history for the regular-season release; investigate a separate bounded postseason pilot | Validate against actual leagues; January's format and smaller scope must be selected independently |
| P2 | Treat formats as composable modules with explicit compatibility | Supports mixed league rules; prove using real unusual leagues |
| P3 | Share business models, command client, and semantic design tokens; tailor native/web interactions | Local React/React Native implementation and fixture checks now exist; physical-device and live acceptance remain pending |
| P4 | Use versioned rules, readable constitution, and visible interventions | Explainability and accountability; governance policy open |
| P5 | Use noncash league-local currency separate from FAAB | Legible first experiment; earning, cost, expiry, and transfer rules open |
| P6 | Explore predeclared inactive-player insurance before midgame replacement or opponent debuffs | Smaller timing/eligibility surface; data and fairness unverified |
| P7 | Preserve imported official outcomes and label partial archives | Retains continuity without inventing facts; source tests pending |
| P8 | Use Expo/React Native for iOS/Android, React/Vite web, shared TypeScript domain, and one Node backend | Engineering selections in [11](11-technical-plan.md); SQLite and PostgreSQL adapters are implemented, with production outbox/fanout still future work |
| P9 | Reward bounded meaningful participation, with caps and an explainable ledger, rather than unlimited message volume | Encourage engagement without spam incentives; exact policy and balance need validation |
| P10 | In the team-owned draft concept, use sixteen team seats, six snake rounds, per-team queues, and queue-first eligible autopick | Proposed draft interaction design in [09](09-draft-room-walkthrough.md); draft order, timeout policy, and roster/pass rules need commissioner validation |
| P11 | Use 48 hours as the local correction-window default, editable from 24 to 48 before drafting | Working default within C25's selected range; window starts at the final NFL game's completion and closes strictly at the earlier of its deadline or next-round kickoff |

## Open decisions, ordered by impact

| ID | Question | Next evidence / owner |
| --- | --- | --- |
| O1 | What exact WTII rules and exceptions must we represent? | Commissioner supplies rulebook/examples; PM maps gaps |
| O2 | Which real leagues are our reference/pilot partners, and what history is non-negotiable for each? | PM recruits; commissioner completes migration acceptance sheet |
| O3 | What facts, live delivery, corrections, historical access, and rights can the data provider supply? | Engineering/provider investigation; no credentials requested yet |
| O4 | What can each source platform actually export or expose, for which years and fields? | Authorized sample-based migration investigation |
| O5 | Who can change rules, when, with what approvals and appeal process? | Commissioner scenarios and member trust research |
| O6 | What are position-specific NFL team-win eligibility/participation requirements, modifier ordering, rounding, and fantasy settlement policies? | Work through QB and other natural-position examples in the rules model, particularly K/DEF; scoring editor availability is not provider verification |
| O7 | Which roster, lineup lock, waiver, trade, tie, and playoff policies are needed in the first pilot? | Actual league requirements before scope selection |
| O8 | Which advanced authoring tasks can be desktop-first, and what must work fully on mobile? | Journey tests with commissioners |
| O9 | What live freshness/recovery/draft timing budgets and notification behavior are acceptable? | Provider capability + UX tests; set before implementation acceptance |
| O10 | What are pricing, data economics, and distribution plans? | Commercial research after initial audience/value evidence; no business model selected |
| O11 | Which engagement activities earn points, in what amounts, with what caps, moderation/reversal rules, and impact on competition? | Commissioner configuration scenarios and member incentive testing |
| O12 | How should chat, threaded discussion, reactions, announcements, and notification controls fit together? | Social interaction prototypes; no exact Sleeper feature parity implied |
| O13 | What postseason format, pilot group, clients, feature subset, and go/no-go review make a January 2027 test useful and safe to depend on? | PM and pilot commissioner define rules and acceptance; engineering verifies data and distribution feasibility |
| O15 | How are reserve limits, unassigned shared-reserve eligibility, movement override details and in-competition rule changes resolved? | Round-start assignment and bench-based capture are selected; walk through remaining policies in [07](07-playoff-absorption.md) |
| O16 | What are the survival measurement time, cumulative-point scopes, later tiebreak priority/fallback, and available commissioner remedies for a late correction? | Correction gates are selected in C25. The local slice supports an attributed keep-published decision; late override/appeal powers require further design |
| O17 | How should native components express the web design foundations with platform navigation, accessibility and dynamic type? | The [mobile and desktop web system](17-web-design-system.md) is in use. Evaluate native separately against the same workflows. |
| O18 | What draft seat allocation, queue defaults, timer policy, legal-pick/pass rules, and undo/dependent-pick behavior should the operational draft support? | Validate the proposed team-owned experience in [09](09-draft-room-walkthrough.md); shared-manager-pool drafting remains a later design |

## Resolved questions

| ID | Resolution | Basis |
| --- | --- | --- |
| O14 | Sixteen teams across four rounds, equally allocated among 2/4/8/16 managers | Latest user clarification; C15 |
| P12 | Render application plus managed PostgreSQL; local SQLite retained | Approved by user as C28; implementation and recipe are in the [deployment guide](../deployment/hosted-preview.md) |

## Evidence boundaries

No current source-platform capability, sports-data contract, performance result, customer interview, or pilot commitment has been verified. WTII's contents are unavailable in this workspace. Earlier Reddit access failed; it is not a research source for these artifacts. Yahoo/Sleeper/ESPN are target sources and competitive benchmarks, not verified feature inventories.

When resolving an item, record the decision, reason, evidence, affected documents, and remaining uncertainty. Do not describe a hypothetical scoring example, paper prototype, or written acceptance criterion as a tested capability.
