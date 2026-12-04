# Bounded puzzle-proof comparison

5/5 selected diagnostic cases examined. No native engine searches or new games.

Per verifier: 50000 work visits; 15000 ms proof cap.

Selection deliberately spans previously easy/hard ambiguity decisions, a proved mate and an unresolved case. It is not an unbiased mining-yield or speed estimate. Solver order alternates; rule initialization is warmed before timing.

| Case | Verifier | Result | Wall seconds | Reported proof seconds | Work visits | Boards | Legal-move calls | Cache hits |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 251b84461527 | original | ambiguous | 7.142 | 7.097 | 8697 | 615 | 410 | 0 |
| 251b84461527 | optimized | ambiguous | 2.586 | 2.565 | 1660 | 241 | 171 | 2 |
| c43bb095bf0b | optimized | unproven / proof-time-limit | 15.027 | 15.006 | 20845 | 1248 | 1243 | 1 |
| c43bb095bf0b | original | unproven / proof-time-limit | 15.028 | 15.000 | 22091 | 1293 | 1230 | 0 |
| 9f45b3385b33 | original | unproven / proof-time-limit | 15.029 | 15.011 | 15069 | 985 | 592 | 0 |
| 9f45b3385b33 | optimized | unproven / proof-time-limit | 15.020 | 15.000 | 15255 | 1169 | 845 | 0 |
| 2ff0b975f87a | optimized | proved | 7.584 | 7.560 | 5831 | 646 | 664 | 2 |
| 2ff0b975f87a | original | proved | 7.654 | 7.630 | 5839 | 639 | 659 | 0 |
| 654aa505765b | original | unproven / proof-time-limit | 15.025 | 15.005 | 11106 | 1241 | 633 | 0 |
| 654aa505765b | optimized | unproven / proof-time-limit | 15.018 | 15.000 | 12688 | 1270 | 950 | 1 |

| Case | Matched conclusion |
| --- | --- |
| 251b84461527 | same conclusive result |
| c43bb095bf0b | limited; no conclusive comparison |
| 9f45b3385b33 | limited; no conclusive comparison |
| 2ff0b975f87a | same conclusive result |
| 654aa505765b | limited; no conclusive comparison |

A budget-limited result remains unproven. Work visits are implementation-specific checks rather than distinct positions and cannot be treated as identical node expansions. Wall timing includes the input-history replay and proof call; the reported proof clock may exclude setup. Rule counters observe public facade calls; internal WASM work inside those calls is not separately counted.

Every proved certificate was replayed with the full source prefix and every legal defensive reply in the trusted playable rules. This checks the returned mating tree, not an independent exhaustive uniqueness search.

This standalone diagnostic validates owner-bound study rows, pack profiles and complete per-candidate source prefixes. It does not revalidate the original collector terminal-game/runtime receipts or reuse cached native screening as proof. Existing PVs only order legal moves. Input hashes are checked before and after the comparison.
