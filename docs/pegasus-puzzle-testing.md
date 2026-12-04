# Pegasus puzzle testing

The [archived baseline review](../experiments/puzzles/results/pegasus-mining-001.review.md)
retains the five exact uploads, four accepted bank certificates and the
original report. Reproduce its read-only checks with `npm.cmd run puzzles:review-pegasus`.

## What the run establishes

| Goal | Proof attempts | Timed out | Recorded proof time | Verified bank |
| --- | ---: | ---: | ---: | ---: |
| Mate | 45 | 14 | 4m 34s | 4 |
| Material | 640 | 617 | 2h 37m | 0 |

The run examined 1,200 candidates from all 104 games. There were 631 actual
timeouts; the other eleven `unproven` results had unresolved material
settling/core branches. A timed-out candidate is not a known valid puzzle.
Five mate proofs succeeded: three exclusive puzzles, one ordinary bank-only
puzzle and one withheld because the pre-root history repeated a position.
All fourteen mate timeouts had a mate-in-three screening score.

Material accounted for **97.18%** of recorded main-proof time. Its median
timeout visited only **599** proof nodes before the 15-second cap. The
500,000-node allowance was never reached. Broadly increasing node or time
limits would not be an efficient next experiment. The native screen is broad
for material: a capture in the PV does not itself establish a unique,
settled material-winning tactic. Improve nomination or verifier performance
before another large material sweep.

## First: recheck mate timeouts only

This new adapter leaves both the original miner and version-0.20.2 study
files unchanged. It freezes the exact selected IDs in its own receipt and
always uses mate-only goals. It reuses validated cached screening; source
games and the baseline remain read only.

```powershell
git pull --ff-only
npm.cmd run puzzles:focus -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --out puzzle-results/pegasus-mate-retry
```

Defaults select the **fourteen mate timeouts**, retain the original 2–3-move
bounds and 500k proof-node cap, and allow **60 seconds per proof**. Main and
ordinary-movement relevance proofs each have this cap. This tests whether
more verification time recovers useful mates without redoing 617 material
failures. `--limit-roots 3` makes a smaller pilot; use a different output
folder for the later full batch.

Resume with the same source and baseline directories:

```powershell
npm.cmd run puzzles:focus -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --resume puzzle-results/pegasus-mate-retry
```

Omit new-run flags. Selected roots, source/engine identity, adapter hash and
proof settings remain fixed. A proof can still time out or reveal alternative
solutions; a larger allowance does not guarantee another accepted puzzle.

A separate [three-position cloud diagnostic](../experiments/puzzles/results/pegasus-mate-time-001.json)
rechecked low/middle/high-visit examples at 15 seconds and then 60 seconds.
One mating proof completed on rerun; two still reached the 60-second cap.
The successful rerun itself took 12.6 seconds, showing warm-up/order effects:
this is not an isolated estimate of the time-cap change or a laptop runtime
forecast. Relevance and pack acceptance were not rechecked, so it is a
recovered mating proof rather than an additional accepted puzzle. These
results support a bounded follow-up, not a blanket increase for all failures.

## Completed node-only pilot

The [three-root laptop follow-up](../experiments/puzzles/results/pegasus-node-only-001.review.md)
removed the proof time cap while retaining 500k visits. All three prior
timeouts resolved: two were ambiguous and one was a valid **ordinary** mate
in three. Main proofs took **5m 31s** total; none reached the node cap.
The longest needed 217 seconds to establish ambiguity. Multiple winning
solver moves can occur at the root or later in the solution.

The new ordinary mating tree survives replacing Pegasus movement with an
ordinary knight. It remains in the verified bank, but the rounded 90%
exclusive quota correctly exports an empty pack from this one-puzzle bank.
All source histories, recorded legal defenses and ordinary-demoted mating
branches replay correctly; no new engine searches were needed for review.

This supported selective `--proof-ms 0` mate-only verification, not a blanket
node-only material rerun. At that point eleven original mate timeouts remained
unchecked; the complete mate-three comparison below now covers them.
The current CLI cannot skip the completed prefix: a full fourteen-root run
would repeat these three. Keep that distinct from the next short/PV study,
which tests candidate yield rather than only giving existing roots more time.

## Completed: simpler mate-only continuations

