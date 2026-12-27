# Playoff Push · Week 17 rehearsal

This simulation is retained for isolated checks. Start product testing at [My leagues](../../docs/validation/primary-home/README.md) and make setup changes in [the NFL pilot](../live/README.md).

Run with Node 24.22.1 from the repository root.

```sh
node --test rehearsal/push/*.test.mjs
node rehearsal/push/server.mjs
```

Open http://localhost:3000/ or use the isolated HTTPS test service. Use separate devices or browser profiles for each participant. No account, NFL feed, database, real league, prize or access to the protected service is involved. Use nicknames. The test server holds rooms in memory. A restart, sleep or 24 hours of inactivity clears a room. A single browser remembers its latest seat. A room is suitable for a single sitting only.

## Play in one sitting

1. Create a room. Try seven managers and the top four advancing from Weeks 17 and 18. Send the private invite from the lobby to friends before the host starts. Anyone with the invite can take an open seat. Blank seats become bots.
2. Each manager can make their own picks. The host can **Finish draft** to simulate the remaining turns. Set four starters, then have the host score each week. Compare your weekly matchup with the cut line. Try total points or win percentage. See the in-game rules for tiebreakers.
3. Four qualifiers each bring six players to four teams. The other three managers release 18 players. Only players on playoff clubs can be picked. Keepers outside the field score zero but still cost picks. Move keepers before the playoff draft, or use the pool setting and swap players between your teams after the draw.
4. The 128 slots leave 104 new picks. Play or finish the playoff draft. The host still runs the game when eliminated. Play through Wild Card, Divisional, Conference and Super Bowl. Review each winner's inherited starters on the road to the title.
5. Try 32 managers, 16 advancing and six keepers. Two spots remain per manager. With eight keepers per team the playoff draft is full and play goes straight to the bracket.

The pilot uses the established NFL draft order and opening opponent draw (Repo C15, C31 and C38). The fictional player pool, flexible scoring positions, club survival, tie policy and host controls are test settings. Every round transfers the defeated team's full roster. Published results include the lineups as they were scored. Real eligibility, signing in across devices, durable storage, changes after a score and stat corrections are outside this test.

The protected NFL pilot still provides the actual four-round game. Use **Home → Create league → NFL playoffs**. Recheck the field after Week 18 and before the draft. Never share a commissioner password or a recovery code.
