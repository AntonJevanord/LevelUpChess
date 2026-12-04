# Puzzle mining

Bounded mining finished.

104 completed games selected; 1200 candidates processed; 3/30 puzzles exported.

104 recorded games have processed candidates; 1197 candidates received an engine search.

3667 positions without any remaining variant piece were skipped before sampling or engine work across 104 legally replayed games; 0 of those games had no eligible position. Counts cover recorded sampling receipts, not unvisited games.

| Profile | Selected games | Budgeted games | Replayed games | Recorded examined games | Candidates | Engine searches | Skipped variantless positions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| b3ecd6d1a53f15909219df3929647a46936885925492cd313b56cbd67bf59cf0 | 104 | 104 | 104 | 104 | 1200 | 1197 | 3667 |

Requested variant-specific share: 90%. Exported: 3 exclusive / 0 ordinary (100.0% exclusive). Counts are rounded for the finite pack.

Verified bank: 3 exclusive / 1 ordinary. The target mix is not filled; overflow is retained and unknown checks are never relabeled to fill it.

| Exported goal | Puzzles |
| --- | ---: |
| mate, 2 solver moves | 3 |

| Other candidate decisions | Count |
| --- | ---: |
| no-tactical-screen | 512 |
| unproven | 642 |
| ambiguous | 11 |
| too-short | 27 |
| unknown-variant-relevance | 1 |
| duplicate-position | 3 |

Recorded proof diagnostics: 685 attempts, 9708.19 seconds and 507364 visited nodes. 0 recorded proofs lack timing/node metrics; 0 other decisions lack detailed proof telemetry.

| Proof goal and outcome | Count |
| --- | ---: |
| material: proof-time-limit | 617 |
| mate: ambiguous | 11 |
| mate: proved | 5 |
| material: too-short | 12 |
| mate: too-short | 15 |
| mate: proof-time-limit | 14 |
| material: unresolved-settling-or-core-branch | 11 |

Mate certificates test every legal defense within the declared bound. Material certificates use the declared base-plus-level counting scale and bounded tactical settling; quiet strategic threats beyond that audit are not certified. Native screening is Skill 20 regardless of source playing skill.

Variant-specific means the stated goal fails with ordinary family movement at the same root position under the recorded comparison assumptions and bounds. Stationary effects can matter. An ordinary ladder mate remains ordinary; grant packages without a defined ordinary counterpart and work-limited comparisons remain unknown. This is not a claim about eventual game value.

No balance outcomes, search priors or source files changed. Import puzzles.json through Menu → Puzzles.
