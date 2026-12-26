# Leagues, competitions, seasons, and rules

This model describes the wider product. The [shared local rules](../../packages/domain/src/index.ts) and [working React app](../../apps/web/src/App.tsx) implement a subset. Policy choices are proposed unless explicitly confirmed here or in the [decision register](06-decisions.md).

## Stable vocabulary

| Concept | Meaning and boundary |
| --- | --- |
| League | Persistent community with a shared identity and history across competitions and seasons |
| Competition | A game a group runs, such as playoff roster absorption or Bracket Takeover |
| Season | One instance of a competition with its own participants, rules, schedule, assignments, and results |
| Franchise | Competitive identity whose continuity across seasons the commissioner confirms |
| Season team | A franchise's display name, roster, and results for one season |
| Bracket team | A fantasy roster in playoff absorption or an actual tournament team in Bracket Takeover. One manager can control several teams |
| Person and membership | A participant and their permissions in the relevant league, competition, or season. A historical participant may have no account |
| Ownership tenure | Who controlled a franchise during a period, including co-managers and replacements |
| Ruleset version | Published rules with explicit applicability and effective boundaries |
| Sports event and fact | Provider-identified game, player, stat, result, or status, with revisions and provenance |
| League or competition event | Recorded pick, assignment, ownership transfer, roster action, scoring adjustment, governance action, or modifier resolution |
| Engagement activity and point award | League participation and any resulting currency ledger entry, recorded separately from fantasy scoring |
| Historical record | Imported official fact or archive item with source, completeness, and review status |

A league can run several competitions. Its members can invite the same friends to a new game, with independent participants, rules, and records. Anyone can also start a standalone competition with its own league and invite friends. Each competition can have multiple seasons. For example, a group's 2027 and 2028 men's basketball tournaments can be successive seasons of its Bracket Takeover competition.

A franchise may have many season teams and ownership tenures. Names alone never establish identity. Map provider IDs to internal sports identities and scope external league and team IDs to their source and season.

## Configure a competition

| Dimension | Examples | Compatibility questions |
| --- | --- | --- |
| Roster lifecycle | Redraft, keeper, dynasty | What survives rollover? Who owns future draft picks? |
| Allocation and acquisition | Draft, random assignment, auction, waivers, FAAB, trades | Who selects what, and when do selections lock? |
| Format | Head-to-head, points, guillotine, bracket | How are ties, eliminations, and playoff qualification resolved? |
| Scoring and advancement | Stat rates, thresholds, position bonuses, outright winners, spread outcomes | Which facts determine the winner and when is the result final? |
| Optional mechanics | Currency, shops, power-ups | Eligibility, timing, stacking, counterplay, and correction behavior? |

Templates are named configurations of these dimensions. Explain unsupported combinations before publication. Offer only settings the product can enforce together.

In [playoff roster absorption](07-playoff-absorption.md), managers draft players. Team-owned rosters and drafting per team are the selected defaults. Commissioners can enable a shared draft pool followed by assignment into team-owned rosters or ongoing manager-owned pools. Team-owned rosters default to team benches and manager-owned pools to a shared bench. Commissioners can change bench allocation. With team benches the entire defeated roster transfers. With a shared bench only the defeated starters transfer. Manager-owned round rosters lock at the first game by default. Within-team changes follow individual player locks. Commissioners may permit later inter-team moves for unstarted players. Detailed movement overrides remain open.

In [Bracket Takeover](16-bracket-takeover.md), managers draft or receive tournament teams. The team that wins on the court advances. The competition's spread or outright rule determines who controls it next. Both games share [draft options](16-bracket-takeover.md#drafts-in-both-games), and each enforces its own eligibility and ownership rules.

League chat/discussion supports community regardless of whether the league enables engagement rewards. Selecting a shop does not silently enable engagement-based earning, and disabling the economy does not remove social participation.

## Season lifecycle and authority

The proposed season lifecycle is **setup → rules published → draft or assignment → active play → settlement → archived**. Offseason and multiseason rollover need additional definition before keeper/dynasty scope is approved. Returning to setup or reopening settlement is an explicit, logged action.

