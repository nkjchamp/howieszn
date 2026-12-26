# Bracket Takeover

Managers start with equal shares of a real tournament bracket. The winner of each game moves on. In spread mode, the manager whose team covers takes that winner into the next round, even if the covering team lost. The manager who controls the champion after the final wins the season.

This is the product specification for a new game in Howieszn. The [current preview](13-build-status-and-decisions.md) covers playoff roster absorption. Requirements below are confirmed unless marked proposed or open.

## Start a season

Anyone can sign up, create a league, and privately invite friends on mobile and desktop web. Start a competition with friends from an existing league or start a standalone competition with its own league. Keep participants, rules, and records independent. See the [league model](02-league-rules-model.md).

The commissioner chooses **draft** or **random assignment** independently of **spread** or **outright** scoring. Each bracket slot gets one owner. The number of managers must divide the field evenly. With 64 slots, 4, 8, 16, 32, or 64 managers get 16, 8, 4, 2, or 1 team each. A proposed minimum of two managers would also allow a two-person game with 32 teams apiece.

**2027 men's basketball tournament**

The [published schedule](14-sports-data-evaluation.md) includes 76 teams. Twelve opening games reduce 24 teams to 12 winners who join the 52 direct entrants.

| Milestone | What managers own |
| --- | --- |
| Selection Sunday, March 14 | Draft or randomly distribute the 64 Round of 64 slots. The field contains 52 known teams and 12 slots representing the winners of opening games. |
| March 16–17 | Each opening winner fills its slot automatically. A drafted slot keeps its manager. An available slot stays available. These games award no fantasy wins or takeovers. |
| Before the first Round of 64 game on March 18 | Lock the initial assignments. Each season needs a complete, equally divided field to start. |
| Round of 64 through the April 5 final | Follow the actual bracket for 63 scored games across six rounds. No redraft occurs. |

## Settle a game

Live scores and lines update automatically. In **spread** mode, every league uses the same consensus point spread for a game, locked just before scheduled tipoff. Add the underdog's points to its final score and compare that total with the favorite's actual score. Use the official final including overtime. The higher adjusted score wins the fantasy matchup. A tie after the adjustment is a push, so the outright winner's manager advances. In **outright** mode, the actual winner's manager always advances, regardless of the spread.

For example, Alex owns A at −5 and Sam owns B at +5. Compare A's winning margin with five points.

| Final score A–B | Spread outcome | Spread mode | Outright mode |
| --- | --- | --- | --- |
| 78–70 | A wins and covers | Alex keeps A | Alex keeps A |
| 73–70 | B covers in a loss | Sam takes A from Alex | Alex keeps A |
| 75–70 | Push | Alex keeps A | Alex keeps A |
| 68–70 | B wins and covers | Sam keeps B | Sam keeps B |

Only the actual winner survives. At 73–70 in spread mode, Sam takes A into its next scheduled matchup. If that score occurs in the final, Sam wins the season with A. A manager with several teams remains in contention until the last one is gone. If only one manager remains, that manager clinches the league. Continue recording real games through the championship. When one manager owns both opponents, that manager keeps the winner and loses one team.

Record each game's owners at tipoff, locked line where applicable, final score, outcome, and resulting owner so later transfers leave earlier results understandable.

## Drafts in both games

Bracket managers pick whole teams or unresolved slots. In [playoff roster absorption](07-playoff-absorption.md), managers select eligible players for the designated fantasy team or configured pool. All three draft options apply to both games on mobile and desktop.

| Option | Commissioner and manager behavior |
| --- | --- |
| Timed | Each pick has a countdown. On expiry the system makes an eligible pick for the current turn. A commissioner can pause and resume the clock. |
| Slow | Choose configurable hours per pick, optionally pausing the countdown overnight while still accepting picks, or allow untimed turns with reminders. Both have a final cutoff. |
| Offline | The commissioner enters final rosters directly or records individual picks in order. Validate assignments before publishing. Preserve direct rosters without inventing pick history. |

Notify the next manager when their turn begins. In a slow draft, send reminders before the clock or final cutoff expires. Require a full set of accepted seats before allocating teams.

The commissioner can finish an online draft manually or auto-pick the remainder at any time before lock. Show a confirmation and record who initiated a manual pick or early completion. By default, automatically complete an unfinished online draft at lock. If the commissioner chooses manual completion and the draft remains incomplete, the season does not start.

**Proposed defaults.** Randomize the initial draft order and reverse it each round (snake). Use 60 seconds per timed pick. For automatic picks, take the first available eligible queue choice. If none qualifies, take the best remaining seed in Bracket Takeover or highest-ranked eligible player in football. Require offline publication by the same final deadline. Leave prize payments outside the initial game.

## Acceptance and open decisions

- Exercise all four assignment and scoring combinations. With 32 managers, verify two slots each, reject duplicate ownership and uneven fields, and resolve all 12 opening slots exactly once.
- Replay the table through a later takeover and the final. Verify a shared locked line across leagues, one survivor per game, no duplicate transfers on repeated finals, and one champion.
- Test all three draft options in both games. Race a pick against expiry, reconnect after a pause, submit during quiet hours, and reach the cutoff under each completion policy. Verify one accepted outcome per turn.
- Reject duplicate or missing bracket teams and illegal football rosters before offline publication. Respect football's allowed empty slots and player eligibility. Check both offline entry methods produce the same ownership for equivalent selections.

**Proposed safeguard.** If a required line or result is missing or disputed, hold the affected matchup for review. Preserve published ownership while reviewing corrections and record the resolution. Outright games can settle without a line.

**Open decisions** include the exact line-lock offset, handling rescheduled starts, fallback rules for missing lines, and corrections after advancement. See [sports data](14-sports-data-evaluation.md). Future NFL and World Cup knockout formats need explicit rules for byes, reseeding, extra time, and shootouts where applicable.
