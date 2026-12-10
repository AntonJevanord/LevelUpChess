# Laptop material controls review

All seven native screens and nineteen stage decisions completed. The three one-move full-root controls passed again, and the archived positive also passed the legacy cross-check. Relevance remains two exclusive and one ordinary.

| Two-move position | Full-root question | Restricted-first-move strategy |
| --- | --- | --- |
| authored-03: Fxg4+ | time cap; 60.005s / 5241 visits | time cap; 60.015s / 5243 visits |
| authored-04: Qf7+ | model/horizon unknown; 28.032s / 1912 visits | model/horizon unknown; 8.620s / 601 visits |
| authored-05: Be7+ | time cap; 60.004s / 4570 visits | model/horizon unknown; 20.313s / 1512 visits |
| authored-06: Fg6+ | time cap; 60.000s / 5186 visits | time cap; 60.008s / 5252 visits |

Five exact questions reached the 60-second watchdog; none reached the 10,000-visit limit. Three other questions returned a deterministic unresolved settling/core result before the watchdog. More time alone cannot resolve those fixed-model unknowns. Every exact query entered its requested one- or two-solver-move bound. No cache hits occurred.

The seven 1M-node MultiPV 3 screens reported 17.252 seconds. Main/relevance proof stages reported 366.099 seconds and 30170 visits. These are reported wall-time costs, not CPU profiling or comparable native/proof node units.

The retained owner/source/code/rules/engine receipts and all 26 journal checksums match. Replayed 97 source-history plies, 338 selected PV plies, 319 raw native lines and four original-rule positive strategy certificates. The unchanged runner reconstructed every uploaded report field from a private temporary copy. No engine or proof search ran for this review, and original archives were not modified. Ordinary-comparison metadata was validated; its negative searches and ordinary-rule certificate were not independently rerun.

Use the existing command in a fresh output directory, changing only the watchdog first:

```powershell
npm.cmd run puzzles:material:controls -- --out puzzle-results/material-controls-node-only --proof-ms 0
```

The default 10,000-visit ceiling remains, while the legacy cross-check is explicitly skipped because its unchanged verifier requires a positive watchdog. Resume retains original settings; it does not retry completed caps. Keep the previous folder. Node-only may expose a later visit limit or the same deterministic unknown; neither is a refutation of the intended tactic.
