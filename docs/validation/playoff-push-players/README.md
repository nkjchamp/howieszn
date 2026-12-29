# Practice drafts and Players in Playoff Push

December 29, 2026 · Repo C72–C73 · [League guide](../../../rehearsal/live/README.md#practice-drafts)

## Follow a manager

The screenshots use a fictional league, simulated NFL data and a custom $150 budget. A new league defaults to $100. Start from **My leagues** on the combined host.

| Goal | What to check |
| --- | --- |
| Try a draft alone | In the [lobby](lobby.png), open [Practice draft](practice.png). Make a pick, undo it and finish with simulated opponents. Return to the unchanged lobby. |
| Choose pickup rules | In [Waiver settings](waivers.png), change the budget, review when claims clear and save. Reopen the league in a clean session to check the saved rules. |
| Find a free agent | After the opening draft, [browse Players](players.png). Review the [incoming player and outgoing drop](free-add.png). Check the updated roster and the original draft record. |
| Compete for the drop | Two other managers bid $17 and [$24](claim24.png). Check each manager's private claims, refresh and confirm that the commissioner sees neither bid. |
| Review the outcome | The [winner](awarded.png) has $126 left. The [other manager](lost.png) keeps $150. Check [desktop activity](desktop.png) for the completed move. Only its author sees a failed bid. |

## Coverage and follow-up

- Rehearsed the combined account flow locally, including a second browser, invitations, the draft, a free agent and competing claims. Used a controlled clock to move through processing. Browser checks covered narrow and wide layouts, filter and form state, long names, enlarged text and private results.
- Ran the rules, UI, combined host and database tests with a disposable PostgreSQL 18 instance. Covered simultaneous workers, restart, stale schedules, kickoff locks, old rooms, budget limits, claim priority, private exports, posted scores, Week 18 keepers and the playoff draft. Compared practice with the draft engine for snake and linear order, pooled and team-specific rosters.
- Check iPhone Safari and a real NFL waiver cycle with friends. At 320 px with enlarged text, a native select can shorten its closed label. Open it to read the full choice. A provider outage can delay a run. A pickup that would change a locked lineup must fail.
- [Shared acquisition settings](../../../packages/domain/src/acquisition.mjs) define the defaults and validation for football. Playoff Push handles its own kickoff, cut and keeper rules. Season Long still needs its season calendar and in-game acquisition flow connected. Custom day-by-day schedules and weekly resets to inverse standings are outside this release.

## References

[Yahoo waiver systems](https://help.yahoo.com/kb/SLN6427.html) and [claim management](https://help.yahoo.com/kb/SLN36753.html) informed the modes and editable claim list. [Sleeper bidding](https://support.sleeper.com/en/articles/1876040-how-does-faab-bidding-work) and [game waivers](https://support.sleeper.com/en/articles/3242468-after-game-waivers-custom-daily-waivers) informed the blind budget, tie priority and post-kickoff windows. Howie SZN applies its own regular-season cutoff.
