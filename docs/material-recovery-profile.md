# Material verification: code and profiling

The first improvement target is `scripts/puzzles/material-recovery-proof.js`,
the experimental verifier used by the recovery runs. Search cost and
board-operation cost need separate measurements before choosing a rewrite.

| Path | Responsibility |
| --- | --- |
| `scripts/puzzles/material-recovery-proof.js` | Exact-bound core search, quiet recoveries, defensive checks and settling |
| `scripts/puzzles/material-recovery-replay.js` | Independent replay of accepted recovery certificates |
| `scripts/balance/grant-gating.js` | Gated board creation, legal moves, notation and terminal status |
| `scripts/puzzles/material-recovery-run.js` | Saved controls, budgets, journals and resume |
| `scripts/puzzles/material-proof.js` | Older material verifier used by the main miner |
| `scripts/puzzles/mining.js` | Main candidate screening, verification, relevance and export |
| `scripts/puzzles/goal-screen-run.js` | Goal-specific nomination verification |
| `scripts/mine-puzzles.js` | `puzzles:mine` command-line arguments |

Changing the experimental recovery search does not automatically change
the main miner. A validated revision must be connected to the mining
pipeline and certificate reader. Keep earlier implementations available
for saved runs whose identities include their exact source bytes.

## Small profiling run

Version **0.20.14** adds a separate profiler. It observes the frozen verifier
in memory without changing its move order, goal, settling horizon or
acceptance rules. It measures API calls and records bounded samples of
branch paths and horizon unknowns. No new native analysis or source game
is needed, and the output is a diagnostic rather than a puzzle pack.

```powershell
npm.cmd run puzzles:material:profile -- --check
npm.cmd run puzzles:material:profile -- --case authored-03 --visits 2000 --out puzzle-results/material-profile-03
```

Use a fresh output directory. The default is 2,000 verifier visits; the
maximum is 10,000, with no proof clock. This is a restricted first-move
diagnostic and cannot establish uniqueness over omitted first moves.
Observe one failed case before collecting another large batch.

The gated rules currently regenerate legal moves inside each SAN request
and perform complete FEN validation when constructing child boards. These
are concrete code paths to measure, not yet measured speed improvements.
Preserve gate legality, en passant, promotions, checking defenses, clocks
and repetition when testing any replacement. Profiling overhead means its
elapsed time is not a direct speed comparison with the uninstrumented run.

The first retained 2,000-visit authored-03 profile took 23.4 seconds on the
cloud computer, with 21.47 seconds in 1,032 board constructions—about 92%
of its observed time. Its work counters match the earlier capped run
exactly. It also recorded 689 settling-horizon origins; faster board
handling would not remove those logical unknowns. All sixty retained paths,
including virtual probes, replay against the archived rules. The compressed
reports and source receipts are retained under
`experiments/puzzles/results/material-recovery-profile-001.*`.

This identifies repeated complete child-FEN validation as the first API
cost to address if maintaining the exact proof path. Compare validated-root
plus trusted legal child transitions on the same controls; retain ordinary
input validation and all draw/gating checks. It is one observed workload,
not a measured speedup for an alternative implementation.

The regression checks compare instrumented and original search results
and work metrics, replay retained paths and check input/output protection.
Run `npm.cmd run test:material-profile` after changes to the profiler.
