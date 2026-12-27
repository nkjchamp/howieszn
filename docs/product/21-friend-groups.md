# My leagues and friend groups

**Web review branch** · [Repo C54 and C55](06-decisions.md#confirmed-product-requirements) clarify the hierarchy across games. The private NFL pilot stays on its existing release. All scores in the new group view are fictional rehearsal results.

[League directory on desktop](../validation/friend-groups/social-web.png) · [Two years on a phone](../validation/friend-groups/social-mobile.png) · [A spread transfer in a rivalry](../validation/friend-groups/social-rivalry.png)

## What the player sees

**My leagues** is the starting point. Each league plays one game mode and keeps its seasons. The season selector changes the year, participants, draft and results. A player can join two bracket leagues in the same year, a Season Long league and an existing playoff room. All appear in one list with a game filter. A pending turn brings its league to the front.

**Groups** lets friends compare records across leagues they play together. A group is optional. A commissioner can place a new league in one friend group or leave it standalone. Playing in a season never signs someone up for the group. Joining a group never occupies a seat, grants access to a private draft or transfers commissioner rights.

| Action | Result |
| --- | --- |
| New league | Choose one mode and a name. Fantasy Playoff Absorption opens the existing standalone NFL setup. Fantasy Bracket and Season Long offer year, capacity and an optional friend group. |
| New season on a league | Keep the same league and mode. Choose a year and capacity. The roster starts empty. A duplicate year is rejected. |
| Join group | A current participant confirms the name they will share. Other group members and the commissioner can see results against participating friends and bracket titles for past and future seasons in this group. |
| Open to friends | The commissioner lists a lobby for group members. A friend can choose **Join season** without asking for another link. Private links still work independently. |
| Leave group | Stop sharing future and past records in the group view. Keep all league memberships, picks and results. Refresh other open views to see the change. |

A season that fills up or starts drafting disappears from openings. A removed player needs a new invitation to rejoin that season. Removing the last active seat in a group also revokes group access. Manager access to other leagues stays intact.

## Try a rivalry in two minutes

Run `npm run preview:draft` and open `.local/Howie-SZN-Draft.html`. This solo example starts with seven seasons across four leagues. Choose **Reset rehearsal → Reset all games** to clear this tab’s sample progress.

1. As Lee, choose **See rivalries**. Casey leads 14–13 across two leagues. Compare **Fantasy Bracket** with **Season Long**. Select another friend or show older meetings. Check who won each tournament.
2. Return to **Leagues**. Choose **Bracket → Open East play-in → Away win → Apply play-in**. Casey keeps the play-in slot. Choose **Open matchup → Push → Apply final**. Cedar Heights wins 83–77. The six-point margin matches the spread, so Lee keeps the team. Go **Back to league → Groups**. The series is tied at 14 wins each.
3. Change Spring Invitational to 2025 and open the completed bracket. The 2027 result belongs to a separate season. The Office League and Winter Classic are standalone and contribute nothing to Fourth & Friends.
4. Switch to Morgan. This guest starts with only the 2027 bracket. Check the disclosure in **Groups → Join group**, then try the Summer Cup opening. The sample fills the last seat and drafts automatically. On the multiplayer branch the commissioner starts the draft.

## What counts

[Friend history](../../packages/domain/src/friendHistory.ts) replays [accepted finals](20-season-results.md) against the saved draft. A meeting counts only if both managers share with the group. An unfinished matchup, a bye and a manager playing both sides contribute zero meetings. In a bracket the manager who controls the advancing team gets the win. That can be the manager of the losing side against the spread. A championship counts when the bracket has a final owner who shares with the group. Season Long standings do not establish a playoff champion.

Each matchup contributes one win and loss or one tie to each participant. Totals describe encounters. A tournament can generate many more encounters than a football season. The mode filter lets players check that context. No fantasy points, currencies or competitive advantages carry across leagues. Without event timestamps the view orders by year, game calendar and round and avoids claims about consecutive wins.

## Implementation and checks

The stable league ID is the existing competition ID, or the original room ID for football. Season IDs scope seats, drafts and final scores. [Server permissions](../../apps/server/src/friends.ts) use signed-in accounts and a separate opaque ID per friend group. Matching display names never link accounts. The history response omits private queues and account identifiers. Shared league names, years, final scores and participating aliases appear to group members, including those who did not play that season.

Schema v9 adds separate tables for opted-in groups, participating friends and openings. Old storage groups stay private. No existing NFL room, link or draft is converted to a friend group. The [upgrade procedure](18-league-membership.md#validation-and-rollout) applies before any deployment.

- [API coverage](../../apps/server/test/platform.test.ts) includes SQLite and PostgreSQL v8 upgrades, simultaneous enrollment, removal, leaving and access boundaries. A saved draft, existing NFL and guest sessions and an outstanding invitation survive the upgrade.
- [History tests](../../packages/domain/test/friendHistory.test.ts) cover duplicate inputs, transfers, self-matchups and identities. [Directory tests](../../apps/web/test/leagueList.test.ts) cover repeated seasons, equal names, opt-out, the sample rivalry and standalone isolation.
- Chromium checks on the multiplayer app used separate 1280, 390 and 360 pixel profiles. A football manager returned for a second year without a new link, a guest opted in, a commissioner posted a transfer, the guest left the group and the original football seat still worked.

**Remaining work** · Attach an existing standalone league to a group with informed consent, connect verified NFL and imported results, test archive coverage and settle account recovery across independent football rooms. The current group view recomputes from complete rehearsal drafts on demand. Measure response size and latency before enabling large archives. The [game handoff review](22-game-handoffs.md) covers the integrated bracket and league archives. Imported results stay private to the commissioner.

## Power-ups and social play

[Repo C7 and C11](06-decisions.md#confirmed-product-requirements) include optional shops, power-ups and participation rewards in the vision. The commissioner chooses whether to use league points. The specific items and economics remain proposals.

A first experiment could invite friends to predict the winner of a rivalry before kickoff. Reveal the picks afterward and award a commemorative badge in the group. In leagues that explicitly enable rewards, try one capped league-point award for submitting a prediction on time. Compare repeat participation and perceived fairness against a league with rewards off. A busy chat or extra group memberships should never create a scoring advantage.

For a gameplay experiment, [bench insurance](02-league-rules-model.md#worked-example-bench-insurance) would let a manager designate an eligible backup in advance if a starter is declared inactive before kickoff. Validate status timing, deadlines, price, availability, refunds and an understandable result explanation before offering it. No shop, balance or power-up is active in this build.
