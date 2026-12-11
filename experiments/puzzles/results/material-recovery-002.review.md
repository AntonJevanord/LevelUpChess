# Material recovery 80k review

The five-position follow-up completed all fourteen stage decisions using the same copied native analyses, rules, source histories and verifier code as the 2,000-visit integration run. Its only proof-setting change was 80,000 visits per question; there was no time watchdog and no new engine search or source game. Every uploaded owner, input, stage checksum and accepted strategy validates, and both reports were reproduced on a private copy without new proof work.

| Case | Earlier 2k full-root | Recovery 80k full-root | Visits | Reported proof seconds | Restricted strategy | Movement comparison |
| --- | --- | --- | ---: | ---: | --- | --- |
| archived-positive | unproven | proved | 41356 | 485.700 | not scheduled | exclusive |
| authored-03 | unproven | unproven / proof-node-limit | 80001 | 907.428 | skipped | skipped |
| authored-04 | unproven | unproven / proof-node-limit | 80001 | 933.343 | proved | skipped |
| authored-05 | unproven | unproven / proof-node-limit | 80001 | 1001.274 | skipped | skipped |
| authored-06 | unproven | unproven / proof-node-limit | 80001 | 1002.409 | skipped | skipped |

The archived one-move Pegasus capture is again a full-root positive under the stronger recovery policy, and its ordinary-movement counterfactual is exhaustively refuted. This retains a known exclusive puzzle rather than discovering a new one. The owned restricted Qf7+ strategy independently replayed with 20 non-capturing recovery nodes, 7 checking defenses and 76 core leaves. It does not establish uniqueness over the other legal first moves. Its full-root search considered 23 first moves before capping.

The other three two-move full-root searches exhausted their budgets within their first hinted strategy. Their restricted probes were correctly skipped to avoid repeating that same capped work. All four authored two-move questions remain unresolved: the caps are not refutations and do not establish ambiguity or absence of a tactic.

Main proof work reports 73.67 minutes / 367,751 visits. The movement counterfactual adds 0.629 seconds / 47 visits. Recorded stage wall time totals 73.79 minutes and includes 6.082 seconds of independent replay. This is reported stage cost, not a wall-clock speed comparison across machines or verifier policies.

The experiment establishes that quiet recovery works but does not yet establish efficient broad material mining. Profile branch refutation, static probes, settling horizons and board/API costs on these fixed controls before another blanket budget increase. The old miner/viewer remains unchanged, and no new puzzle pack is exported.
