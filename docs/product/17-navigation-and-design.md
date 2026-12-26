# One league across seasons

[Open the interactive study](../prototypes/league-home/index.html) · [Product brief](01-product-brief.md) · [Game rules](16-bracket-takeover.md) · [Release checks](05-pilot-backlog.md)

The question on league home is “What’s happening with my friends?” Inside a game it becomes “What do I need to do, and what happens next?” Keep the group visible as the manager moves between those two views.

Open the study locally from its folder to explore Fourth & Friends as Jordan. It uses fictional scores, sends no invitations and resets on reload. It covers one league home, two ways to start a bracket, a 64-team [full bracket](../prototypes/league-home/index.html#bracket), a result simulator, activity and prior seasons. The full navigation, actual drafts and server behavior below are design requirements.

## Where things live

| Level | Primary destinations | What carries forward |
| --- | --- | --- |
| Account | My leagues, invitations, profile | Identity and sign-in. Lead with upcoming turns and deadlines across accessible games. |
| League | League home, activity, history, members | The group and its record. Show active games first, then recent results and a way to start another game. Filter each item by access. |
| Competition | Current season, previous seasons, new season | The game the group plays. “March Madness” can recur each year under the same Bracket Takeover competition. |
| Season | Setup and rules, draft or assignments, play, results | The specific field, participants, decisions and outcomes. Preserve these when another season begins. |

Use **New game** on league home and **Start another season** from an archive. Both open setup with the current group selected. The latter also selects the existing competition. From My leagues, a first-time commissioner can start with a game and name a new league in the same flow. No separate community setup is required.

Show the group, game and year together on links, confirmations and history. A deep link opens the correct season after sign-in and a permission check. When switching contexts, retain a return path and restore the prior selection. Never carry an open pick, editable lineup or unpublished rules into another game.

### Example paths

- Jordan opens Fourth & Friends → History → Fantasy Playoffs 2027 → Start a bracket with this group. Jordan selects Alex, Sam and Casey. Four managers means 16 slots apiece. A guest can fill a seat in place of a returning member without gaining access to football history.
- A first-time commissioner chooses Bracket Takeover → Start a new league → names the group → selects eight managers. Each will get eight slots. No membership from another league is suggested on that path.
- After elimination, Sam can still follow accessible results, the ownership trail and the championship. The season ends with its champion, a link to results and a commissioner action to organize another game.

## Commissioner flow

Follow the existing [setup order](08-commissioner-setup-walkthrough.md). Change the questions to fit the selected game. The compact study combines several steps for review.

| Step | Bracket Takeover |
| --- | --- |
| Set Up | Choose the group and tournament. Keep the competition name separate from the league name. |
| Rosters & Draft | Choose a draft or random assignment. Show draft styles only when drafting. |
| Managers | Show equal shares as the count changes. Distinguish invited, accepted and open seats. Require each returning manager to accept. |
| Timing | Show the final lock in local time with its zone. For slow drafts show estimated time remaining, overnight pauses and the completion policy. Offline entry shows the publication deadline. |
| Scoring & Ties | Choose spread or outright. Reveal the shared line and push rule only for spread. |
| See a round | Compare a winning cover, a losing cover, a push and an upset. Changing the example never alters a settled game. |
| Review | Show actual recipients, shares, draft commitments, deadline and rules together. Publishing and sending invitations are explicit actions. |

An incomplete league needs a clear reason and a next action. Show who has yet to accept before allocation. Show exactly which picks will be made automatically and when. Confirm a commissioner’s decision to auto-pick the remainder, preserve every accepted pick and attribute the intervention in activity. An offline roster import shows final ownership without fabricating a draft order.

## Play changes with the game

Keep a single primary action tied to the current phase. In the lobby show **Accept invitation** or **Invite managers**. In the draft show the assigned pick. During play lead with the relevant matchup. After the final, preserve the season as a readable record.

| Game | Desktop emphasis | Mobile emphasis | Result explanation |
| --- | --- | --- | --- |
| Fantasy Football | Lineup, transactions, matchup comparisons | Next lock, eligible actions and current score | Base stats, bonuses, rule version and corrections |
| Fantasy Playoffs | Roster, playoff path and eligibility | Team switcher, next lineup and inherited players | Who advanced and which players moved, including reserve scope |
| Bracket Takeover | Interactive bracket with the selected game beside it | My teams, opponent, score, ownership projection and next game | Locked line, final margin, covering manager and new owner |

**Draft hierarchy.** Carry forward the [reviewed draft room](15-draft-room-hierarchy.md). On desktop keep the turn, search results, selected asset, confirmation action and private queue visible. Replace position filters with region and seed. Put the full board behind a control that preserves search and scroll. On mobile use Teams, Queue, My picks and Board with the current turn above them. Use a detail sheet with the destination in the action. Preserve the distinction between inspecting one roster and picking for another.

**Game day.** Give each manager a list of owned teams. A row answers who they face, how the matchup stands and who would advance now. Choose a row to focus its path in the bracket. Allow a round-by-round list as an alternative to panning the bracket. Show the incoming owner's name at the next slot only after settlement. If a feed stalls, show the last confirmed score and time. Hold the affected transfer for review.

**Full bracket.** Bracket Takeover uses the Fantasy Playoffs layout with four mirrored regions around the Final Four. Keep all 64 starting slots visible in the overview, even on a phone. Tap a region or the Final Four to zoom in, then choose **Full bracket** to zoom out. Switch between **Teams** and **Managers**, or search for one manager to highlight their teams across rounds. Tap a score to see who advanced, who kept or took control and why.

**A result worth sharing.** With Duke −6 winning 80–77, Jordan's Michigan +6 covers. Before settlement, show “If this holds, you take Duke.” After settlement, show “You took Duke from Alex.” Activity opens that exact result. Record both original owners and the transfer even if Duke changes hands again. Link any correction and its reason. Keep reactions, conversation and optional league rewards separate from official results.

## Design system contract

Build on [shared tokens](../../packages/tokens/src/index.ts) and [web variables](../../packages/tokens/src/web.css). The study mirrors them inline for offline viewing. The production clients should consume shared values directly. Selecting a component library remains open.

| Pattern | Requirements |
| --- | --- |
| Navigation and hierarchy | Use the familiar wordmark, paper background, ink headings, quiet surfaces and green primary actions. Give the active destination both a label and a visible state. Reserve sport artwork for orientation. |
| Controls and feedback | Reuse inputs, selectors, queue rows, confirmations and status labels. Hide inapplicable controls. Pair color with text. Distinguish provisional, pending, accepted, stale, rejected, locked and corrected states. |
| Game-specific pieces | Extend the common team row with region, seed, opening-slot label, owner and optional line. Separate the real score from the projected owner. A transfer is a dated event with a source and destination. |
| Accessibility | Support keyboard selection and reordering, focus return, readable contrast, reduced motion, large text and touch targets of at least 44 CSS pixels for primary controls. Announce meaningful changes without interrupting research or rereading every score. |
| Recovery | Reconcile the existing action after reconnect, including when a phone resumes. Preserve filters and unsubmitted form values. A stale turn must never submit against a new owner or destination. |

## What to validate

In the study, try New game with four returning participants including Jordan. Switch to two managers, resolve the oversubscription and inspect the updated shares. Try a fresh group, both slow variants, both offline paths and random assignment. Review a manual deadline and go back without losing selections. In **See who advances**, compare 80–77 with 80–74, then change to outright. Open the transfer from both home and activity.

For the connected product, observe whether a commissioner can explain exactly who joins which competition before publication. Test a competition-only guest following a restricted history link, a manager switching between two active drafts, and a returning user after elimination. Check laptop, keyboard, mobile web, assistive technology and real device recovery separately. Track repeat play using the [brief's measures](01-product-brief.md#success-and-evidence).