Commissioners can configure the draft, mechanics, and scoring during setup. Retain published versions. For later changes, the proposed default is a new version showing what changed, when it takes effect, who receives notice, and any required approval. Rule-change powers, voting thresholds, and appeal windows remain open. Official stat corrections for playoff roster absorption follow the confirmed cutoff policy below.

Members act on their own teams within the season's rules. Commissioners administer league and competition operations. Co-commissioner, co-manager, and spectator permissions need an explicit capability matrix before implementation. Record each intervention's actor, reason, before and after state, and affected outcomes.

## A rule's product contract

Every executable rule declares: subject; eligible participants; triggering fact; conditions; amount/effect; action window; effective version; resolution order; visibility; and correction/settlement behavior. The readable constitution and score explanation derive from this same definition. Illustrative previews must say whether their data is synthetic or historical.

### Worked example: position-specific NFL team-win scoring

**Confirmed scoring model:** NFL team-win points are an ordinary scoring rule available to QB, RB, WR, TE, K, and DEF. Present the rule as **Team results → NFL team wins**, not a standalone Custom league bonus. Base rules apply to all natural positions, with commissioner-enabled position overrides for a stat's amount, enabled state, or both; rules without an override inherit Base. In this prototype, editing a rule creates a position-specific copy of its enabled state and amount; untouched rules continue inheriting later Base changes. Resetting a position rule to Base removes its override. SFLEX and FLEX are lineup slots, not scoring positions.

The rule is initially off in Base and every position. No five-point value has been adopted as a default. The original QB idea remains an example: leave NFL team wins off in Base, then enable a QB override worth +5. RB, WR, TE, K, and DEF continue inheriting the disabled Base rule unless configured separately. Overriding a normal stat replaces that position's inherited setting; reception premiums are a separate, explicitly additive mechanic.

The following table proposes the detailed qualification for that QB example. Participation and result semantics for other positions, particularly K and DEF, still require definition; do not extrapolate the snap requirement to them.

| Field | Proposed interpretation |
| --- | --- |
| Subject | A natural-position QB placed in a fantasy starting slot for that game, including SFLEX |
| Participation | Must record at least one offensive snap; provider availability unverified |
| Condition | Player's NFL team for that game wins |
| Effect | Illustrative QB position override: add 5 fantasy points once per qualifying player-game; not a selected default |
| Timing | Apply when provider marks the game final; remain provisional until league settlement |
| Ties / no participation | No bonus |
| Injury / benching | Bonus still applies if participation requirement was met |
| Duplicates | Multiple deliveries of the same result do not award multiple bonuses |
| Corrections | Revise provisional scoring with a visible reason; changes to published playoff outcomes and captures follow the bounded correction policy below |

“Starting” here means fantasy lineup placement, not necessarily the NFL's starting QB. Commissioners may intend a different interpretation; this is an explicit review question. Position eligibility, two eligible QBs on one NFL team, postponed games, and unavailable snap counts must be resolved before enabling this example's qualification policy. The position-scoring UI does not establish provider support for every stat or condition.

Illustrative explanation: **18.40 stat points + 5.00 NFL team-win bonus = 23.40 total**. Before final, show “Win bonus pending game result”; a projected bonus must not appear as earned points.

### Worked example: bench insurance

Experimental proposal: predeclare a bench replacement to cover a starter officially declared inactive before kickoff. It is not midgame injury replacement.

The replacement must be rostered, position-eligible, unused in another starting slot, and have an unstarted game when the effect resolves. Both designation and consumption must occur before the earlier relevant kickoff. Late or absent injury data cannot silently cause a retroactive swap. Exact status authority and safe fallback are open; hide/disable this mechanic if they cannot be supported reliably.

