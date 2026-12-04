# Bounded puzzle-proof comparison

5/5 selected diagnostic cases examined. No native engine searches or new games.

Per verifier: 100000 work visits; no proof time cap.

Selection deliberately spans previously easy/hard ambiguity decisions, a proved mate and an unresolved case. It is not an unbiased mining-yield or speed estimate. Solver order alternates; rule initialization is warmed before timing.

| Case | Verifier | Result | Wall seconds | Reported proof seconds | Work visits | Boards | Legal-move calls | Cache hits |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 251b84461527 | original | ambiguous | 8.798 | 8.749 | 8697 | 615 | 410 | 0 |
| 251b84461527 | optimized | ambiguous | 4.800 | 4.753 | 1660 | 241 | 171 | 2 |
| c43bb095bf0b | optimized | ambiguous | 50.963 | 50.921 | 53499 | 3216 | 3182 | 2 |
| c43bb095bf0b | original | ambiguous | 44.021 | 43.998 | 59065 | 3490 | 3386 | 0 |
| 9f45b3385b33 | original | unproven / proof-node-limit | 87.683 | 87.664 | 100001 | 6021 | 4113 | 0 |
| 9f45b3385b33 | optimized | ambiguous | 109.335 | 109.297 | 92921 | 5827 | 4590 | 1 |
| 2ff0b975f87a | optimized | proved | 11.433 | 11.408 | 5831 | 646 | 664 | 2 |
| 2ff0b975f87a | original | proved | 9.854 | 9.812 | 5839 | 639 | 659 | 0 |
| 654aa505765b | original | unproven / proof-node-limit | 125.657 | 125.645 | 100001 | 7891 | 3573 | 0 |
| 654aa505765b | optimized | unproven / proof-node-limit | 150.683 | 150.652 | 100001 | 9178 | 6865 | 1 |

| Case | Matched conclusion |
| --- | --- |
| 251b84461527 | same conclusive result |
| c43bb095bf0b | same conclusive result |
| 9f45b3385b33 | limited; no conclusive comparison |
| 2ff0b975f87a | same conclusive result |
| 654aa505765b | limited; no conclusive comparison |

A budget-limited result remains unproven. Work visits are implementation-specific checks rather than distinct positions and cannot be treated as identical node expansions. Wall timing includes the input-history replay and proof call; the reported proof clock may exclude setup. Rule counters observe public facade calls; internal WASM work inside those calls is not separately counted.

Every proved certificate was replayed with the full source prefix and every legal defensive reply in the trusted playable rules. This checks the returned mating tree, not an independent exhaustive uniqueness search.

This standalone diagnostic validates owner-bound study rows, pack profiles and complete per-candidate source prefixes. It does not revalidate the original collector terminal-game/runtime receipts or reuse cached native screening as proof. Existing PVs only order legal moves. Input hashes are checked before and after the comparison.
