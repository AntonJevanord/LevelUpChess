# Bounded puzzle-proof comparison

5/5 selected diagnostic cases examined. No native engine searches or new games.

Per verifier: 5000000 work visits; no proof time cap.

Selection deliberately spans previously easy/hard ambiguity decisions, a proved mate and an unresolved case. It is not an unbiased mining-yield or speed estimate. Solver order alternates; rule initialization is warmed before timing.

| Case | Verifier | Result | Wall seconds | Reported proof seconds | Work visits | Boards | Legal-move calls | Cache hits |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 251b84461527 | original | ambiguous | 12.056 | 12.003 | 8697 | 615 | 410 | 0 |
| 251b84461527 | optimized | ambiguous | 5.962 | 5.919 | 1660 | 241 | 171 | 2 |
| c43bb095bf0b | optimized | ambiguous | 73.240 | 73.195 | 53499 | 3216 | 3182 | 2 |
| c43bb095bf0b | original | ambiguous | 78.182 | 78.134 | 59065 | 3490 | 3386 | 0 |
| 9f45b3385b33 | original | ambiguous | 258.646 | 258.608 | 213797 | 11218 | 7640 | 0 |
| 9f45b3385b33 | optimized | ambiguous | 130.025 | 129.993 | 92921 | 5827 | 4590 | 1 |
| 2ff0b975f87a | optimized | proved | 13.430 | 13.388 | 5831 | 646 | 664 | 2 |
| 2ff0b975f87a | original | proved | 13.114 | 13.069 | 5839 | 639 | 659 | 0 |
| 654aa505765b | original | ambiguous | 992.752 | 992.719 | 584376 | 45606 | 21689 | 0 |
| 654aa505765b | optimized | ambiguous | 197.389 | 197.343 | 113326 | 10074 | 7648 | 2 |

| Case | Matched conclusion |
| --- | --- |
| 251b84461527 | same conclusive result |
| c43bb095bf0b | same conclusive result |
| 9f45b3385b33 | same conclusive result |
| 2ff0b975f87a | same conclusive result |
| 654aa505765b | same conclusive result |

A budget-limited result remains unproven. Work visits are implementation-specific checks rather than distinct positions and cannot be treated as identical node expansions. Wall timing includes the input-history replay and proof call; the reported proof clock may exclude setup. Rule counters observe public facade calls; internal WASM work inside those calls is not separately counted.

Every proved certificate was replayed with the full source prefix and every legal defensive reply in the trusted playable rules. This checks the returned mating tree, not an independent exhaustive uniqueness search.

This standalone diagnostic validates owner-bound study rows, pack profiles and complete per-candidate source prefixes. It does not revalidate the original collector terminal-game/runtime receipts or reuse cached native screening as proof. Existing PVs only order legal moves. Input hashes are checked before and after the comparison.
