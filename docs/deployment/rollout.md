# Football upgrade and recovery drill

**Account home · Schema 12** · The evidence below describes the earlier v11 candidate. Use the [account home checks](../validation/account-home/README.md) for the new web host. The platform database contains the credentials, sessions and membership links. Playoff Push retains its own dedicated database. Run this drill against disposable copies of the football data before any change to the hosted football service. A successful synthetic drill cannot establish the recoverability of a live backup.

**Decision for the Web review branch · December 27, 2026** · Keep the football pilot on 2026-12-23.4 until the target backup, manager checks and a safe release window are verified. The private three-game rehearsal is an independent static example. It cannot transfer its games or results to Render.

| Check | Evidence | Status |
| --- | --- | --- |
| Current application | Public health returned `6eaaa9bc548b` with Week 16 available. The protected branch at `3dbeac6` differs only in documentation and agent instructions. | Live release unchanged |
| Candidate | [50d370b](https://github.com/nkjchamp/howieszn/commit/50d370b) with database version 11 | Review only |
| Continuity | A manager retried accepted commands, recovered the same football, bracket and Season Long seats with one backup code and completed a paused draft. A bracket guest received no private football data. | Passed on synthetic SQLite and PostgreSQL |
| Scoring | A 128-pick league kept its starters and changed from 18.00 to 22.00 points on the next simulated feed update after reconnecting. Restored v6 reproduced the result. | Passed with synthetic stats |
| Backup | Synthetic PostgreSQL 18 custom and directory dumps from v6 were restored separately for upgrade and rollback. Old code refused v11. The original application opened the separate v6 restore. Partial migration history and malformed input were rejected. | Passed with disposable databases |
| Web access | Fifteen public directory assets loaded and 34 football entry routes retained their sign-in gate. The signed-out directory contained no private rooms. | Passed on a local build |
| Target data and devices | Verify a recent Render backup, the exact last backup before cutover, the existing operator account and returning managers on their devices. | Outstanding |

## Repeat without live credentials

Use Node 24, installed workspace dependencies, Git history containing the [live application](https://github.com/nkjchamp/howieszn/commit/6eaaa9bc548bb3ae5eb2c1416d82811fbbaa1759), `tar` and the PostgreSQL 18 tools `initdb`, `pg_ctl`, `pg_dump` and `pg_restore` on PATH. Run as an unprivileged user with loopback access.

```sh
npm run check:rollout
```

The [web check](../../scripts/hosted-build.test.mjs) rebuilds the candidate via the npm command and tests the real access gate. The [continuity check](../../scripts/check-football-continuity.mjs) loads the previous server and domain from the pinned Git commit, using the checkout's unchanged third-party dependencies. It simulates the same interrupted game on both versions, with no real NFL calls. The [PostgreSQL check](../../scripts/check-postgres-rollout.mjs) uses its own temporary password-protected loopback cluster, non-superuser application role and separate databases. No connection URL is needed. Run the normal [full suite](../../README.md#validation) separately on disposable data.

## Verify a trusted backup

1. Keep the database private. From an authorized private environment, confirm the current service, database, schema and backup timestamp. Check that the host has a restorable recovery point. Confirm resources and cost before provisioning anything.
2. Use a trusted PostgreSQL 18 custom dump of the application's `howieszn` schema at version 6, or a [Render logical export](https://render.com/docs/postgresql-backups#logical-backups). For a Render export, unpack the trusted `.dir.tar.gz` in a private directory outside the checkout. Select the database folder containing `toc.dat` under the export timestamp. The drill restores only `howieszn` from that folder. A separate hosted database is unnecessary for this offline check. Keep the dump and any credentials out of chat, source control and issue trackers.
3. Compare the [read-only inventory](../../scripts/football-inventory.sql) from the same source snapshot with the restored counts. With writes in progress these can change, so take the final inventory and backup with all writers stopped. A matching count alone cannot prove a backup is current.
4. In an isolated trusted environment, with the dump outside the checkout, run the matching command below. Keep sufficient private storage for three restores. Only use an archive produced by a trusted operator. PostgreSQL archives can execute SQL during restore.

```sh
# Render directory export
node scripts/check-postgres-rollout.mjs --archive /private/path/to/timestamp/howieszn_preview

# Custom dump with data from pg_dump --format=custom --schema=howieszn
node scripts/check-postgres-rollout.mjs --archive /private/path/to/trusted-v6.dump
```

This path starts no web service, game clock or NFL feed. It requires a complete version history and checks the v6 tables, league IDs and revisions, event sequence, receipts, invitations, sessions and manager access. It compares the saved rows after migration and another startup. New accounts, competitions and friend groups must remain empty, and no old manager may be silently linked. It then verifies that v6 refuses the upgraded copy and reopens another original restore. Only counts and the migration list are printed. Treat a failed or interrupted run as incomplete. Verify temporary cluster shutdown and cleanup under `.local` before discarding the workspace. Retain the actual recovery point separately.

## Release window and fallback

- Keep one instance. Preserve the hostname, origin, credentials and existing invitation signing configuration. Check for active games, pending drafts, upcoming deadlines and corrections. Avoid active competition windows. Test a separate manager session and backup recovery on disposable seats before the switch. Replacing a seat is not ordinary account recovery and can detach other game memberships.
- Arrange a maintenance window. Stop old writers including background updates, clocks and existing WebSocket traffic. Blocking new browser traffic alone leaves background writes running. The schema check happens at startup. Verify all old processes stopped and take the final backup before allowing the new binary to connect. Follow the [hosted release process](hosted-preview.md) for the reviewed release label, notes and protected branch. A normal rolling deploy can overlap old and new writers.
- Before reopening, check the expected health commit, the original manager URL, current lineup and score, an existing session, authorized sign-in, an invitation in a disposable league, private queues, retry behavior and two-browser reconnect. Confirm signed-out routes reveal no private data. Avoid rotating real credentials or redeeming a manager's one-use link for testing.
- If checks fail before new writes, stop the candidate, restore the final backup into an isolated compatible database and verify the old release against it before switching traffic. An older binary cannot reopen the upgraded v12 schema. If **any** new writes occurred, including feed or clock events, preserve both copies and reconcile changes or use a compatible forward fix before reopening. A pre-upgrade snapshot alone loses later results.

See [Repo C52–C55](../product/06-decisions.md) and [manager access and recovery](../product/18-league-membership.md#access-and-recovery).
