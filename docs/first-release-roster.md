# First public roster: proposal

Start with **18 upgrades: fifteen board designs and three king grants**.
Board pieces get one choice at each of levels 1–3. The initial grants are
**Vizier (1, blue), Manticore (4, orange) and Chimera (6, purple)**.
Choose clear rules, useful counterplay and a manageable learning curve, then
check the mixed armies. Keep the full research roster available for experiments.
The version-19 Seirawan launch library makes this selection playable.
Engine priors, reference baskets and completed reports retain their identities.

## Launch candidates

| Upgrade family | Level 1 | Level 2 | Level 3 |
| --- | --- | --- | --- |
| Pawn | **Strider** | **Flanker** | **Ranger** |
| Knight | **Cavalier** | **Nightrider** | **Pegasus** |
| Bishop | **Acolyte** | **Prelate** | **Crusader** |
| Rook | **Halberdier** | **Wayfarer** | **Vanguard** |
| Queen | **Duchess** | **Matriarch** | **Amazon** |

These are the user's current fifteen board choices.
Strider, Acolyte, Duchess, Prelate and Matriarch are confirmed for the follow-up
after grant selection. Vizier, Manticore and Chimera complete the eighteen
slots, matching the blue/orange/purple board palette. All nine grants remain
in separate Seirawan workshops. Upgrading a king purchases a nonroyal reserve;
the ordinary royal king retains its moves, check rules and castling. Deployment
uses the [Seirawan policy](grant-deployment-options.md): gate onto an original
back-rank piece's vacated home square during its first development move.

This set has a useful teaching sequence: extend pawn movement, combine familiar
steps with knights/bishops, introduce repeat knight leaps, then familiar
compounds. Crusader's blocked knight leg still needs a clear diagram.
Ranger's quiet orthogonal movement and forward diagonal captures also need
separate move/capture indicators.

## Evidence and alternatives

The [release-roster filter](release-validation-plan.md) recalculates the
existing cross-level games against only these partners and opponents. The
uploaded snapshot contains 7,590 paired games across all 120 selected cells;
equal-cell L1+L2 score is 49.97%. This is a restricted opponent basket, not a
new experiment or a measured individual piece value.

Cavalier teams score 51.03% in that basket. Scout teams score 47.12% when
compared with the same selected L2 partners and L3 opponents. Their matchups
and human readability remain worth reviewing; Cavalier's higher score against
the full research roster does not automatically make it too strong here.

Keep Herald as an L2 suspect-test candidate, the remaining knights as
alternatives, and the full/restricted movement choices for Horseman,
Cataphract and Arbalest on the human-playtest list. None is silently added to
the selected fifteen or changed by filtering old results.

### Earlier same-tier context

Scores below come from the [completed expanded panels](v19-expanded-panel-review.md).
They count draws as half a point. Whole-roster and fixed-reference baskets are
different comparisons; neither is a universal strength rating.

| Candidate | Whole-roster score | Fixed-reference score | Release tradeoff |
| --- | ---: | ---: | --- |
| Wayfarer | 47.07% | 47.66% | Good existing balance; teach its quiet teleport region. |
| Full Arbalest `RcN` | 60.60% | 66.41% | Very simple extra capture pattern, but consistently strong in these games. |
| Restricted Arbalest `RcsNcfN` | 50.59% | 50.54% | Closer engine balance, with a directional exception to learn. |
| Enchantress `QcC` | 52.93% | 56.77% | One added capture pattern; recommended queen. |
| Matriarch `QsDsNA` | 47.21% | 49.22% | Plausible alternative with more jump components. |

The current selection is Wayfarer and Matriarch. Wayfarer's long Betza string
has a relatively short human rule: ordinary rook moves/captures, plus quiet
jumps to any empty square up to three files and three ranks away. The added jumps
cannot capture. A diagram can make that region easier to learn than the code
suggests. Test whether this works in practice alongside Arbalest alternatives.

Full Arbalest remains a useful human-playtest candidate. Keep full and
restricted revisions distinct. A rarely played backward move can still defend
a square, prevent a fork or alter an exchange. The engine results show a real
design tradeoff; they do not establish statistical overfitting or prove that
human players will need the same restriction.
Before later waves, compare the full-movement Horseman and Cataphract ideas
with their restricted counterparts too. Keep the existing definitions and
evidence separate; no movement changes are approved by this launch proposal.

## What remains to validate

The working cost-six grant is now **Chimera `KfBbR`**, selected
after its complete 160-game gated test at 52.81% and the user's preference for
a king-step core. Its Amazon + Ranger weakness remains part of the
[selection review](../experiments/balance/results/grant-six-followup-001.review.md).
The selected launch trio is playable; its mixed-army validation follows in version 20.

