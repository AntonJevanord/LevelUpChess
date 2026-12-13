# Material recovery policy comparison

State: complete. 14/14 staged decisions. Reused 5 native MultiPV receipts; no new native searches or games.

| Position | Solver moves | Native first move | Baseline full-root | Recovery full-root | Restricted strategy | Movement comparison |
| --- | ---: | --- | --- | --- | --- | --- |
| archived-positive | 1 | d7b5 | proved | proved | not scheduled | exclusive |
| authored-03 | 2 | h6g4 | unproven (proof-node-limit) | unproven (proof-node-limit) | skipped | skipped |
| authored-04 | 2 | b7f7 | unproven (unresolved-settling-or-core-branch) | proved | skipped | ordinary |
| authored-05 | 2 | a3e7 | unproven (proof-node-limit) | unproven (proof-node-limit) | skipped | skipped |
| authored-06 | 2 | f4g6 | unproven (proof-node-limit) | unproven (proof-node-limit) | skipped | skipped |

| Position | Stage | Result | Visits | Reported seconds | Certificate replayed |
| --- | --- | --- | ---: | ---: | --- |
| archived-positive | full | proved | 41356 | 531.952 | yes |
| archived-positive | relevance | exclusive (ordinary-goal-exhaustively-refuted) | 47 | 0.595 | no proved main strategy |
| authored-03 | full | unproven (proof-node-limit) | 320001 | 3527.380 | no proved main strategy |
| authored-03 | restricted | skipped (full-cap-before-first-strategy-completed) |  | 0.000 | no proved main strategy |
| authored-03 | relevance | skipped (full-root-not-proved) |  | 0.000 | no proved main strategy |
| authored-04 | full | proved | 137516 | 1490.013 | yes |
| authored-04 | restricted | skipped (full-root-already-proved) |  | 0.000 | no proved main strategy |
| authored-04 | relevance | ordinary (ordinary-goal-still-achievable) | 128430 | 904.381 | no proved main strategy |
| authored-05 | full | unproven (proof-node-limit) | 320001 | 3707.799 | no proved main strategy |
| authored-05 | restricted | skipped (full-cap-before-first-strategy-completed) |  | 0.000 | no proved main strategy |
| authored-05 | relevance | skipped (full-root-not-proved) |  | 0.000 | no proved main strategy |
| authored-06 | full | unproven (proof-node-limit) | 320001 | 3764.655 | no proved main strategy |
| authored-06 | restricted | skipped (full-cap-before-first-strategy-completed) |  | 0.000 | no proved main strategy |
| authored-06 | relevance | skipped (full-root-not-proved) |  | 0.000 | no proved main strategy |

Method: exact-bound-material-recovery-v1. Policy: legal-solver-recovery-check-defenses-v1. Each question has 320000 verifier visits and no time watchdog. Every real recovery consumes one settling ply. Virtual static probes are not actual solver moves. Core uniqueness remains strict; recovery choices need existence, not uniqueness. The core bound is exact and minimum length is not audited.

The independent recovery validator replays every accepted main strategy with source history, rights, clocks, repetition, material counts and all required defenses. Restricted-first-move certificates do not establish full-root uniqueness. The ordinary-movement comparison records a separate bounded result. Unknowns remain unresolved. No old run or browser validator is changed, and no puzzles.json is exported.

The new settling policy differs from the baseline. Visits and wall times do not establish an isolated algorithm speedup. Review positive certificates and negative/ambiguity controls before a larger experiment.
