# Material recovery overnight 320k review

The five-position run completed fourteen stage decisions at 320,000 visits per question, no proof clock and the same four-ply settling horizon. Copied inputs, rules, implementation and selection match the 80k experiment; only the visit budget changed. All owner, source, stage checksums and accepted strategies validate. The uploaded JSON report reconstructs exactly on a private copy with proof and native searches forbidden. No Markdown report was uploaded; the separate reconstructed report is generated evidence.

| Case | Earlier 80k full-root | Recovery 320k full-root | Visits | Reported proof seconds | Movement comparison |
| --- | --- | --- | ---: | ---: | --- |
| archived-positive | proved | proved | 41356 | 531.952 | exclusive |
| authored-03 | unproven | unproven / proof-node-limit | 320001 | 3527.380 | skipped |
| authored-04 | unproven | proved | 137516 | 1490.013 | ordinary |
| authored-05 | unproven | unproven / proof-node-limit | 320001 | 3707.799 | skipped |
| authored-06 | unproven | unproven / proof-node-limit | 320001 | 3764.655 | skipped |

There is one new full-root two-move positive: Qf7+. Its search examined all 25 legal first moves and concluded uniqueness under the declared bounded material policy. Independent strategy replay covers 76 core leaves, 20 quiet recovery nodes and 7 checking defenses. Minimal length is not audited. The separate ordinary-movement search also proves the goal, and its strategy independently replays using chess.js after demoting the only custom piece from Pegasus NAD to ordinary N. Thus this goal is ordinary-compatible, not upgrade-exclusive; the original material accounting is retained. These are certificate replays, not repeated exhaustive uniqueness searches.

The archived one-move positive remains proved and upgrade-exclusive. The other three authored questions each exhaust 320,000 visits while still inside their first candidate strategy. Their restricted probes are skipped to avoid duplicate capped work. These remain unresolved, not refuted.

Main proof work reports 217.03 minutes / 1,138,875 visits. Movement comparisons add 15.08 minutes / 128,477 visits. Total reported proof work is 232.11 minutes; recorded stage wall time totals 232.22 minutes, including 5.636 seconds of original independent replay. Review replay time is not added to those historical costs.

The larger budget resolved one question but leaves three expensive settling searches capped, with zero cache hits. Preserve this run as a benchmark, trace the unresolved branches and profile board/API work before another blanket budget increase. The frozen miner, verifier and viewer are unchanged; this review exports no browser puzzle pack.
