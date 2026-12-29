# Playoff Push commissioner setup

**December 27, 2026 · Review branch** · [Repo C56, C57, C59 and C62](../../product/06-decisions.md#confirmed-product-requirements) · [Operating notes](../../../rehearsal/live/README.md)

Create a league before deciding the rules. Both setup screens can be skipped or revisited from League or Settings until the opening draft or kickoff. A guest can see the saved rules and rosters. Only the commissioner can change them.

| Task | Phone | Desktop |
| --- | --- | --- |
| Enter the league name and choose the start week | [Create](390-create.png) | [Create](1280-create.png) |
| Choose the manager limit, cut, ranking, order and playoff draft format | [Settings](390-settings.png) | [Settings](1280-settings.png) |
| Set positions and check the total | [Regular season](390-roster.png) | [Regular season](1280-roster.png) |
| Check keeper capacity and the number of new picks | [Playoffs](390-playoff.png) | [Playoffs](1280-playoff.png) |
| Hide players on eliminated NFL teams for your seat | [Opening draft](390-filtered.png) | [Opening draft](1280-filtered.png) |
| Check that suggested starters fit the saved slots | [Lineup](390-lineup.png) | [Lineup](1280-lineup.png) |

## What was checked

- Chromium at 320, 390 and 1280 CSS pixels, using separate commissioner and guest sessions against the local HTTP service. The walkthrough saved both screens, reopened each, joined from a second session, drafted with the personal filter and checked the resulting lineup. It checked for horizontal overflow and controls extending off screen. Images use fictional names, a 512-player fixture and two example eliminations. No invitations or recovery codes are shown.
- The 48 NFL pilot tests include legacy saves, commissioner access, simultaneous joins, stale writes, valid and invalid rosters, both playoff draft formats, keeper constraints, standings outages, private filters, kickoff completion and a disposable PostgreSQL 18 recovery test. The separate 11 simulated Push tests passed as well.
- An independent practice build uses a December 27 snapshot with 510 players, 32 clubs and 14 explicit eliminations. A scripted three-manager rehearsal saved distinct rosters, completed 24 picks with the filter on and reopened the lineup. Practice data is confined to the browser tab. The managed preview relay timed out, so the hosted walkthrough still needs a device check.

## Boundaries

The pilot supports QB, RB, WR and TE, plus Flex, Superflex and bench spots. The [combined account flow](../primary-home/README.md) also supports optional K, DEF and K/DEF Flex slots under Repo C65. Each roster needs at least one starter. The editor checks roster totals against the pool, joined managers and space for all keepers. The actual NFL playoff field can still leave an unavailable starter, for example when a keeper misses the playoffs. Open slots score zero.

This review does not change the Week 17 service, its database or the Classic playoff game. A physical iPhone, live January seeding and final playoff scores remain unverified.
