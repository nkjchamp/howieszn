# Howieszn web design system

Mobile and desktop web · First release December 16, 2026

[League home](../validation/web-design/league-desktop.png) · [Phone setup](../validation/web-design/settings.png) · [Desktop draft](../validation/web-design/draft-desktop.png) · [Mobile pick](../validation/web-design/pick-mobile.png) · [Game day](../validation/web-design/score.png)

## Start with a decision

A manager should be able to answer “Which of my teams needs me, how much time is left, and what can I do?” from the first screen. Show the next action and the number that informs it together. Keep league administration within reach for commissioners. Let managers go straight from the invite to their teams.

| Moment | First thing to show | Where detail belongs |
| --- | --- | --- |
| Joining | League, open spots and teams per manager | Show recovery for an existing member and explain full, reserved and closed states |
| [Live rehearsal](../validation/week-16/lobby.png) | Draft deadline and first game in the pool, in local time | Open Matchups on [Scores](../validation/week-16/scores.png). Keep starter math behind each matchup and distinguish delayed data from a live score. |
| Setup | Current step, saved state and Continue | Keep custom seats, overrides and review errors next to the relevant control |
| League home | First or next pick across all owned teams, then each team’s turn | Use the same schedule as My picks, including custom seats and reversed rounds |
| Draft order | Who picks first in each round | Show the [first two rounds](../validation/manager-rounds/shared-order.png) beside the choice of format. Use one [board column](../validation/manager-rounds/shared-board.png) per seat. Keep columns fixed and show direction with arrows and pick numbers. |
| Bench spots | Count per team, draft rounds and league picks | Use [a labeled stepper](../validation/bench/spots.png) with a dynamic upper limit. During bench rounds, put [reserve slots first](../validation/bench/after-pick.png). Show starters and reserves separately on the [recap](../validation/bench/practice.png). |
| Live draft | Current team, pick and remaining time | Keep player research and queue beside the pool on desktop. On phones use a player sheet and switch between the pool, queue, roster and board |
| Draft players | [Sortable headers](../validation/draft-sorting/sorted.png) with the active direction marked by an arrow, underline and aria-sort | Keep FPPG visible on phones. Align numbers with tabular digits. Show [saved scoring rules](../validation/league-fppg/saved-rules.png) and [player math](../validation/league-fppg/wr-math.png) on demand and [queue priority](../validation/draft-sorting/queue.png) on the button. |
| Bracket | All 16 teams and the path to the trophy | Keep [four sections and a central Final four](../validation/bracket-zoom/preview.png) on one screen. Use unique team codes, dark green for the viewer and names where [space allows](../validation/bracket-zoom/desktop.png). Each section is one button. Zoom to [three matchup buttons](../validation/bracket-zoom/zoom.png) with names and scores. Back restores focus one level at a time. Respect reduced motion. |
| Game day | Score, matchup status and starters | Expand a player for raw stats, multipliers and points. Keep recorded, projected, live and corrected results distinguishable |

## Build a screen

