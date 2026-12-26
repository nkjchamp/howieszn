# Year-round delivery plan and pilot backlog

Howieszn should let friends keep a league together across events. The next two targets are a public **Bracket Takeover** release on March 14, 2027 and full-season football readiness before participating leagues draft in 2027. January NFL playoffs remain an optional invited test. Each window has its own release decision.

The [working football preview](13-build-status-and-decisions.md) uses fixtures and one shared identity. Individual accounts, private competitions, operational draft clocks and licensed live data are planned. The checkpoints below are proposed dates for reviewing evidence.

## Parallel work through March 2027

| Workstream | Start now | Dependency and handoff |
| --- | --- | --- |
| Shared platform | Design [navigation and key journeys](17-navigation-and-design.md), accounts, persistent leagues, invitations, competition membership and draft controls. | Use the same permissions, clocks, recovery and activity history for both games. Test each game's distinct draft assets and eligibility. |
| Bracket Takeover | Exercise [the rules](16-bracket-takeover.md) on a full tournament replay. Compare schedule, scores and consensus line suppliers in parallel. | Use shared accounts and drafting for the beta. Verify rights, cost approval and actual feed behavior before live use. |
| Football | Recruit established leagues, collect rules and authorized migration samples, and check NFL data coverage. Test the playoff format separately. | Keep A1–A5 and import reconciliation moving during March work. Integrate shared capabilities as ready. Schedule B1–B10 and the season rehearsal backward from each league's draft. |

### March release checkpoints

| Proposed checkpoint | Evidence required |
| --- | --- |
| January 10 | Review setup, draft and game-day designs. Compare supplier coverage, rights, reliability and pricing before seeking purchase approval. Identify missing data early. |
| January 31 | Prove account recovery, private invitations and role checks in an isolated production-like environment. Two competitions in one league maintain independent membership, rules and draft state. Confirm the data integration path. |
| February 14 | Complete desktop and mobile web drafts with timed, slow and offline settings. Test random bracket assignment, automatic and manual completion, disputed picks and reconnects. Replay the tournament through a champion in both scoring modes. |
| February 28 | Demonstrate authorized automatic schedules, scores, consensus lines and corrections. Confirm the field format and timing. Publish the line-lock, postponement and correction policies. Set targets for load, freshness, draft deadlines and recovery before rehearsal. |
| March 1–7 | Run an invited beta and a full dress rehearsal. Exercise account recovery, league creation, draft interruption, missing lines, delayed finals, ownership changes and restart recovery. Record failures and retest fixes. |
| March 8–13 | Review permissions, accessibility, provider rights, load results, backup restoration, monitoring, support coverage and rollback. Allow early league setup and invitations before the field is published. Decide readiness for public sign-up separately from beta participation. |

**March 14, Selection Sunday.** Anyone can sign up and create a private competition on desktop or mobile web. Commissioners can start with an existing league's friends or create a standalone league. Invitations control entry. After the field is verified, offer a draft or random allocation of 64 slots, including 52 named teams and 12 opening-round winner slots.

**March 16–17.** Resolve opening-round slots in place. Close initial allocation before the first scored game on March 18.

**March 18–April 5.** Monitor scores, lines, disputed results and advancement through the championship. Review completed drafts, manager understanding of takeovers, commissioner interventions and groups returning for another game. March community features focus on shared competition activity. Full chat and engagement rewards remain later work.

Block live play for unauthorized access, lost or duplicate picks, unreliable field or line locks, unexplained results, missing rights or failed recovery. Keep an unready release in a labeled rehearsal environment and communicate the affected scope. A successful March event supplies evidence for shared workflows. Football still requires independent validation of migration, roster transactions, scoring and season operations.

## Optional January NFL playoffs pilot

Choose one explicit [roster-absorption format](07-playoff-absorption.md), supported clients and native distribution route before inviting managers. Require a tested rulebook for byes, elimination, replacement, ties, governance and corrections. Verify data rights, permissions, complete desktop and mobile drafting, recovery, live scoring explanations and league interaction. Use a disclosed replay or skip the window if prerequisites miss kickoff.

- Exercise sixteen teams split equally among 2, 4, 8 or 16 managers over four rounds. Distinguish per-team drafting, shared drafting followed by assignment, and ongoing manager ownership.
- Verify team-specific benches as the team-owned default and shared benches as the manager-owned default, including overrides. Only the defeated team's starters transfer with a shared bench. Team-specific reserves transfer with the roster.
- Test round assignment, game locks, optional later movement of unstarted players, empty lineups, the combined Team Defense-or-Kicker slot and same-manager opponents. Verify each selected tiebreaker, including tied survival counts.
- Test rule changes and corrections on both sides of the configured 24–48-hour deadline and next-round kickoff. Automatic changes must precede both. Later corrections preserve published results and alert the commissioner.

