# League navigation

December 29, 2026 · [Repo C74](../../product/06-decisions.md#confirmed-product-requirements) · [Playoff Push guide](../../../rehearsal/live/README.md)

In every league, keep the same order for the same tasks. Leave out destinations that have no screen in a mode or phase. A draft can open directly to the available players while keeping League first in the row.

| League | Overview | Results | Your roster | Available pool | Configuration |
| --- | --- | --- | --- | --- | --- |
| [Playoff Push](league.png) | League | Standings | Team | Players | Settings |
| [Season Long](season-long.png) | League | Standings | Team | Players in draft | Settings in commissioner setup |
| [Fantasy Bracket](bracket.png) | League | Bracket | My teams | Teams in draft | Settings in commissioner setup |
| Classic playoffs | League | Matchups | Teams | Draft | Settings or Rules |

## Check each destination

1. Start at **My leagues**. In Playoff Push, open **League → Practice draft**. Visit the other tabs during an actual draft and return using the pick clock. Under **Standings**, switch between rankings and bracket. Both keep Standings selected.
2. Add a free agent under **Players**. Check [Team](team.png) for the new roster and the original pick history. Set a starter, then check League for the same change. On [desktop](desktop.png) the lineup and draft history sit side by side. At the cut check the keeper list. Switch between active [playoff teams](wild-card.png) and verify the roster follows the selection.
3. In Season Long, move between League, Standings and Team. Review a lineup and its reserves. During a draft, switch from Players to Team and back without losing a search or private queue.
4. In Fantasy Bracket, check the current owner of a team after a result. My teams follows ownership changes. The original assignment recap stays intact. Return from the bracket to a matchup and check for unsaved score edits.
5. In Classic, check the bracket under Matchups and rosters under Teams. Commissioners see Settings and managers see Rules. The native prototype omits the last destination.

## Verification

Tested locally with disposable accounts, simulated leagues and controlled NFL game states. Chromium checks covered 320, 390 and 1280 CSS pixels, including guest and commissioner access, draft navigation, posted results and playoff elimination. The native prototype passed type checking. A physical device check and live NFL scoring remain separate from these navigation tests.
