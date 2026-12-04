# Controlled puzzle follow-ups

Version **0.20.2** compares the current approach with wider solution bounds and
bounded engine continuations. All data comes from the same collected games.
The current miner and its analysis-file hashes remain unchanged; its active
run can finish or resume under this version. Dependencies and native engine
are unchanged, so pulling does not require reinstalling packages.

## Recommendation after the first Pegasus results

The completed baseline spent 97.18% of recorded proof time on material and
found no verified material puzzle. Prefer the [mate-only focus plan](pegasus-puzzle-testing.md)
for this dataset. The general commands below inherit the original goals;
if the baseline included material, they repeat that work. The separate
`puzzles:focus` adapter avoids it without changing existing study files.

## Bank and exported pack

**Bank** counts every verified puzzle saved in `candidates.jsonl`. **Pack**
counts the subset currently exported to `puzzles.json`. The rounded 90/10
exclusive/ordinary target can hold verified puzzles back; the viewer's pack
size limit can also reduce an export. Nothing is removed from the bank.
For example, three exclusive puzzles and one ordinary puzzle export as three:
a four-puzzle 90% target rounds to four exclusive slots.

Compare banks as well as packs. New study exports additionally keep at most
one puzzle per parent root, preferring a verified recorded root before its
continuation finishes. Related verified alternatives remain in the bank for
inspection; extra positions along one line do not establish extra independent
tactical ideas.

## Three comparisons

1. **Baseline:** let the current 2–3-move run finish.
2. **Wider bounds:** verify those exact sampled roots with 1–5 solver moves.
3. **PV expansion:** use the same wider roots, plus a separately capped set of
   legal positions along saved mating principal variations.

A normal `puzzles:mine --min-moves 1 --max-moves 5` rerun changes the sampler's
late-game window as well as the goal bounds. The controlled command instead
freezes actual baseline decisions, with their source identities, positions
and complete histories. It reuses saved 320k-node screening only after checking
the engine, source receipts, budget, analysis implementation and rule binaries.
It reruns verification and the ordinary-movement relevance comparison.
Existing verified puzzles are not automatically accepted.

After the baseline finishes, pull `version_20` and run these separately:

```powershell
git pull --ff-only
npm.cmd run puzzles:study -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --out puzzle-results/pegasus-wide
npm.cmd run puzzles:study -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --out puzzle-results/pegasus-pv --pv
```

Use the actual baseline folder if it differs. The commands do not collect
another game. Run one study at a time; extra CPU contention can change which
proofs reach a time cap. `--limit-roots 20` makes a bounded first pilot; use the
same limit in both runs when comparing that subset. The full study examines
every frozen root even if the exported pack reaches its target size.

Ctrl+C pauses at a durable candidate boundary. Resume with the same inputs:

```powershell
npm.cmd run puzzles:study -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --resume puzzle-results/pegasus-pv
```

Omit new-study options on resume. Keep baseline/source folders unchanged and
retain the native executable. Inputs remain read only, and active baseline
locks are rejected rather than removed. The new study has its own identity,
per-candidate checksums, full histories and durable decisions.

## What PV expansion adds

The first implementation harvests **mating lines**, including mate scores
outside the requested solution range and negative scores where the opponent
is the winning side. A legal reported continuation can lead to a shorter
mate position absent from the actual game. Centipawn-only lines are not yet
used for extra nominations.

Defaults are at most **12 plies per continuation**, **two nominated descendants
per recorded root**, **four per source game**, and **240 extra positions**
globally. A deterministic round-robin allocation spreads the separate budget
across eligible games. Descendants never consume the frozen recorded-root
quota. Duplicate sampled positions, variant-free roots and repeated histories
are excluded. Illegal or terminal PV suffixes stop nomination.

Every extra candidate retains the actual source history plus an explicitly
labeled engine continuation. It receives fresh screening, native/rules move
agreement checks, bounded all-defense proof, uniqueness checks and the same
variant-relevance comparison. The principal variation is a nomination, never
a proof. Castling, en-passant, repetition and the fifty-move clock retain their
normal meanings.

## Why proofs have a time cap

Stockfish screening nodes and verifier nodes are different units. A verifier
visit can require legal-move generation, SAN calculation and a fresh board,
so its cost varies substantially by position. A node cap bounds branch visits;
it does not guarantee a short wall time. An archived material proof used
15 seconds for only 1,585 visits. At that observed rate, 500,000 visits would
take roughly 79 minutes. That extrapolation is illustrative, not a runtime
prediction for every position or computer.

The normal study inherits the baseline's **500k visits / 15 seconds** unless
the baseline used other limits. `--proof-nodes` and `--proof-ms` can change a
new study. `--proof-ms 0` disables the proof time cap while retaining the node
cap and native-engine communication watchdogs. This can take a long time;
start with a small matched subset if testing it:

```powershell
npm.cmd run puzzles:study -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --out puzzle-results/pegasus-timed-20 --limit-roots 20
npm.cmd run puzzles:study -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-fixed --out puzzle-results/pegasus-node-only-20 --limit-roots 20 --proof-ms 0
```

Main proofs and ordinary-movement comparisons each have the declared limits.
Reports distinguish time limits, node limits and other inconclusive outcomes.
A time cap withholds an unproven puzzle; it does not weaken acceptance rules.

## Compare results and review quality

Once all selected runs are stopped, build a read-only comparison:

```powershell
npm.cmd run puzzles:compare -- --run puzzle-results/pegasus-puzzles-fixed --run puzzle-results/pegasus-wide --run puzzle-results/pegasus-pv --out puzzle-results/pegasus-comparison.md
```

The report compares candidate-root coverage, verified banks, exported packs,
root-plus-goal overlap, exact-history overlap, solution lengths, relevance and
proof limits/cost. It matches position identities rather than puzzle IDs,
which can change when a certificate changes. Missing roots caused by a
changed sampler or different subset are visible.

Assess one-move puzzles separately: they may make good introductory exercises
but can inflate raw yield. Review longer solutions for clear ideas rather
than treating length as difficulty. Check the imported packs for repetition,
interesting quiet moves, understandable variant contributions and quality of
the opponent's defenses. The comparison supplies evidence for this review;
it does not assign a human puzzle-quality score.

## Verification

All 73 version-20 tests pass with the supported native engine, including the
28 new study/comparison tests. They cover frozen source and Windows CRLF
receipts, legal PV nomination, quota fairness, cached screening, exact proof
and relevance checks, parent export limits, cancellation, durable resume,
foreign-row rejection and a native mate-two-to-mate-one continuation. The
18 existing miner analysis files remain byte-identical to version 0.20.1.
