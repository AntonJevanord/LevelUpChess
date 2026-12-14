# Tactical checks before engine analysis

For new tests, use the [revised finisher and settling policy](practical-finishers-and-settling.md).
This page documents the original `puzzles:screen` command retained for its saved runs.

Version **0.20.15** adds a revised practical screening flow. Before every
engine request it checks every legal move for immediate mate, captures,
promotions and checks. The same check runs at later solver turns: a
mate-in-two line needs no second engine search when its last move can be
resolved exactly.

An immediate mate is accepted as unique only after the complete legal
inventory has been examined. Multiple mating moves remain ambiguous.
Draws, incomplete scans and invalid rule responses cannot produce an
exact mate result. Longer mates still use the engine's sampled defensive
line; this is not an exhaustive proof against every defense.

Captures are tactical candidates, not automatically material wins. The
root still gets an engine comparison. On later solver turns a single
adequate finishing capture can avoid another search after its bounded
recapture/check audit. Multiple adequate captures go back to the engine
and remain explicitly marked; quiet winning alternatives are not excluded
by that shortcut. Immediate mating replies and draw defenses withhold
material support. General forks and longer threats stay with Stockfish.

## Code layout

| Path | Responsibility |
| --- | --- |
| `scripts/puzzles/practical/tactical-scan.js` | Shared one-ply facts, exact immediate mates, optional make/undo and bounded cache |
| `scripts/puzzles/practical/mate-screen.js` | Mate screening and following, including exact final turns |
| `scripts/puzzles/practical/material-screen.js` | Material screening and bounded capture finishes |
| `scripts/puzzles/practical/engine.js` | Native analysis, valid MultiPV frames and complete transcripts |
| `scripts/screen-puzzles.js` | Resumable Lichess benchmark command |

The earlier `test-*.js` experiments remain available as historical
entrypoints with their original implementations. New reusable code lives
under `scripts/puzzles/practical/`, and the new command lives beside the
other project commands. Existing mining runs keep their original verifier.
This benchmark produces reports and candidates, not a browser puzzle pack.

Rule adapters provide `fen`, `turn`, `moves`, `san`, `push`, `isCheck`,
`outcome` and `dispose`. Outcomes are structured `{reason, result}` records
or `null`. An optional `undo` method lets the scan reuse a board; its FEN
must be restored after each temporary move.

## Run a small comparison

The command accepts the existing `lichess-600.json`. It filters by benchmark
goal, but supplied answers are used only for reporting after screening.
The default remains **250,000 nodes and depth 14**, stopping when either
engine limit is reached.

```powershell
git pull
npm.cmd run puzzles:screen -- --input puzzle-results/lichess-600/lichess-600.json --goal mate --check
npm.cmd run puzzles:screen -- --input puzzle-results/lichess-600/lichess-600.json --goal mate --out puzzle-results/preflight-mate --limit 25
npm.cmd run puzzles:screen -- --input puzzle-results/lichess-600/lichess-600.json --goal material --out puzzle-results/preflight-material --limit 25
```

Then continue the saved batches without repeating completed positions:

```powershell
npm.cmd run puzzles:screen -- --resume puzzle-results/preflight-mate
npm.cmd run puzzles:screen -- --resume puzzle-results/preflight-material
```

Outputs are `screening.json`, copied `inputs.json`, `results.jsonl`, and
`report.json` / `report.md`. Each completed position is durable. Ctrl+C
pauses; an interrupted position repeats on resume. Code, input, settings
and engine binary hashes must match. A changed implementation needs a new
output directory. Keep output beside the source dataset directory, rather
than inside it.

Reports show actual engine requests, exact mate finishes, capture finishes,
preflight work and elapsed time. Raw UCI lines and selected MultiPV frames
are retained. A valid earlier complete frame is usable only when its first
move agrees with final `bestmove`; bounds and mixed/incomplete frames are
withheld. A protocol timeout or abort closes the engine session before
another position can run.

The native engine starts lazily. An exact mate-in-one-only batch still
fingerprints its selected executable, but never launches it. `--check`
does not resolve or start an engine and creates no output. The command
currently benchmarks fresh standard-chess FENs. The shared libraries are
rule-adapter based and cover native Pegasus movement and Seirawan gate
notation; source-game history/profile mining remains a separate adapter.

## Validation

All **45 focused checks pass**. They cover every engine call's preflight, exact completion
of mate-in-two and mate-in-three lines, mate-distance drift, alternative
answers, recaptures, quiet mating replies, en passant, promotions, real
Pegasus A jumps, gate suffixes, make/undo, cancellation, protocol failure
and durable resume. Run `npm.cmd run test:practical-preflight`.

The 100 sampled mate-in-one positions finish as 96 unique mates and four
ambiguous roots, with zero native searches. This is a correctness and
engine-avoidance check, not a cross-machine speed comparison with the
earlier laptop runs.

## Completed batch review

The [returned 600-position benchmark](../experiments/puzzles/results/practical-preflight-001.review.md)
is archived with its owners, inputs and native transcripts. Reproduce its
rejection, quiet-move and rating tables without new engine searches:

```powershell
node scripts/review-practical-preflight-001.js --check
```

Mate screening accepts 283/300; the other seventeen reach mate but fail the
unique-answer policy. Material screening supports 135/300. Its short audit
often ends while checked and can propagate a solver-winning terminal as
unknown, then continue beyond the tactic and demand a further move gap.
These are settling-policy limitations to address in a new flow; the old
receipts and their implementations remain fixed. Neither the support rate
nor a rejected known-positive puzzle establishes general verifier accuracy.