The example shop uses league-local, noncash currency separate from FAAB. Purchase and activation are separate states. The charge point—purchase or activation—and any reservation/refund behavior are open decisions. Whichever policy is selected, eligibility checks and balance/inventory changes must resolve exactly once; rejected requests must not create unintended charges. Every item must specify cost, limits, visibility, deadlines, expiry, stacking, and refund rules before it can be published. Prices and allowances are intentionally unspecified.

Opponent score-halving is a design exploration, not an approved item. Its interaction with negative scores, bonuses, shields, rounding, and hidden information requires explicit treatment.

### Engagement-based league points

**Confirmed intent:** commissioners may reward participation beyond roster management with league points that unlock or purchase power-ups. Engagement should play a substantial role when that earning path is selected. Specific earning rules and limits are proposed, not adopted.

Treat each earning rule as a contract: eligible league activity, eligible members, completion window, award amount, repeatability/caps, verification, award timing, visibility, and reversal behavior. Associate each award with its rule version and originating activity so retries cannot pay twice. Ledger entries record credits, spending, expiry, and attributed adjustments. The readable earning rules should be accessible from the balance and shop.

Candidate activities: a qualifying weekly discussion contribution, submitting a league poll/prediction before its deadline, or a commissioner-recognized contribution. Explore bounded participation awards rather than unlimited points per message. Reaction-based awards need collusion/popularity checks; subjective recognition needs attribution and published limits. Neither is assumed safe or required.

Example for discussion, with amounts intentionally open: a league enables one participation award per member for a designated weekly prompt, up to a weekly earning cap. Additional replies remain welcome but do not automatically produce additional awards. “Qualifying participation,” moderation, deleted contributions, and award reversals must be defined before this rule can go live. A reversal after points have been spent requires an explicit debt/refund policy; it cannot silently corrupt balances or past results.

Design validation must assess whether the economy rewards contribution without turning constant availability or spam into a dominant competitive strategy. Caps and power-up strength are proposed controls. Leagues can leave rewards off; their normal discussions and play continue.

## Resolution and corrections

Proposed scoring order: **normalize source facts → calculate base stat points → add eligible bonuses → resolve supported modifiers → round at the defined boundary → update totals and competition outcomes**. This order is itself part of the published rules. Rounding precision, modifier ordering, and tiebreakers are open; they cannot be left to client behavior.

Use fixed inputs and versions to reproduce an explanation. Distinguish projected, live/provisional, settled, and corrected results. Official game finality is separate from fantasy-week settlement.

**Playoff roster absorption** has a confirmed correction policy. Automatically reversing or recomputing a published winner and capture requires processing the correction strictly before both the configured 24–48-hour deadline measured from NFL-round completion and the first NFL kickoff of the next round. The working local setting is 48 hours. Unknown completion or schedule facts cannot establish automatic eligibility.

Inside both gates, apply the corrected winner and bench-based transfer atomically and retain the original result/transfer record. Clear affected next-round lineup slots whose players are no longer owned, flag the lineup for review, and never choose replacement starters or optimize a lineup after the fact.

At or after either cutoff—including when the next round has begun or completed—retain the published competitive outcome and ownership. Record the corrected facts, show the published versus proposed winner/scores and the cutoff reason, and notify the commissioner for an attributed decision. Do not automatically backfill historical lineups or rewrite later rounds.

Optional currency and power-up effects still need their own reversal rules before enablement; a source correction must not silently rewind their ledgers. Duplicate events/retries must not duplicate scores, purchases, picks, transfers, or notifications.

Imported official seasons retain source outcomes. A new ruleset never recalculates an imported season by default. A hypothetical replay is labeled and isolated from official history.

## Model review scenarios

Before implementation, walk through: duplicate game-final delivery; a QB benched after one snap; a player traded between NFL teams; a correction after playoff advancement; two simultaneous claims; a purchase retried from two devices; a reconnect at lineup lock; a renamed franchise with a replacement owner; an imported season missing scoring settings. Expected outcomes or explicit unresolved decisions must exist for each.

See [experience designs](03-core-experiences.md), [migration](04-history-migration.md), and [pilot acceptance](05-pilot-backlog.md).
