# Technical plan for year-round leagues

Howieszn has a [working football preview](13-build-status-and-decisions.md) on Render with managed PostgreSQL. The user verified sign-in, two-tab updates and persistence after reload. The [preview](../deployment/hosted-preview.md) uses shared credentials, a fixed commissioner and fictional NFL data. Individual accounts, multiple live competitions, automated sports data and operational draft clocks are planned.

The first public target is [Bracket Takeover](16-bracket-takeover.md) on desktop and mobile web in March 2027. The [delivery plan](05-pilot-backlog.md) tracks its release alongside football migration and the full-season rehearsal. The engineering choices below are proposals where the [decision register](06-decisions.md) leaves implementation open.

## Shared application and game rules

Keep a TypeScript modular monolith. The current clients use React 19.3 with Vite 8.3.8 on web and Expo 58.0.24 with React Native 0.88.1 on mobile. Follow [navigation and design](17-navigation-and-design.md) for shared patterns and platform-specific layouts.

| Boundary | Planned responsibility |
| --- | --- |
| `apps/web` | Account access, league and competition navigation, commissioner setup, desktop draft room and complete mobile web play |
| `apps/native` | Native navigation, touch interaction, notifications and foreground recovery. Validate on devices before distribution. |
| `apps/server` | Identity, permissions, HTTP commands, WebSockets, storage and background work for deadlines, feeds and event delivery |
| `packages/domain` | Pure rules with explicit time, rule versions and facts. Separate football players and rosters from bracket slots and tournament teams. |
| `packages/client` | Shared typed transport, game-specific snapshot validation, command recovery and subscription cursors |
| `packages/tokens` | Semantic visual foundations for both clients |

Model [league, competition and season](02-league-rules-model.md) separately. A standalone competition creates its own league. Reusing friends in an existing league offers invitations. Each season has its own participants, rules, assignments, ownership history and results. Keep the published rules and original settlement evidence with each season.

## Production access and storage

- **Separate deployments.** Keep local SQLite and the protected Render preview intact. Propose a dedicated production Render service and private PostgreSQL database with a separate startup command. Validate credentials, exact HTTPS origin and database configuration before startup. Exclude fixture identities, replay controls and demo seeds from production.
- **Public registration, private games.** Propose managed passwordless email sign-in with recovery, secure HTTP-only cookies and rate limits. Validate request origins and protect writes against cross-site requests. Redeem expiring, revocable invitations transactionally. Derive the actor from the session and enforce membership, role and seat permissions on reads, commands and subscriptions. Revoke access on removal or session expiry.
- **Durable changes.** The current adapters commit snapshot, command receipt and event together. PostgreSQL uses a row lock for writes and a schema advisory lock for migrations. Extend this pattern to season-scoped transactions with actor-scoped command IDs, expected revisions and typed targets. Check existing receipts after authorization and before stale revisions. Reject changed payloads for a reused ID. Return a conflict with current authorized state on stale submissions.
- **Reliable updates.** Commit the new revision and delivery record before broadcasting. Current preview broadcasts are process-local. Relay committed events across workers and API instances with retries and deduplication. Resume at the last applied cursor or fetch a fresh authorized snapshot after a gap. Separate member activity from private queues. On reconnect or foreground, confirm pending commands using their original ID and revision before enabling more consequential actions.

Keep credentials in environment bindings. Use explicit, non-destructive migrations and reproducible fixture seeds. The SQLite and PostgreSQL preview stores must preserve accepted drafts and rules across upgrades. An existing untimed draft must never acquire a deadline as a side effect of an upgrade.

Include server time, version and a stream cursor in snapshots. Give events a stream ID, sequence, version and payload. Scope private queue streams to the owner. The server checks the recipient’s season membership on every subscription and when rights change. Recheck permission before delivering links to earlier seasons.

## Draft and assignment

Share turn order, deadlines, pause and resume, queue handling, pick receipts and offline entry across games. Football validates player availability, destination and complete SFLEX/FLEX roster matching. Bracket Takeover validates unique tournament slots and equal allocations. A random bracket deal persists the full allocation atomically so a retry cannot reshuffle teams.

