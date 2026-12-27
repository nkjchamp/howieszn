# Season results

**Web rehearsal · Fictional data** · A completed [draft](19-season-draft.md) supplies each manager's starting teams or players. In the standalone preview, anyone testing the sample can change scores. In a multiplayer rehearsal, the commissioner records finals and signed-in members can follow their games. The hosted NFL pilot is unchanged.

[Bracket score entry](../validation/season-results/sg-host.png) · [Manager view after a transfer](../validation/season-results/sg-transfer.png) · [Football standings and roster](../validation/season-results/sg-table.png)

[Follow an advancing team](22-game-handoffs.md#follow-an-advancing-team) · [Review a Season Long archive](22-game-handoffs.md#review-a-league-archive)

## Try the first two games

Run `npm run preview:draft` and open `.local/Howie-SZN-Draft.html`. The 2027 seasons start with completed sample drafts. Choose **Bracket**. Keep **Spread** selected and try the presets. Read the projected result before selecting **Apply final**.

| Score with Cedar Heights favored by 6 | Team that advances | Who controls it in the next round |
| --- | --- | --- |
| 80–77 | Cedar Heights | Casey takes control from Lee. A three-point win falls short of six. |
| 83–77 | Cedar Heights | Lee keeps control. A win by exactly six is a push. |
| 74–81 | East play-in winner | Casey keeps the winning underdog. |

Choose **Win by 3 → Apply final**. Record the next pairing. Under **Schedule**, switch to the round of 32. Check that Casey controls Cedar Heights. **Draft recap** still shows Lee as the original manager. A later result can change the team's owner again.

Reload the standalone example to start over. Choose **Outright** before the first final and repeat 80–77. Lee keeps Cedar Heights. The first final locks the scoring choice in both versions. Pending pairings appear when both winners are known. The seeded draw has four regions, 64 slots and 63 games. Tied tournament scores require overtime. Every spread in this rehearsal has a fixed six-point home favorite.

## Try a football season

Open **Fall Football** for the [eight-round lineup rehearsal](23-three-games.md#season-long). For a quick draft as **Lee**, open **The Office League**. Choose **Tie → Apply final**. Both teams should have one tie and 105 points. Expand a team under **Standings** to see its three drafted players. Record a win in another week, then check that neither team lost players. Choose **Back to league** to switch games without resetting scores.

Fall Football has 12 managers, 14 weeks and 84 matchups. The Office League has four managers and 28 matchups. Teams rotate through their opponents before repeating. Odd-sized groups have byes. Standings order uses win percentage with half a win per tie, followed by points and original seat order. Quick draft scores use team totals. Full lineups use fictional player stats. Keepers, real league records and postseason rules are outside this rehearsal.

## Multiplayer checks

After all picks are complete, choose **My leagues → season → View matchups**. Use separate browser profiles for the commissioner, a returning football manager and a guest. Only the commissioner should see **Apply final**. Members can review results and rosters. A guest who joined just the bracket cannot read the football season. Removing a member ends read access without changing prior picks or results.

The [server](../../apps/server/src/season-draft.ts) saves each final in its own season's v8 draft snapshot with a command receipt in the same transaction. Draft snapshots made before score entry was introduced start with no results. [Group records](21-friend-groups.md) read the same finals. Replaying the same final cannot award a team twice. A different score for a settled game is rejected. Score correction and an official data feed need separate decisions before live use.

The [rules](../../packages/domain/src/rehearsalResults.ts) derive standings and next-round ownership from the original picks and finals. [Domain tests](../../packages/domain/test/rehearsalResults.test.ts) cover both paths to a champion, a full 14-week schedule and out-of-order games. [Integration tests](../../apps/server/test/platform.test.ts) cover overlapping game IDs across years, concurrent submissions, restart, removal and guest access on SQLite and PostgreSQL. The private sample and multiplayer builds share these rules. Only the multiplayer build persists scores across reloads.
