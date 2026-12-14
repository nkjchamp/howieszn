# Draft room: information hierarchy revision

Implemented in the React web client after the user's review of the hosted foundation. The feedback was that core drafting worked, while the data hierarchy and page structure needed substantial improvement. This revision covers desktop and responsive mobile web. The [earlier HTML study](09-draft-room-walkthrough.md) remains a separate historical prototype.

## Lobby and draft order

The lobby lists each manager’s first-round seats, with the viewer’s seats highlighted. Expand **All 16 teams by seat** to see individual teams. Commissioners can [edit the order](13-build-status-and-decisions.md#custom-draft-order) until the draft starts. The draft board labels each column with the saved seat and team. Even rounds run from seat 16 back to seat 1. The roster and queue open on the viewer’s earliest team in the saved order. A manual team selection stays in place as the draft advances.

## Personal pick schedule

**My picks** groups all six rounds by team and pick number. The summary shows the next overall pick and how many picks precede it. Expanding the list brings the next turn into view, marks consecutive picks and shows previously selected players and passes. Each reversal uses the saved order. A team's number stays the same when its seat moves.

## Primary workspace

The current turn, player choice, and pick action take priority. A compact header identifies the league, draft state, fixed picking team, round, and pick. Commissioner pause/resume stays beside that context. There is no decorative countdown or unsupported player projection.

A narrow progress strip shows accepted picks and the next three actual snake-draft seats. The full sixteen-team board is available through an explicit control. It is secondary to finding and selecting a player.

Desktop uses three columns:

| Area | Responsibility |
| --- | --- |
| Players | Search, position filter, availability, natural positions, NFL teams, and queue actions; results scroll inside the panel |
| Selected player | Position, fixture rank, eligible slots, roster-fit status, fixed picking team, and reachable pick/queue actions |
| Team context | One scoped selector and quick switches for the roster/private queue being inspected; all six starting slots stay visible at the tested laptop sizes |

Full-board inspection opens over the upper workspace on desktop. It has its own scrolling and does not move the pick action. Closing or pressing Escape inside the board returns focus to its trigger. Selecting an already-drafted player reveals their details. The board stays mounted, retaining scroll position when closed and reopened.

## Team scope and action safety

The inspected team and the picking team are separate. For example, Alex can inspect Team 02's roster and edit its queue while the current pick remains assigned to Team 01. The pool labels the queue destination; the turn header, pick action, and confirmation identify the fixed picking destination. A shortcut returns inspection to the picking team.

Confirmation freezes player, team, pick index, and revision. A changed turn cannot redirect it. Pausing disables an already-open confirmation while preserving the original intent. Resume does not silently replace its captured revision; a conflicting confirmation must be reviewed again.

An uncertain acknowledgement retains the shared client's original command identity and revision. Recovery remains accessible inside dialogs, and new mutations remain blocked until reconciliation. Picks, scoring, storage, ownership, and queue privacy rules are unchanged.

After draft completion, **Draft roster** shows the team’s accepted picks in their original slot arrangement. Roster transfers and elimination leave this history intact. **My teams** shows current ownership and starters.

## Mobile web

At widths of 900px and below, Players, Queue, Roster, and Board are separate workspaces beneath the turn context. The board scrolls within its own region. Player details open in a bottom sheet with the destination and action together. Opening confirmation closes the research sheet first, avoiding stacked dialogs. Widening the browser closes only the mobile research sheet and retains the selection and any confirmation.

Queue reordering supports keyboard controls. A keyboard move restores focus to the same player's logical enabled move control after saving, including a fallback when the player reaches a boundary. Typing in search, changing teams, or focusing another row prevents focus restoration from interrupting that newer intent. Pointer moves do not trigger keyboard-only restoration.

## Private practice

[My seats](https://howieszn-preview.onrender.com/practice) rehearses a manager’s saved positions. Commissioners can also select a manager in the order editor and [try a proposed order](../validation/league-practice/seats.png) without saving it. With four managers, trading seats 1 and 16 gives Alex both [pick 16 and pick 17](../validation/league-practice/picks.png) for Team 01. Back to setup preserves in-app edits.

[Quick practice](../validation/practice-draft/setup.png) previews the first six turns for the selected seats. During [practice on a phone](../validation/practice-draft/players.png), the picking team's eligible players appear first by default. **Available only** filters out drafted players. **Fits roster** checks the picking team's open slots. The workspace follows the next team you control. A [clock warning](../validation/practice-draft/warning.png) links back to an active timed league draft.

The [team recap](../validation/practice-draft/teams.png) shows pick numbers, slot assignments and which picks were automatic. Switch teams to compare your lineups. The [finished board](../validation/practice-draft/board.png) opens beneath the recap with positions for sample players and team codes for defenses. These screenshots come from local browser checks with disposable data.

## Timed drafts on web

The [commissioner](../validation/timed-draft/manager-access.png) can invite managers, then enable the clock in the [draft lobby](../validation/timed-draft/lobby.png). The [desktop header](../validation/timed-draft/desktop.png) shows the remaining time next to the team picking. On taller phones the turn stays visible while [browsing players](../validation/timed-draft/players.png). [Confirmation](../validation/timed-draft/confirmation.png) repeats the destination and countdown. If the server resolves the turn first, the open dialog blocks submission and asks the manager to review the new turn.

These images come from the local PostgreSQL rehearsal on December 13, 2026. See the [timing rules](13-build-status-and-decisions.md#timed-snake-draft) for eligibility, pauses and server recovery.

## Validation of the original layout

| Viewport / scenario | Result |
| --- | --- |
| 1440 × 900, 1366 × 768, 1280 × 800, 1024 × 768 | Search, selected player, picking context, primary pick action, and all six roster slots visible without document scrolling in the default view, including the draft-start notice |
| Expanded desktop board | Primary pick action retains the same vertical position; board scroll survives close/reopen; Close/Escape return focus correctly |
| 390 × 844 and 360 × 800 | No horizontal document overflow; mobile workspaces, sheet, queue, roster, and confirmation exercised; horizontal board scrolling remains contained |
| Draft behavior | Private team queues, another-owned-team inspection, immutable targets, stale/pause conflicts, remote turn changes, and complete 96-pick draft exercised through an isolated API |
| Realtime preservation | Search, position filter, selection, viewed team, player-list scroll, and board scroll retained across relevant updates |
| Lost acknowledgement | Dropped response after commit recovered with the original command ID/revision; exactly one pick recorded |
| Keyboard review | Independent browser checks covered repeat moves, boundary fallback, search/team/other-row focus preservation, and pointer behavior |
| Build | Web TypeScript and production build passed; browser exercises reported no JavaScript errors |

All browser mutations used disposable local fixtures; the hosted review league was not changed. These checks establish local browser behavior, not customer usability, native-device behavior, performance under live draft load, or accessibility conformance. No backend, database schema, or infrastructure configuration changed in this revision.

## Screenshots and release

- [Desktop](../validation/draft-hierarchy/desktop.png) and [short laptop](../validation/draft-hierarchy/laptop.png)
- [Expanded board](../validation/draft-hierarchy/board.png)
- [Different inspected team](../validation/draft-hierarchy/queue-scope.png)
- [Mobile players](../validation/draft-hierarchy/mobile.png), [player sheet](../validation/draft-hierarchy/mobile-player.png), and [queue](../validation/draft-hierarchy/mobile-queue.png)

The draft hierarchy shipped to the protected Render preview in release 2026-12-13.1. See the [deployment guide](../deployment/hosted-preview.md) for verification and future release steps.