Support timed and slow drafts, including hours per pick, quiet hours and no clock. Offline commissioners can enter complete rosters or record picks individually. Validate both against the same eligibility rules. Keep search, queue and roster inspection independent of the confirmed turn and destination. See the [current hierarchy](15-draft-room-hierarchy.md) and [cross-game options](16-bracket-takeover.md#drafts-in-both-games).

Store server deadlines, time zone, quiet hours and remaining time on pause. Serialize expiry, user picks and completion against the same draft revision. A worker resumes overdue work after restarts. Show server time and the final lock even without a pick clock. Online drafts default to automatic completion at lock. Incomplete manual-only drafts prevent the season from starting. Notifications link to the current action and confer no authority to act after expiry.

## Sports facts and settlement

Compare [providers](14-sports-data-evaluation.md) for rights, applicable competitions, pricing, coverage, latency, revision history and retention before seeking price approval. Provider choice is open. Normalize stable identities, schedules, status, source revisions, timestamps and corrections. Keep provenance, distinguish cumulative totals from deltas and deduplicate deliveries. Show missing or delayed data explicitly. Exercise the same contract with labeled replay fixtures.

### Bracket Takeover

Ingest tournament facts once and apply them to each affected season under its own rules. Verify the 64-slot field before allocation. Resolve opening-round placeholders to the winning teams while preserving draft receipts and ownership. Protect the first scored game deadline separately from each game's spread lock.

Freeze one pre-tip consensus line per game across leagues with its source and timestamp. Outright play uses the actual winner. Spread play awards control to the covering side's manager, with the actual winner prevailing on a push. Resolve [open policies](16-bracket-takeover.md) for missing lines, rescheduling and corrections before live use. In one transaction record the result, advance the actual winning team, assign its next owner and publish the explanation. Preserve prior ownership and correction history.

### Football

Calculate totals and explanations together from published rules, facts, lineup snapshots and revisions using decimal or scaled-integer arithmetic. Score by natural position. Overrides snapshot the base rule's value and enabled state, reset restores inheritance and reception premiums apply once. NFL team-win points start disabled and are configurable across positions. Reject unsupported combinations before publication.

Check ownership, lineup eligibility, uniqueness, game locks and rule versions atomically. Store lineup revisions and lock evidence. Distinguish manager-owned round assignments from later starter changes. For [playoff absorption](07-playoff-absorption.md), validate tiebreak evidence, dependencies and transfer scope. Advance the winner and record transfers together. Team-specific benches move with defeated rosters. Only defeated starters transfer from shared benches.

Automatic reversal requires reliable timing evidence, receipt before the configured 24–48-hour deadline from round completion and receipt before next-round kickoff. The fixture default is 48 hours. Otherwise preserve publication, flag the commissioner and track dependencies. Final tie fallback and additional late-review powers remain open.

## Delivery checks and later work

- Before public registration, test private invitations, simultaneous seat claims, unauthorized HTTP and WebSocket access, removal, session expiry and two competitions with overlapping friends. Verify migrations, backup restoration, worker restart and rollback against isolated PostgreSQL.
- Before live play, test complete desktop and mobile web journeys, duplicate and late picks, lost acknowledgements, deadline races, quiet hours, delayed feeds, changed results and atomic transfers. Measure draft timing, feed freshness and recovery under expected load. Alert on stalled jobs, stale lines and failed settlements.
- For football, retain scoring examples, overlapping-slot tests, correction boundaries and cross-device checks. Stage authorized history imports with source IDs, mappings, completeness and batch receipts. Publish after review, preserve official scores and make reimport idempotent. Test native suspension, resume and notification links on selected devices.
- March activity comes from competition events. Future chat, engagement awards and currency need separate permissions, moderation and reversal policies. Tie awards to versioned activity, deduplicate credits and transact spending and inventory before applying power-ups.