## Milestone A — Validate the football product definition

| ID | Work and dependency | Acceptance evidence |
| --- | --- | --- |
| A1 | Recruit Yahoo, Sleeper, ESPN and niche reference leagues. Obtain WTII rules. | Record actual rulebooks, history needs, draft dates, commissioner tasks, member concerns and migration blockers with permission. Recruitment is pending. |
| A2 | Map A1 requirements to the [rules model](02-league-rules-model.md). | Identify gaps, resolve QB eligibility and timing, governance, corrections and ties. Express accepted rules without league-specific staff code. |
| A3 | Investigate NFL data independently. | Verify identifiers, required facts, revisions, live delivery, historical rights, latency and cost. Missing snap or status facts require redesign or block the rule. |
| A4 | Test [migration routes](04-history-migration.md) with A1 source access. | Document actual season and field coverage on authorized samples. Agree on a minimum-history acceptance sheet with each league. |
| A5 | Test [three journeys](03-core-experiences.md) with commissioners and members. | Observe desktop setup, rule comprehension, import reconciliation, full laptop, large-screen and mobile drafts, cross-device recovery and scoring explanations. Define success criteria before sessions and record failures and revisions. |
| A6 | Review A2–A5 evidence separately for each football window. | Record format, clients, distribution, required history, operating policies, provider, remaining gaps and measurable performance and recovery targets. Decide readiness for each league. |

## Milestone B — Proposed complete-season football backlog

Target redraft leagues with custom scoring and history. Reuse shared platform work wherever it satisfies the football acceptance criteria.

| ID | User outcome | Minimum acceptance criteria | Dependency |
| --- | --- | --- | --- |
| B1 | Enter the right league securely | Verify sign-in, recovery, invitations and access boundaries. Historical imports never activate users. | A6 |
| B2 | Bring league identity and history | Review source gaps, resolve mappings, publish verified history and preserve original scores. Reimport safely and meet the league's acceptance sheet. | A4, B1 |
| B3 | Configure and publish a season | Save and resume desktop setup through history review, scheduling, draft settings and rule validation. Preview the QB bonus, publish a matching constitution and summary, retain versions and enforce change policy. | A2, B1 |
| B4 | Complete a snake draft on mobile and desktop | Keep the player pool, pick action, queue, roster and turn visible together on desktop. Open the full board without losing context. Preserve search and selection for keyboard and mouse users. Complete drafts independently on each client. Verify clocks, autopick, late requests, retries, device switching and visible pause/undo effects. | B1, B3 |
| B5 | Manage a legal lineup | Enforce roster rules, per-game locks and postponements. Devices agree on pending, rejected and accepted actions. Attribute corrections. | B3, B4 |
| B6 | Acquire and trade players fairly | Follow published claims, FAAB, tie, approval, roster and deadline policies. Concurrent claims and retries cannot duplicate awards or charges. | B3, B5 |
| B7 | Follow live scores and understand them | Reconcile provider events to rule breakdowns. Show stale data, handle duplicates and corrections, and recover missed updates automatically on both clients. | A3, B3, B5 |
| B8 | Resolve standings and finish a season | Test ties and playoff qualification. Propagate corrections under settlement policy, log overrides and archive browsable results. | B6, B7 |
| B9 | Receive communications and handle incidents | Link alerts to current actions, enforce expiry, reconcile after resume and show league changes. | B1, B3–B8 |
| B10 | Participate beyond roster management | Support contributions and replies. Distinguish discussion from official announcements, votes and rules. Define moderation, reporting and notifications before selecting chat or forum design. | B1, A5 |

## Regular-season readiness and evaluation

Before a league depends on Howieszn, rehearse desktop setup, selected rules, imported history, desktop and mobile drafting, cross-device recovery, lineup deadlines, waiver and trade contention, score corrections, playoffs and archive closure. Record tested native targets, responsive web layouts, accessibility, failure states and measured performance against A6. Distinguish replay results from live provider evidence.

Unexplained scoring, lost or duplicate picks, unauthorized actions, unreconciled required history, unsupported rules and unsettled policies block release for that league. Recruit real leagues for acceptance. P1–P4 in the migration study are illustrative. Evaluate commissioner assistance, completed tasks, disputes, weekly participation and return intent against targets grounded in the sample and measurement method.

## Milestone C — Expansion candidates

Prioritize auction, guillotine, keeper or dynasty play, shareable templates and additional events using reference-league demand. Each needs compatible rules and correction behavior. Validate sport-specific bracket progression before offering NFL or World Cup events.

Include insurance and shop concepts in early design testing. Before enabling commissioner-controlled engagement rewards, publish eligibility, timing and caps. Explain credits and spending, prevent duplicate awards, define reversals for spent points, test moderation and collusion risks, check fairness across different availability and verify social features work with rewards off.
