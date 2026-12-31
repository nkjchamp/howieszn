# League navigation

December 31, 2026 · [Repo C74 and C77](../../product/06-decisions.md#confirmed-product-requirements) · [Playoff Push guide](../../../rehearsal/live/README.md)

Keep league activity and results together before the roster, player pool and settings. Leave out destinations that have no screen in a mode or phase. A draft can open directly to the available players while keeping League first in the row.

| League | Overview | Results | Your roster | Available pool | Configuration |
| --- | --- | --- | --- | --- | --- |
| [Playoff Push](league.png) | League → Overview | League → [Standings](standings.png) or [Bracket](projected.png) | Team | Players | [Settings](settings.png) |
| [Season Long](season-long.png) | League | Standings | Team | Players in draft | Settings in commissioner setup |
| [Fantasy Bracket](bracket.png) | League | Bracket | My teams | Teams in draft | Settings in commissioner setup |
| Classic playoffs | League | Matchups | Teams | Draft | Settings or Rules |

## Check each destination

### Playoff Push

1. Open a league from **My leagues**. Join through an invitation in a second browser. Confirm the new name appears under **League → Overview → Managers**. Check in and watch Joined change to Ready. In a large league, expand the list after the sixth manager.
2. As commissioner, open **Settings → Manage league**. Save and cancel each editor. Both should return to Settings. Sign in as a regular manager and verify the controls are hidden.
3. During each draft, switch between **Overview**, **Standings** and **Bracket**. League stays selected. Visit the other tabs and return using the pick clock.
4. Add a free agent under **Players**. Check [Team](team.png) for the new roster and the original pick history. Set a starter, then check League for the same change. On [desktop](desktop.png) the lineup and draft history sit side by side.
5. At the cut, verify eliminated managers still appear in Managers and only qualifiers can check in for the playoff draft. Switch between active [playoff teams](wild-card.png) and verify the roster follows the selection.

### Other modes

1. In Season Long, move between League, Standings and Team. Review a lineup and its reserves. During a draft, switch from Players to Team and back without losing a search or private queue.
2. In Fantasy Bracket, check the current owner of a team after a result. My teams follows ownership changes. The original assignment recap stays intact. Return from the bracket to a matchup and check for unsaved score edits.
3. In Classic, check the bracket under Matchups and rosters under Teams. Commissioners see Settings and managers see Rules. The native prototype omits the last destination.

## Verification

The December 31 Playoff Push checks covered the four main tabs and the League views from lobby to championship. The earlier Team and postseason screenshots show the previous top row. Tested locally with disposable accounts, simulated leagues and controlled NFL game states. Chromium checks covered 320, 390 and 1280 CSS pixels, including guest and commissioner access, draft navigation, posted results and playoff elimination. The native prototype passed type checking. A physical device check and live NFL scoring remain separate from these navigation tests.
