# Bounded puzzle-proof comparison

5/5 selected diagnostic cases examined. No native engine searches or new games.

Per verifier: 20000 work visits; 5000 ms proof cap.

Selection deliberately spans previously easy/hard ambiguity decisions, a proved mate and an unresolved case. It is not an unbiased mining-yield or speed estimate. Solver order alternates; rule initialization is warmed before timing.

| Case | Verifier | Result | Wall seconds | Reported proof seconds | Work visits | Boards | Legal-move calls | Cache hits |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 251b84461527 | original | unproven / proof-time-limit | 5.067 | 5.010 | 6327 | 417 | 290 | 0 |
| 251b84461527 | optimized | ambiguous | 3.040 | 3.016 | 1660 | 241 | 171 | 2 |
| c43bb095bf0b | optimized | unproven / proof-time-limit | 5.021 | 5.000 | 5263 | 318 | 321 | 1 |
| c43bb095bf0b | original | unproven / proof-time-limit | 5.057 | 5.008 | 3663 | 203 | 200 | 0 |
| 9f45b3385b33 | original | unproven / proof-time-limit | 5.045 | 5.011 | 4382 | 227 | 179 | 0 |
| 9f45b3385b33 | optimized | unproven / proof-time-limit | 5.035 | 5.009 | 5633 | 377 | 313 | 0 |
| 2ff0b975f87a | optimized | unproven / proof-time-limit | 5.029 | 5.008 | 3200 | 415 | 431 | 1 |
| 2ff0b975f87a | original | unproven / proof-time-limit | 5.032 | 5.010 | 3161 | 440 | 457 | 0 |
| 654aa505765b | original | unproven / proof-time-limit | 5.021 | 5.004 | 5836 | 423 | 277 | 0 |
| 654aa505765b | optimized | unproven / proof-time-limit | 5.026 | 5.008 | 2863 | 308 | 237 | 0 |

| Case | Matched conclusion |
| --- | --- |
| 251b84461527 | limited; no conclusive comparison |
| c43bb095bf0b | limited; no conclusive comparison |
| 9f45b3385b33 | limited; no conclusive comparison |
| 2ff0b975f87a | limited; no conclusive comparison |
| 654aa505765b | limited; no conclusive comparison |

A budget-limited result remains unproven. Work visits are implementation-specific checks rather than distinct positions and cannot be treated as identical node expansions. Wall timing includes the input-history replay and proof call; the reported proof clock may exclude setup. Rule counters observe public facade calls; internal WASM work inside those calls is not separately counted.

Every proved certificate was replayed with the full source prefix and every legal defensive reply in the trusted playable rules. This checks the returned mating tree, not an independent exhaustive uniqueness search.

This standalone diagnostic validates owner-bound study rows, pack profiles and complete per-candidate source prefixes. It does not revalidate the original collector terminal-game/runtime receipts or reuse cached native screening as proof. Existing PVs only order legal moves. Input hashes are checked before and after the comparison.
