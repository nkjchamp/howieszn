# Phone sign-in for My leagues

The combined account home supports U.S. phone signup (Repo C58). It is off by default. Passwords, guest invitations, backup codes and the separate Classic sign-in stay available.

## Prepare the pilot

1. Create a dedicated [Twilio Verify service](https://console.twilio.com/) for Howie SZN. Select SMS, six digits and a ten-minute expiry. Restrict traffic to the United States and keep fraud protection on. Check the account's funding requirements, geographic permissions and spending controls before sending live texts. Trial accounts restrict recipients.
2. Create an API key for this service's Twilio account with permission to start and check verifications. Put the following values in private environment settings on the combined account web service. Never put secrets in chat, a client build or source control.

| Server variable | Value |
| --- | --- |
| `TWILIO_VERIFY_SERVICE_SID` | Verify service identifier beginning with VA |
| `TWILIO_API_KEY_SID` | API key identifier beginning with SK |
| `TWILIO_API_KEY_SECRET` | Matching API key secret |
| `HOWIESZN_PHONE_KEY` | Generate a unique, random 32-byte secret and store as 64 hexadecimal characters. Back it up separately and retain across deployments. |
| `HOWIESZN_PHONE_LOGIN` | Set to `true` only for an approved rollout with the other settings in place |

3. Deploy the reviewed version to the combined host. Enabling phone sign-in adds three tables in the account database under the platform transaction lock. A mismatched lookup key prevents startup to protect existing identities. Keep the same key when rotating Twilio credentials. The Playoff Push store has no phone records.
4. Check the root on a phone. An existing user should choose **Use a password → My account → Add phone sign-in**, then confirm the password and code. A new user can enter a number, verify it and choose a display name. Save a backup code under **My account**. Verify that signing in on desktop opens the same leagues. Confirm the actual delivery cost on Twilio before inviting more people.

## Limits and recovery

- The application reserves ten cents per outgoing request against a $10 allowance. A shared ledger blocks the 101st send in a rolling 32-day window. Failed attempts, resends and provider timeouts count. There is a 60-second cooldown, three sends per number per 15 minutes, 40 in ten minutes across the service and five code checks per request. [Twilio bills actual usage](https://www.twilio.com/en-us/verify/pricing), including possible carrier fees. The app cannot guarantee an invoice ceiling or control other senders.
- A phone number maps to a permanent account ID through a keyed lookup. Twilio receives the number for delivery. League members see display names. Phone verification grants no consent to contact matching, marketing, chat or automatic membership. Future social features should use account IDs and separate opt-in controls.
- To pause sends, disable the flag and restart with the same database. Existing sessions, passwords and backup codes remain valid. A signed-out phone-only user needs a saved backup code while SMS is unavailable. Changing or reclaiming a reassigned number is outside this pilot. Plan a verified number-change flow before a broad release.
- Run `node --test apps/server/test/phone-login.test.ts` for simulated-provider checks. Set `TEST_DATABASE_URL` to a disposable PostgreSQL instance for the two-writer and restart test. Never use a live league database for tests.
