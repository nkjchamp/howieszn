# Playoff Push NFL pilot

**Standalone service** · These instructions apply to the existing pilot. The [account home in review](../../docs/validation/account-home/README.md) runs through a separate, optional host configuration. In that configuration the root is the shared league directory and `/push` opens seats stored in the current browser. The pilot keeps its own database in either configuration.

This pilot is isolated from the simulated Push rehearsal, Classic and the shared product database. It covers the 2026 regular season from Week 17 or 18 through the playoff bracket. A seat belongs to one private league. My leagues is a list on this device. A saved recovery code can reopen a seat on a second device. Shared platform accounts, cross-league history and automatic stat corrections after posting remain outside this pilot.

## Open a league

The pilot home (`/`) shows **My leagues** on this browser, interrupted claims and recovery. **Create league** opens `/?create=1`. A private invitation opens the join form directly, even for returning managers. The home lists Playoff Push seats saved on this device only.

## For commissioners

1. Choose **Create league**, check the start week and playoff cut, then invite friends with the private room link. The league accepts up to 32 managers including you. Optionally set a lower maximum in **Commissioner settings**. Save your own recovery code separately in League. Anyone with that code controls the seat. Avoid sharing it.
2. Start with any 2–32 joined managers within your limit. Starting closes invitations and sets the draft order by join time. Empty spots disappear. If fewer managers join than your playoff cut requires, wait or confirm a smaller cut before starting. A new arrival during confirmation requires a fresh review. Start before the first kickoff. At kickoff, outstanding picks fill by season production. A room that never started closes.
3. Check starter status against current injury news. Draft-day status comes from the player pool. Four flex starters score each qualifying week. Each locks independently. Points are the recommended short-season setting. Head-to-head ranks by win percentage, skips byes and counts ties as half a win.
4. After every score is final, the commissioner posts the week. Review the results before posting. The pilot does not revise posted results automatically. Week 18 also waits for verified playoff seeding.
5. Set keepers, then open the second draft before Wild Card kickoff. Eliminated managers release their rosters. Only players on playoff clubs enter that draft. Retained players who miss the playoffs still occupy a slot and earn zero. The field always has 16 fantasy teams. The pilot supports 2, 4, 8 or 16 qualifying managers and 2–32 opening managers.
6. Post each final round to absorb defeated rosters. Six flex starters score per playoff team. A tied score goes to the side with more starters advancing in the NFL, then the earlier playoff draft seat. If the commissioner misses the January draft deadline, the pilot cannot backdate it.
7. Download history from League before the database expires. The JSON file preserves a readable record. A recovery code and an active database are still required to resume play. Check Render for actual retention. A free PostgreSQL database needs an upgrade or migration before day 30 to continue through the Super Bowl.

## Existing leagues

An earlier waiting room keeps its chosen number as the limit. Its invited managers keep the same seat numbers. A stale page asking to fill empty seats must be refreshed. Drafts already underway retain all existing turns and teams, including automated teams from earlier releases. The database layout, invitations and recovery codes are unchanged.

## Verification and operations

Use Node 24 with the workspace dependencies installed. From the repository root run

```sh
npm ci --omit=dev
node --check rehearsal/live/app.mjs
node --test rehearsal/live/*.test.mjs
```

Set PUSH_TEST_DATABASE_URL only to an empty disposable PostgreSQL database to exercise the independent connection test. For service startup set DATABASE_URL to a dedicated Push database. The startup probe creates and removes its own test room. The database guard rejects the Classic database and unrelated tables. Never point this pilot at an existing product database.

```sh
node rehearsal/live/server.mjs
```

Use the Blueprint in this directory. Keep automatic deploys and Blueprint sync off. The public landing page allows league creation. Invite links and recovery codes are high-entropy credentials. Use nicknames, protect browser data and avoid capturing links or private codes in test logs. The pilot has a limit of 64 rooms. The free web service may need time to wake after inactivity.

- GET /healthz reports the release and a database read. It does not poll the sports provider.
- GET /api/status checks nflverse rosters and production plus ESPN schedule coverage. During Week 16 the probe measures matched real players from ESPN box scores. Confirm provider readiness, 32 clubs, 16 Week 17 games and the correct first kickoff before opening invitations.
- Live scores refresh from ESPN while the app is open. Provider responses are cached. Each new summary replaces the prior stat line. A delayed feed can show incomplete scores. Partial or unverified final data prevents posting. The server checks lineup locks on every edit.
- For a release check use separate browsers for two managers. Confirm guest access without a host invite control, take consecutive picks, reload with a saved seat, switch a starter, then check the same revision on a new server process. At narrow phone width check long names, a focused search field and lower roster controls. On desktop check the pick panel alongside the player pool.
- Treat the January transition as unverified until the final NFL seeds, schedule and postseason box scores have been observed. A previously verified pool can supply the second draft during a roster outage. The current postseason field still gates eligibility.
