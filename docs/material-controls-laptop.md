# Seven-position material test

This separate test uses the archived Pegasus queen capture and the six authored
positions in [the control set](../experiments/puzzles/material-controls-001.cases.json).
It starts no games and leaves the earlier mining runs and archived controls
unchanged. The retained game-derived control keeps its complete source history;
the authored positions start at their supplied FENs. `F` is Pegasus (`NAD`).
This diagnostic exports no puzzle pack; the existing checked three-puzzle pack
remains available separately.

## Start on Windows

From the project directory on `version_20`:

```powershell
git pull
npm.cmd run puzzles:material:controls -- --check
npm.cmd run puzzles:material:controls -- --out puzzle-results/material-controls-laptop
```

The check command validates the saved inputs without starting searches. Use a
new output directory for the first run. Existing project dependencies are
enough; no build is needed for this test.

## Node-only follow-up

The [first laptop result](../experiments/puzzles/results/material-controls-laptop-001.review.md)
keeps all three one-move positives. Five two-move attempts hit the 60-second
watchdog at 4,570–5,252 visits, below their 10,000-visit ceiling. Run the next
comparison without a proof clock, keeping the visit and native budgets fixed:

```powershell
npm.cmd run puzzles:material:controls -- --out puzzle-results/material-controls-node-only --proof-ms 0
```

This uses the existing command; no code update is required. It keeps the
original output and results. Resume the new run with:

```powershell
npm.cmd run puzzles:material:controls -- --resume puzzle-results/material-controls-node-only
```

The `Qf7+` case already returned a settling/core unknown at 28.032 seconds
(restricted strategy: 8.620 seconds). The restricted `Be7+` strategy did the
same at 20.313 seconds. Their unresolved branches are independent of the
watchdog; node-only mode must not turn them into failed tactics or accepted
puzzles. Investigate that model limitation separately. Raise the visit limit
only after reviewing whether the node-only run actually reaches it.

The [completed node-only comparison](../experiments/puzzles/results/material-controls-node-only-001.review.md)
reaches the visit ceiling on all five former timeouts, with no new certificate.
The same three model/core unknowns return at identical visit counts. Matched
proof work rises from 6.04 to 11.49 reported minutes; native score/PV hints,
engine and verifier identities are unchanged.

A [restricted-strategy trace](../experiments/puzzles/results/material-settling-trace-001.md)
isolates one cause: `Qf7+ Kd4 Qxa2 Fb4` leaves White five points ahead, with
the queen attacked. `Qf2+` is a legal quiet escape; after each legal king reply,
the gain remains and no immediate opposing capture is available. The current
settling solver considers captures/promotions when not checked and therefore
cannot try that escape. It returns unknown without exhausting its four-ply
horizon. This local witness is not a full-root uniqueness certificate.

An 80k visit ceiling would allow roughly 15–20 minutes per capped question at
the observed rates; it could help work-limited branches but cannot change this
quiet-recovery rule. Test a separately versioned settling-policy improvement
before raising every question's budget again.

Native analysis uses the project's patched Fairy-Stockfish executable and
honors `FAIRY_STOCKFISH_PATH`. If selecting another copy, point it to the
patched build, for example:

```powershell
$env:FAIRY_STOCKFISH_PATH = 'D:\Chess\LevelUpChess\stockfish\fairy-stockfish-levelup_x86-64.exe'
```

For interpretable timings, pause balance runs while running the test. One
native analysis thread is the default; proof work runs serially.

## Limits and results

| Setting | Default | Meaning |
| --- | ---: | --- |
| `--nodes` | 1,000,000 | Total native search nodes per position, shared across MultiPV 3 |
| `--threads` | 1 | Native Stockfish threads; this does not parallelize the material verifier |
| `--proof-nodes` | 10,000 | Material-verifier work visits per proof question |
| `--proof-ms` | 60,000 | Proof watchdog in milliseconds; `0` disables that watchdog |

The native searches record their reached depths and all three selected lines.
Their scores and continuations guide move ordering; they do not certify a
unique material puzzle. The native and archived rules must agree on legal
moves before proof work. Skill 20 and 32 MiB hash are fixed, with no depth limit.
All seven native screens finish before proof stages start.

The material goal is at least two declared material points within one solver
move for the first three positions, or two solver moves for the remaining four.
A queen counts as nine and a Pegasus as six under this puzzle-counting policy.
These counts are distinct from Stockfish evaluation scores and fitted piece
values.

Full-root proofs examine every legal opening move and core defense, followed
by four-ply tactical settling for captures, promotions and check evasions.
They retain strict later solver uniqueness, which is stronger than the
displayed-line-only policy used by the separate mate verifier. The exact-bound
query does not establish a puzzle's minimum possible length.

If a full-root question remains unresolved, a restricted-first-move probe can
test the suggested strategy. That diagnostic never establishes uniqueness
over omitted opening moves and cannot qualify a puzzle for export. Reports
keep proved, ambiguous, negative and unresolved results distinct.

There are nineteen scheduled stage decisions: seven full-root questions, one
legacy-verifier check of the archived positive, four conditional restricted-root
questions for the two-move cases, and seven conditional ordinary-movement
comparisons. Conditional skips are saved without running a proof. Successful
strategy certificates are independently replayed.

Native nodes and proof visits measure different work. Raising `--nodes` does
not raise the proof budget. `--proof-ms 0` can let a proof run much longer, but
cannot resolve a fixed settling-horizon unknown by itself. Use a new output
directory when comparing changed limits.

Node-only mode explicitly skips the legacy cross-check: that unchanged prover
requires a positive watchdog. The exact full-root, restricted-root and
ordinary-movement checks honor the node-only setting.

## Pause and resume

Use Ctrl+C to stop. Completed searches and proof stages are retained; an
interrupted stage may need to run again. Resume with:

```powershell
npm.cmd run puzzles:material:controls -- --resume puzzle-results/material-controls-laptop
```

Resume uses the original settings and identities. Completed capped or
inconclusive stages are results too: they are not retried on resume. Keep
their directory and use a new `--out` directory for different limits.

To inspect the seven native searches before starting proofs:

```powershell
npm.cmd run puzzles:material:controls -- --out puzzle-results/material-controls-analysis --analysis-only
```

Continue that same directory with `--resume` when ready for proof work.
`--stop-after N` pauses after at most N new saved stage decisions, including
explicit conditional skips; it counts stages rather than positions.

## Files to review

The run writes its owner/settings to `controls.json`, fresh native receipts to
`screens.jsonl`, proof stages to `proofs.jsonl`, and the current summary to
`report.md`/`report.json`. Progress is updated as completed work is saved.

For review, send `report.md`, `report.json`, `controls.json`, `screens.jsonl`
and `proofs.jsonl`. Keep the complete directory locally so it stays resumable.
An unresolved result means the stated question was not certified under those
limits and rules; it does not invalidate the intended tactic.