Run `npm run dev:web` and open the [local component gallery](http://127.0.0.1:5173/design-system). Change the pick clock, toggle signup and dismiss the sample confirmation with Escape. It uses live components and local React state. Vite excludes the gallery from production.

| Layer | Source | How to extend it |
| --- | --- | --- |
| Web tokens | [web.css](../../packages/tokens/src/web.css) | Reuse roles for color, type, spacing, radius, shadows, gutters, header and safe areas. Introduce a new role when it will be used in multiple contexts. |
| Controls | [system.css](../../apps/web/src/system.css), [foundation.css](../../apps/web/src/foundation.css), [controls.tsx](../../apps/web/src/controls.tsx) | Configure selected daisyUI controls with the `hz-` prefix and shared token values. Keep native button, label, input and dialog semantics. |
| App frame | [LeagueNavigation](../../apps/web/src/LeagueNavigation.tsx), [BackHeader](../../apps/web/src/BackHeader.tsx), [Brand](../../apps/web/src/Brand.tsx) | The five destinations use one definition. Practice and updates use a back action. Preserve the current league and unsaved setup when returning. |
| Entry | [Entry layout](../../apps/server/src/entry-layout.ts) | Sign-in and invitation pages share a self-contained server layout. They must work before protected assets are available. |
| Sports patterns | [Home](../../apps/web/src/Home.tsx), [pick schedule](../../apps/web/src/pickScheduleModel.ts), [draft](../../apps/web/src/draft-room.css), [game day](../../apps/web/src/gameday.css) | Keep league state and calculations in the existing models. Use scoped styles for the interaction and layout unique to each sport screen. |
| Examples | [DesignSystem.tsx](../../apps/web/src/DesignSystem.tsx) | Add an interactive example when adding a shared pattern. Exercise its default and exceptional states. |

Use `Panel` for a named section with an optional accessory. Use a single `Button variant="primary"` for the main action in that section, `secondary` for alternatives, `quiet` for navigation, `danger` for destructive changes, and `accent` for an action on pine. The default button type is `button`. Specify `type="submit"` for forms. Use `Modal` for changes that require confirmation. It keeps uncertain saves visible and restores focus on dismissal. Use `PositionBadge` for the six position labels.

### Visual language

- **Color.** Pine frames the product. Green means action on light surfaces. Lime draws attention to the active turn, key score or primary action on pine. White groups related content against pale gray. Always pair status colors with words or symbols.
- **Type.** Use Inter for names, controls and explanations. Use Barlow Semi Condensed for headings, picks, clocks and scores. Keep numeric columns aligned and use tabular figures for changing values. Keep pick numbers such as 2.04 distinct from overall picks such as #20.
- **Spacing.** Use the 4, 8, 12, 16, 24 and 32px spacing tokens. Favor dividers for repeated rows. Reserve shadows for separation and overlays. Allow league and manager names to wrap before they push critical actions off screen.
- **Icons and art.** Use Lucide for actions and give icon-only controls an accessible name. Keep the custom H, helmet and football illustrations for identity and orientation. Leave space for the data on the clock and in scoring tables.
- **Navigation.** At 1000px and below, reserve `--dock-offset` for the five destinations and device safe area. Keep pick and setup controls above the dock. Only the dock uses background blur, with an opaque fallback for reduced transparency or unsupported devices.

The web app loads font files locally. The production build collects the fonts, icon and CSS licenses in `/ui-licenses.txt`. The daisyUI allowlist lives in one file. Global themes and Tailwind preflight are off. TypeUI, Open Design and Liquid Glass informed evaluation. Native clients keep their own component implementation.

### Manager onboarding

Show [How to play](../validation/how-to-play/draft.png) once after a first successful invitation claim. Confirm the name of the league in the guide. Keep that confirmation out of replays and recovery. Keep the three illustrated steps short enough to read on a phone. Use actual picks, lineup counts and inheritance rules. Keep **Skip** visible, show progress in text, support swipes and keyboard controls, and honor reduced motion. A manager can replay the guide from their profile. A live pick takes priority over the automatic welcome.

Keep joining to a display name. Give returning managers a direct sign-in path even when a group link is full. The [manager account](../validation/manager-accounts/saved.png) opens under the manager’s initial and from Home until they save a method. Explain device replacement before sign-in and require confirmation before replacing saved credentials. Never include a backup code in a screenshot or test log.

### Draft and matchup interactions

Keep the previous pick, current turn and next personal turn together. Show the exact queued player autopick would take. Group draft and round recaps by team, with the next lineup action next to the gap it fixes. Separate the temporary [score updates](../validation/manager-accounts/changes.png) from shared [league activity](../validation/manager-accounts/activity.png).

The [commissioner tools](16-nfl-leagues.md#commissioner-tools) menu names the active league and explains unavailable actions. Mirror field refresh in the draft lobby and matchup editing in the bracket legend. Use the same section labels and team codes in the editor. Highlight moved seeds on refresh. A draft reset needs a named league, current pick count, explicit losses and a fresh confirmation after any change.

Keep [multiplayer rehearsals](16-nfl-leagues.md#multiplayer-rehearsal) labeled from the join form through shared results. Use one **Rehearsal** menu for the next action. Show managers the current stage and the commissioner’s next step. Keep the [ready list](../validation/rehearsal/lineups.png) live while the commissioner waits. Show the saved-lineup warning before kickoff and ask for a new review if a pick or result changes.

[Player research](../validation/draft-intel/research.png) opens in a sheet on phones or beside the list on desktop. Keep the pick and queue actions reachable while the stats scroll. [Compare](../validation/draft-intel/live-compare.png) keeps the two players in stable columns with a common scale for recent points. Update the clock and drafted labels in place. Keep any [bye warning](../validation/draft-intel/confirm-bye.png) visible again when the manager confirms a pick.

The [lobby](../../apps/web/src/DraftCheckIn.tsx) separates a saved meeting from a manager’s live check-in. Keep the check-in toggle separate from **Start draft now**. When the last manager checks in, show the commissioner the first picker and clock beside the start button. Show other managers who starts the draft. Withdraw the shortcut immediately if readiness changes. The bell is an opt-in control. The [undo confirmation](../../apps/web/src/UndoPick.tsx) identifies the affected pick, team, next turn and public reason. Changes to a reviewed pick invalidate the confirmation.

[Home](../../apps/web/src/GameDayHome.tsx) and [Scores](../../apps/web/src/Scoreboard.tsx) share one matchup row. Home brings the viewer’s team first. Scores retains the bracket order. Keep each score and status attached to its team. Tap a row for details. Back returns to the original row, preserving round and manager filters. The bracket keeps the two-stage zoom path. On small screens use **NFL** for the separate NFL scores tab.

[Matchup detail](../../apps/web/src/MatchupStarters.tsx) keeps each player on the same side as the team above. The slot anchors the center of the row. Expand the row to explain both scores without leaving the game. Show kickoff, game status or a bye next to the affected player. Never mark a stale feed as live.

[Sharing](../../apps/web/src/ShareScores.tsx) opens a preview first. Explain who can open the link and how many games it covers. Provide a copy option on every device. Keep the preview current and clear the copied confirmation if the message changes. Opening a direct game link should give the viewer a path back to the same round.

## Before shipping

1. Check phone widths of 320 and 390px, tablet and a short desktop viewport. Check zoom and long names. Only intentional boards and score strips should scroll horizontally.
2. Follow the keyboard path, inspect visible focus, close dialogs and verify focus returns. Aim for 44px phone targets. Keep focused inputs at least 16px on phones. Respect reduced motion and transparency.
3. Cover loading, empty, offline, pending, uncertain, rejected, saved and locked states where relevant. Keep the last confirmed state visible and prevent duplicate submissions.
4. Run the web tests, workspace typecheck and production build. The [contrast check](../../apps/web/test/designSystem.test.ts) guards core text pairs at 4.5 to 1 and focus colors at 3 to 1. Check other combinations and overlays visually.
5. Capture examples using disposable leagues. Keep credentials and invitation URLs out of screenshots. Add a device walkthrough and evidence to the [release log](CHANGELOG.md).
