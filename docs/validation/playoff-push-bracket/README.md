# Playoff Push bracket and draft order

December 28, 2026 · [Repo C71](../../product/06-decisions.md#confirmed-product-requirements) · [Manager and commissioner guide](../../../rehearsal/live/README.md#bracket)

Open a Playoff Push league and choose **Standings → Bracket**. Switch back to [Rankings](rankings.png) for the qualifying table. Four sections feed the center. Tap a section, then a game. Pick another matchup or go back to the board. The table underneath the bracket lists each qualifier's draft priority, seed and team codes.

| Screen | Check |
| --- | --- |
| [Phone](projected.png) and [desktop](desktop.png) | Your teams stand out. Before the first game, numbered seeds fill the slots. As scores come in the same standings drive both screens. |
| [Section](section.png) | Each section opens its three games. Future opponents stay open until a winner is posted. |
| [Custom order](order.png) and [projected picks](projected-order.png) | In the example, third place drafts first. First place keeps seed 1. Commissioners outside the projected cut still control the draft. |
| [Posted result](result.png) and [completed field](champion.png) | Inspect points, the winning side and the players it absorbed. Earlier scores survive later rounds. |

## Local evidence

- Checked Classic draw and team labels for 2, 4, 8 and 16 qualifiers. Exercised points, head-to-head standings, ties, byes, missing data, live updates and a complete synthetic postseason. Checked older saves, a smaller cut, illegal orders, permission checks, keeper assignments and resets.
- In Chromium at 320, 390 and 1280 pixels, opened projection, cut, draft, live and completed brackets. Changed the standings with a section open, posted a round with a game open, checked Back, and revisited earlier results. Also checked larger text and large leagues.
- Set standings, reverse standings and custom order in the lobby, during qualification and at the cut. Before qualification the rule follows finishing positions. After the cut the commissioner can reorder actual finalists. The final playoff tiebreaker uses draft priority after tied points and equal numbers of advancing NFL starters.
- Used the combined local host with a simulated feed, disposable accounts and an invited guest. Saved reverse priority on a 390 px screen, finished the opening draft, then signed in on a clean 1280 px browser and saved standings order. The original browser and both other managers saw the change. Only the commissioner could edit it.
- Typecheck, production build, 780 main tests with disposable PostgreSQL and SQLite, one hosted build test and 11 earlier Push tests passed. The disposable databases had no remaining test schemas, rooms or seats.

These screenshots use synthetic leagues. Real phone gestures and live postseason feed timing remain field checks. No hosted league data is needed to reproduce these tests.
