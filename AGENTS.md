# Howie SZN

Use this guidance for every mode, shared feature and new project in this repository.

## Put commissioners in control

Howie SZN should be the place commissioners go to build the league of their dreams. Apply [Repo C1 and C14](docs/product/06-decisions.md#confirmed-product-requirements) to every game, including new ones.

- When designing a rule, ask what a commissioner might want to change, combine or turn off. Keep independent choices separate. Make recommended settings easy to accept and easy to override.
- Explain the effect of a custom rule before the commissioner commits. For incompatible choices, identify the conflict and offer the smallest change that makes the league work. Preserve the rest of their setup.
- When a rule changes, check both the default and a custom league. Verify that the member-facing rules, game behavior and recorded results agree. Flag current implementation limits separately from deliberate game rules.

## Make everyday play effortless

Aim for the best user experience in fantasy sports across all games. Use Yahoo Fantasy and Sleeper as benchmarks for common tasks and measure how easily managers and commissioners can finish them in Howie SZN. Follow [Repo C5, C18 and C56](docs/product/06-decisions.md#confirmed-product-requirements).

- Keep league tabs in the order established by [Repo C74 and C77](docs/validation/league-tabs/README.md). Put League first, followed by Standings or the bracket, the manager’s Team, the available Players or teams, then Settings. In Playoff Push, group Overview, Standings and Bracket under League. Show Managers on Overview and put Manage league in Settings. Omit unavailable destinations and preserve the relative order.
- Show the league, current matchup or decision, next action and deadline first. Keep labels and navigation stable. Reveal detailed rules, stats and secondary controls when they help someone decide.
- Follow [Repo C70](docs/product/06-decisions.md#confirmed-product-requirements) across all games. Use a clear label for a familiar action. Explain an unfamiliar rule or an irreversible consequence beside the choice, before someone commits. Keep examples and full rules available on demand. Watch where people need an explanation and where copy gets in their way.
- Use [Repo C69](docs/validation/playoff-push-ux/README.md) as a design check. Look to Sleeper for player comparison, Airbnb for reviewing a commitment and Spotify for keeping a live task in reach. Test the first screen with realistic data. A timed pick needs actual players in view.
- Test the same journey on a narrow phone and a desktop. On a phone, keep the next action in reach. On desktop, put relevant information side by side for drafts, setup and game day.
- Check that a returning user can find the right league, recognize who is locked, make a change and tell it saved. Check long names, large text, keyboard use, loading, partial feeds, interruptions and recovery. Report what was tried on each screen and what still needs a device check.

## Use one product testing flow

Follow [Repo C60–C61](docs/validation/primary-home/README.md). Start product testing at the combined account host in the shared hub. Use My leagues → New league for all three games. Save signed-in memberships across devices without a checkbox. Change Playoff Push setup in `rehearsal/live`. Test through the combined host, including a second account session and legacy invitations. Keep standalone simulations for focused checks. Send the existing home link at handoff. Before a release compare the current platform branch, pilot branch and hosted revision, and integrate concurrent work without replacing it.

For any account-linked league, give the signed-in manager the same permitted actions on a clean device, including commissioner invitations (Repo C68). Test without saved browser credentials. A private invitation grants entry only. Keep guest recovery separate.

## Start from current work

- Check the working tree, the relevant branch or PR, and the latest release notes. Report the revision you reviewed. A local snapshot, a prototype, a merged change and a hosted release can all differ.
- Read the relevant entries in [the product index](docs/product/README.md) and [decision log](docs/product/06-decisions.md). When available to the user, consult the private Page **Howie SZN · Product, engineering and design** for cross-game decisions and handoffs. Keep private links, conversation IDs and league data out of public commits.
- Cite decisions by source and number. The product guide and repository assign different meanings to C29–C36. For example, Guide C33 covers draft options and Repo C33 covers bench defaults. Preserve both. If sources disagree on behavior, identify the affected games and propose a resolution.

## Review the change from three perspectives

**Product.** Name the player or commissioner, their next action and the observable outcome. Identify which games change. Follow [Repo C54–C55](docs/product/21-friend-groups.md). My leagues lists each league independently. Each league uses one game mode across multiple seasons. Friend groups are optional and can connect leagues. Keep group sharing voluntary, use stable identities and verify season access separately. Distinguish confirmed decisions, proposals and open questions.

**Engineering.** Reuse shared access, recovery and timing behavior where the rules agree. Keep the game format separate from live, rehearsal or sample data. Season Long manages a season roster. Fantasy Playoff Absorption transfers eligible players. The fantasy bracket transfers control of the actual winning team. Its name is open. Spread Madness and Bracket Takeover are working names for the same game. Keep mode-specific eligibility, deadlines and settlement explicit. For shared state changes, test old saves, access boundaries, reconnects and duplicate submissions across competitions.

**Design.** Reuse the existing web controls and tokens. Show the league, game and season. Show group context only where relevant. Keep the primary action visible on phone and desktop. Protect pending edits when switching games. Make provisional, accepted and corrected outcomes understandable with text. Explain who won, what changed hands and why.

## Review on demand and at handoffs

In the task summary, include the game or shared feature, player impact, revision or prototype, evidence and remaining risk. Identify any decision another thread needs, with a recommendation. When the shared project Page is available for an authorized update, add the handoff there without replacing other threads' work.

Follow the repository's existing validation and [release process](docs/deployment/hosted-preview.md) for the affected work. Keep release status separate from implementation status. A review or handoff does not authorize a deployment.
