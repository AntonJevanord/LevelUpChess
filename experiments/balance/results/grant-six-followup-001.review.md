# Selected level-six grant: directional slider

The user selected **`KfBbR`** on 3 December 2026 for the working cost-six
grant. It has ordinary nonroyal king steps, unlimited forward bishop
diagonals and an unlimited straight-backward rook ray. Sliding paths must be
clear. The ordinary royal king remains the checkmate target, and the finite
grant enters through optional Seirawan development gating.

The [selection receipt](../../designs/grant-six-selection-001.json) records
the existing immutable design ID, source checksums, frozen MG/EG search prior
1722/1816 and the user's design preference. This records a working roster
choice; it does not claim a universally balanced price or a statistical winner.

## Complete selected-candidate result

All **160 games / 80 color pairs** for the slider are complete: 72 wins,
25 draws and 63 losses, for **52.8125%** with draws worth half. Its score is
60.625% as White and 45.00% as Black. The grant deployed in all 160 games,
at mean ply 22.425 and median ply 20.5.

| Opponent | Rank 1 confirmation | Directional slider | Change (percentage points) |
| --- | ---: | ---: | ---: |
| Ranger + Pegasus | 40.63% | 50.00% | +9.38 |
| Pegasus + Crusader | 53.13% | 60.94% | +7.81 |
| Crusader + Vanguard | 50.00% | 65.63% | +15.63 |
| Vanguard + Amazon | 34.38% | 56.25% | +21.88 |
| Amazon + Ranger | 15.63% | 31.25% | +15.63 |
| Overall | 38.75% | 52.81% | +14.06 |

Each opponent row has 32 games in each study on matching prefixes and colors.
All five packages improve. Compared with Rank 1, twelve of sixteen opening
cases improve, two tie and two worsen. The slider's own opening-case scores
range from 40% to 70%, so its average is not carried by one exceptional case.

The earlier Amazon + Ranger weakness remains at 31.25% in both colors.
Crusader + Vanguard remains favorable, especially with White. Retain these
matchups and the color split as later mixed-army and human-play diagnostics.
The sixteen deliberate, related pawn prefixes are not sixteen independent
random opening draws. Search priors also differ from Rank 1's 1466/1668, so
the measured gain concerns the movement and search policy together.

Rotated Rank also completed its 160 games at 51.25%. A smaller observed
distance to 50% does not determine the preferred design. The user's preference
for a king-step core and readable directional sliding is a valid design
criterion. No additional sweep is queued merely to rank these two averages.

## Collection and replay scope

This is an **interrupted 800-game run**, with 793 distinct journal records:
787 completed, two truncated, three aborted and one error. There are 789
finalized games and **782 games in complete scored pairs**. Seven scheduled
games are absent. The error is an engine operation timeout; unfinished or
absent records belong to Rank 2. The selected slider's score is unaffected.
The other incomplete rows remain provisional and are not ranked as complete.

All 793 supplied records and **114,676 plies** replay legally against the
matching published plan and profiles. Validation covers start/final FEN,
SAN, outcomes, gates/reserves/rights, prefixes, first-search metadata
derivation and matched historical scores. The complete uploaded report
reproduces after newline normalization. The original owned runtime manifests
were not supplied, so original runtime provenance is not independently
attested. No new strength games or searches were collected for this review.

The lossless source archives, [compact audit](grant-six-followup-001.audit.json)
and replay script retain the evidence. Reproduce it with installed project
dependencies and the matching source:

```powershell
node experiments/balance/results/grant-six-followup-001.audit.cjs balance-results/grant-six-audit
```

The editable [sandbox](../../../prototypes/roster-sandbox/README.md) exposes
the selected grant as `C/c`. Published research declarations and existing run
snapshots retain their original movement identities. Playable-site integration
of Seirawan gating remains a separate TODO item.

All seven sandbox tests pass, with 395 native/browser positions agreeing and
the selected grant's MG/EG tables checked for both colors. The sixteen
follow-up plan, geometry, report and owned-runtime tests also pass after the
selection, preserving the original study's declaration and resume behavior.
