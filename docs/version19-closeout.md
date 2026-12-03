# Version 19 closeout

Version **0.19.24** completes the playable grant handoff. Historical experiments,
profile definitions and `dist/balance-rules.cjs` retain their exact identities.

## Play the selected grants

Choose **Version 19 · Seirawan launch roster** in Setup. It contains the fifteen
release board designs and the matching grant colors:

| Grant | Cost | Color |
| --- | ---: | --- |
| Vizier | 1 | Blue |
| Manticore | 4 | Orange |
| Chimera | 6 | Purple |

The three **Seirawan grants · level 1/2/3 board roster** libraries each offer
all nine grants. They split board tiers so each profile fits the engine's
20-custom-type limit. The royal king always remains an ordinary king.

Select the king to buy a grant. Develop an original back-rank piece, then
choose **deploy**, **without grant**, or **cancel**. Deployment occupies the
vacated home square and is part of the move. Declining permanently spends that
piece's gate opportunity. A returning piece cannot restore it. On eligible
castling moves either vacated home square can be chosen. The clock keeps
running while choosing. Captured grants disappear; they never refill pockets.
Earlier libraries retain their earlier drop rules.

The nine costs are Vizier 1, Harrier 2, Warden 3, Manticore 4, Bastion 5,
Chimera 6, Centaur 7, Archbishop 8 and Queen 9. Names refer to the exact
[working grant identities](../experiments/designs/grant-names-001.json).

## Verification

Automated checks cover all nine setup purchases, both colors, development
and castling gates, declining rights, native/browser agreement, exact engine
suffixes, save/PGN recovery, undo and clock expiry. The full browser suite
passes all 275 tests. New grant checks include 64 native/browser positions.
The playable build does not rebuild the frozen balance runtime.

## Version 20 handoff

1. Implement the declared six-point army experiment with the selected fifteen
   board designs and costs 1–6 of the gated grants. The recipe has **192 valid
   armies**, **18,336 unordered matchups**, and **36,672 competitive games**
   for one color-swapped pass. Start with the untouched initial position;
   later extend the same declaration to 8/16/32/64 cases.
2. Add a separate puzzle-only full-family collection pilot, first Pegasus on
   all four starting knights, comparing strong and varied-skill self-play.
3. Reuse exact game histories through source adapters, verify puzzle relevance
   and measure yield before scaling. Equal-budget army outcomes and material
   estimates remain separate methods.

Version 20 must not relabel or rewrite version-19 research journals.
