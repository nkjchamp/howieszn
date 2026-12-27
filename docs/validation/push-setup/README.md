# Playoff Push · League setup

These screens show the earlier setup. See the [three-step flow](../push-commissioner/README.md) for the latest review.

**December 27, 2026 · Earlier build**
These are Chrome captures of the app using a disposable database and sample NFL data. The schedule and player count shown here belong to the test fixture.

[Phone home](home-phone.jpg) · [Phone setup](create-phone.jpg) · [Manager limit](settings-phone.jpg) · [Desktop home](home-desktop.jpg) · [Desktop setup](create-desktop.jpg)

## Where a link takes you

- The pilot home opens **My leagues**. Return to a saved league, enter a recovery code or create a league. Saved leagues are specific to this browser and this pilot.
- **Create league** opens the commissioner form directly. Choose the start week and playoff cut. **Commissioner settings** includes a manager limit that defaults to 32, including you.
- A private invitation opens **Claim your spot**. The person joining never needs to set up a new league.

## What happens at draft time

If seven people join and the cut is four, all seven draft. Four advance after Week 18. The other three release their players. Unused invitations add no teams. If only three join, the commissioner can wait for a fourth or confirm a cut of two before starting. Once the draft begins, every saved seat stays in its original position.

**[Review checks](https://github.com/nkjchamp/howieszn/actions/runs/52166701798)** cover room limits, an odd head-to-head schedule, both January draft formats, unfinished drafts, access after restart and simultaneous attempts to claim the last seat. Separate commissioner and guest browser sessions ran at 320, 390 and 1,280 pixels on a local PostgreSQL database. Live NFL scores and physical iPhones were outside this check.

## Phone screens

![My leagues on a phone](home-phone.jpg)

![Create a league on a phone](create-phone.jpg)

![Optional manager limit](settings-phone.jpg)

## Desktop screens

![My leagues on desktop](home-desktop.jpg)

![Create a league on desktop](create-desktop.jpg)
