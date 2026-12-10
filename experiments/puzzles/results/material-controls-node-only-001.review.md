# Node-only material controls review

The three one-move full-root positives passed again. All four two-move roots remain unresolved: five questions now reach the visit cap and three return the same fixed-model unknowns. No new puzzle was verified. The legacy cross-check was explicitly skipped, as declared for node-only mode.

| Two-move position | Full-root question | Restricted-first-move strategy |
| --- | --- | --- |
| authored-03: Fxg4+ | visit cap; 115.401s / 10001 visits | visit cap; 115.097s / 10001 visits |
| authored-04: Qf7+ | model/horizon unknown; 29.021s / 1912 visits | model/horizon unknown; 11.275s / 601 visits |
| authored-05: Be7+ | visit cap; 128.218s / 10001 visits | model/horizon unknown; 20.908s / 1512 visits |
| authored-06: Fg6+ | visit cap; 146.965s / 10001 visits | visit cap; 116.829s / 10001 visits |

All five former time caps reached 10,001 visits, the counter value at which the 10,000-visit ceiling interrupts the next operation. Removing the clock allowed more work but no new conclusion. Qf7+ full/restricted and Be7+ restricted stopped with the same model/core unknown at exactly the same visit counts as before. No exact query recorded a cache hit.

The seven 1M-node MultiPV 3 searches reported 17.088 seconds. All main/relevance proof work reported 691.515 seconds and 54603 visits. Matched exact questions used 362.684 seconds / 29885 visits before, versus 689.430 seconds / 54398 visits now. These are reported wall-time costs, not CPU profiling or interchangeable native/proof node counts.

The engine, source, code and rules identities match the timed run. Only proofMs changed from 60000 to 0. All seven selected native scores/PVs and ordering hints are identical; raw native lines differ in performance fields. The three unchanged deterministic unknowns demonstrate a model limit rather than insufficient elapsed time.

All owner/source/code/rules/engine receipts and 26 journal checksums match. Replayed 97 history plies, 338 selected PV plies, 319 raw native lines and three original-rule positive certificates. The unchanged runner reconstructed the entire uploaded report on a temporary copy. Ordinary-comparison metadata was validated; its negative searches and ordinary-rule certificate were not independently rerun. No new engine or proof query ran, and original archives remain unchanged.

Keep both runs. Investigate the fixed settling/core unknowns and measure settling work before another blanket budget increase. This is not a refutation of any intended tactic.
