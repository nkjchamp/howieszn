# One account across three games

See the [current product walkthrough](../primary-home/README.md) for the consolidated entry and screenshots.
You can now open the same league list in two browsers and switch games without rejoining. These screens use fictional names, disposable databases and a simulated NFL feed. The hosted football and Playoff Push services have separate release schedules.

[Phone sign-in](welcome-phone.jpg) · [Desktop sign-in](welcome-desktop.jpg) · [Desktop leagues](directory-desktop.jpg)

![The phone home lists one Fantasy Bracket, one Season Long and one Playoff Push league](directory-phone.jpg)

## Try two devices

1. At the combined host’s root, choose **Create account**. Use a unique password. An existing guest can choose the same action from My leagues to keep their verified memberships.
2. Select **New league** and choose a mode. Bracket and Season Long automatically seat the creator and give them commissioner tools for their own league. The commissioner can add seasons. A friend can join the invited season without joining a group.
3. For Push, check the username shown on the new seat. Both creation and accepting an invitation save to the signed-in account automatically. For an existing seat, choose **My account → Link Playoff Push** and select the seat saved on that browser. On a different browser or host, enter the private recovery code from the original seat. An invitation lets someone join, but cannot prove ownership of an existing seat.
4. On a second device, sign in with the same username and password. Open a league from the list. In an open Playoff Push lobby, the commissioner can [copy the invitation](../primary-home/README.md#commissioner-access-on-another-device) on either device. Choose your username to save a backup code or sign out on just that device.
5. Sign in as someone else to verify their list is separate. A copied league URL cannot grant access to the first account’s linked seat.

## What was verified

- [Browser walkthrough and test suites](https://github.com/nkjchamp/howieszn/actions/runs/52170010190) used separate Chromium profiles at 320, 390 and 1280 CSS pixels. A phone created leagues, generated a bracket invitation and linked an existing Push seat. A clean desktop opened it with no local seat credential. A separate account could not open it. A service restart preserved the memberships and the signed-out browser stayed signed out.
- The walkthrough also checked linking during creation, accepting a previous-format Push invitation and linking the joining manager to the right account. It ran against two disposable PostgreSQL databases. The [repeatable access tests](../../../apps/server/test/account-home.test.ts) cover duplicates, ownership, two seasons, recovery, sign-out during linking and an unavailable Push store.
- [Sign-in tests](../../../apps/server/test/member-login.test.ts) cover registration, wrong credentials, guest conversion, expiry and concurrent sessions. Upgrading invalidates the guest session and code. A backup code restores access once and ends other sessions. Protect your password and recovery codes separately.
- 400 tests passed across the server, web app, Push and hosted startup. With synthetic data, SQLite and PostgreSQL 18 both ran the earlier football app, upgraded and reopened the saved game, then reconnected on a separate restore. The Postgres rehearsal verified the original football data and event sequence after upgrading from schema 6 to 12.

## Deployment boundaries

Use Node 24, `npm ci --include=dev`, `npm run build` and `npm run preview`. Set the HTTPS `PREVIEW_ORIGIN` or use the Render external origin. Set a private random `PREVIEW_PASSWORD` of at least 32 bytes for the existing protected football entry. Do not share this password with managers. Each person creates their own login. Keep all connection strings and credentials in the host’s secret settings.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | Platform PostgreSQL database. The account host adds schema version 12. Never point it at the Push database. |
| `PUSH_DATABASE_URL` | Dedicated Playoff Push PostgreSQL database. Setting it enables the combined home, game adapter and signed-in links. Omitting it preserves the protected football entry point. |
| `/healthz` and `/push/api/status` | Check platform availability and Push provider readiness separately. |
| `/push?create=1` and `/push` | New league setup and device recovery. The earlier `/?create=1` link redirects to setup. Old invitation fragments also reach the join flow. |

Keep the original host when switching the pilot to preserve browser-local access. A separate origin needs the existing recovery code. Check [the upgrade and rollback drill](../../deployment/rollout.md) before any football database upgrade. Verify the hosted target separately before releasing it to managers.

## Remaining limits

- Existing Classic football accounts keep their own sign-in and verified memberships. Independent accounts are not automatically merged. Personal accounts cover Playoff Push, Fantasy Bracket and Season Long.
- Newly linked sessions use the account immediately. Signing out leaves previously saved independent guest or legacy recovery codes intact. Use a trusted browser for those seats. To avoid losing access, unlinking requires a working recovery code for that exact seat. Keep account-only leagues linked.
- Bracket and Season Long still use sample game data. A Push account link cannot preserve a league beyond the lifetime of its dedicated database. Plan storage for the entire postseason.