- **Strider:** 42.51% across the expanded L1 roster. Its simple identity is
  appealing, but check whether it delivers enough value in mixed armies.
- **Herald and knight alternatives:** use matched selected-roster baskets
  before proposing movement changes or replacing the chosen Flanker/knights.
- **Warden:** 63.61% across L3, with a conditional 61.49%–65.72% range. Treat
  its price/deployment strength as an open launch decision. That result uses
  the existing research drop policy; it does not predict a gated or rank-two version.

These are reports from historical/new contexts, not a new uniform experiment.
Their ranges omit engine/context bias. The launch subset has a different
opponent basket, so its averages must not be inferred by renaming the old
whole-roster scores. Grant material fitting currently excludes entire grant
matchups; [outcomes and deployment](v19-material-estimates.md#reserve-grants)
remain the primary evidence for grants.

Start with the [L1+L2 versus L3 panel](v19-cross-level-panel.md), then consider
three L2 versus two L3 and ordinary-army/unequal-budget anchors. Respect
starting-square capacity and report partner and placement effects. Keep shared
openings, color pairs and the 40k-node policy. Review the first eight openings,
then sixteen; extend the unchanged declaration to 32/64 only when the remaining
uncertainty could change a release decision.

Human playtesting should record explanation mistakes, unexpected attacks,
available counterplay, enjoyment and outcomes. Swap colors and keep opponent
strength reasonably steady. A handful of human games can expose an unpleasant
design, but cannot establish a precise win rate. Begin with a small comparison
of full Arbalest, restricted Arbalest and Wayfarer instead of another broad
engine sweep of every directional variation.

## Three release waves

Keep **one king grant at each numbered cost**. Two board choices at each of
levels 1–3 for five families produce thirty board upgrades. Six grants give
an intermediate total of **36**; extending grants through cost 9 gives the
new long-term target of **30 board upgrades + 9 grants = 39**.

The launch trio need not contain the cheapest three grants. If it uses costs
1/3/6, one possible schedule fills costs 2/4/5 while introducing 7/8/9. That
makes **seven additions per wave**, rather than the earlier six. The named
candidates and timing remain provisional.

| Wave | Pawn alternative | Knight alternative | Bishop alternative | Rook alternative | Queen alternative | New king grants |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Squire L1 | Jouster or Galloper L2 | Inquisitor L3 | Phantom L1 | Enchantress L2 | Costs 2 and 7 |
| 2 | Herald L2 | Unicorn or Hippogriff L3 | Abbot L1 | Arbalest L2 | Nemesis L3 | Costs 4 and 8 |
| 3 | Horseman L3 | Scout L1 | Templar L2 | Cataphract L3 | Huntress L1 | Costs 5 and 9 |

This rotates **2/2/1**, **1/2/2** and **2/1/2** board additions across levels
1/2/3, alongside two grant additions. There is still no second grant at the
same cost. Alternatively, keep six additions per wave to reach 36, and add
costs 7–9 afterward. Existing K/KmN/K2 and NZ/KN/Q grants are historical
candidates for costs 4–9, not approved release prices or movements.
Validate them under the selected deployment policy and equal-budget packages.

Grant **purchase cost and display color are separate choices**. Select public
accents to match the release palette after choosing the grant trio; show the
actual cost as text/badge. Existing research colors and prices remain intact.

There are more named knight candidates than slots: choose one L2 alternative
to Nightrider and one L3 alternative to Pegasus. A public name does not promise
a release place; other candidates remain in the workshop. Wraith and the older
extra pawn/bishop/queen designs likewise retain their experimental identities.

## Implementation order

1. Filter/copy the existing cross-level evidence for these fifteen designs,
   keeping exact original mappings, priors and source identities.
2. Completed: select grants and implement all nine playable Seirawan costs.
   Launch uses the blue, orange and purple grants at costs 1, 4 and 6.
3. Run the [six-point recipe experiment](release-validation-plan.md) only
   after the grant packages and gated move handling are settled.
4. Create the separate public roster and presentation aliases, including the
   playable gating choice, save/import, castling and gate-right displays.
   Eighteen custom designs fit the current twenty-custom-type engine limit,
   allowing one combined launch library with all three levels.
5. Keep later waves in a workshop until selected. The eventual 39-design
   catalogue needs per-game/group allocation of active custom types; it cannot
   be loaded wholesale into a twenty-type profile.

Keep owned runtime files and published research profiles stable.
Publish later movement changes as new design revisions with clear change notes
and retained old games/puzzles. Launch choices remain provisional until the
cross-level and human reviews are complete.