The [short/PV study](../experiments/puzzles/results/pegasus-short-pv-001.review.md)
completed all 1,200 recorded roots and 69 continuation nominations. Recorded
positions yielded nine verified puzzles, while continuations added 37.
The bank contains 46 puzzles (28 exclusive, 18 ordinary); the parent cap and
rounded relevance target export 23. None of the 100 main proofs hit a time
or node limit. Main-proof work took 128.592 seconds, excluding screening,
source replay and the additional 16.936 seconds of recorded relevance proofs.

The 23 exported positions are distinct boards, but several share a tactical
idea or form a shorter/longer solution pair. Game groups and continuation
labels make those relationships visible. The user's 23 manual notes include
17 successes and a 20-second median, but skipped/revisited numbering prevents
reliable ID assignment. Version 0.20.4 adds timed practice with exact-ID JSON
exports to automate subsequent feedback.

Next compare independent tactical families, retaining alternative lengths
in the bank, before another larger collection. Use a fresh human sample
and record prior familiarity. The successful short/PV pass supplies no
timeout evidence that would justify raising its proof cap.

## Completed: mate-three time versus node-only comparison

The [matched comparison](../experiments/puzzles/results/pegasus-mate-three-node-only-001.review.md)
examined identical recorded roots and 27 PV candidates with exact three-move
goals. Removing the 60-second proof cap increased the verified bank from
two to six and the exclusive export from two to four. It also raised
recorded main-proof work from 34m 03s to 1h 55m 16s. The 27 previous timeouts
became 22 ambiguous decisions, four verified puzzles and one node-limited
unknown. All fourteen original recorded mate-three timeouts are now resolved:
twelve ambiguous, one ordinary mate and one exclusive mate.

The next priority is [verification and ambiguity diagnostics](puzzle-proof-search.md),
not another blanket cap increase. Version 0.20.5 adds a separate bounded
existence/uniqueness prototype and comparison command, leaving active miners
unchanged. Its first five-case diagnostic found one faster ambiguity rejection,
one essentially unchanged proof, and three cases still limited in both
verifiers. It has not established a general runtime improvement.

## Reproduce the earlier short/PV pass

The original three exports were check-first mate-in-two puzzles. The short
mate-only/PV study explored simpler examples for learning Pegasus patterns
without the expensive mate-three/four/five verification:

```powershell
npm.cmd run puzzles:focus -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --out puzzle-results/pegasus-mate-short-pv --subset all --min-moves 1 --max-moves 2 --pv
```

This examines the same frozen recorded roots and separately budgeted PV
positions, but skips all material proofs. The `all` subset inherits the
baseline's 15-second proof cap unless explicitly changed. Every extra root
still needs legal-defense, uniqueness and relevance verification. Parent-root
export limits prevent one analyzed line from filling the pack with related
finishes; all verified alternatives remain in the bank.

For the original wider comparison after reviewing proof costs, use the same
command with `--max-moves 5` and a fresh output folder. Omit `--pv` for the
recorded-root control. The node-only option `--proof-ms 0` remains available,
and the small pilot above establishes feasibility for mate-only proofs.
It does not establish a runtime bound for longer mates or material puzzles.

Use `puzzles:compare` with two or more stopped outputs to inspect overlap,
new goals, related continuations and proof cost. Compare banks as well as
90/10 exported packs. The [study guide](puzzle-continuation-study.md) explains
the shared history and independent extra-candidate budget.

## Estimating human difficulty

Use two provisional descriptions: **tactical complexity** and **variant
familiarity**. The first three examples require only two solver moves and one or two
defenses, but include rook/Pegasus sacrifices and stationary control from
NAD's added jumps. Short calculation can still demand unfamiliar recognition.
Proof visits and elapsed time do not measure human difficulty: the stationary
Pegasus example needed the fewest proof visits, yet its contribution can be
hard to notice.

Useful transparent features are solution length, defensive branches, checking
versus quiet first moves, sacrifices, plausible wrong moves and whether the
variant contribution is a moved attack or stationary support. An engine
search-budget ladder can describe computer sensitivity, but cannot by itself
supply a calibrated Chess.com-equivalent rating. Longer or slower-to-prove
puzzles are not automatically harder or better for people.

Start with broad relative labels rather than numeric Elo. Teach the NAD
movement first, then test different fresh positions using the same motifs.
Record first-attempt time, wrong moves, hints and movement-guide use, plus
whether the solver found the idea clear and enjoyable. Your own attempts can
order puzzles for you; a small pilot of roughly 5–10 solvers trying around
20 fresh puzzles each can support broad bands without a large deployment.
Repeating known solutions primarily measures memory. Keep the familiarity
component visible rather than treating every early failure as weak tactics.
