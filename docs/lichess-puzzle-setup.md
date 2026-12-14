# Defender setup moves for puzzles

Lichess presents a puzzle from the position before the opponent's mistake,
then plays that move before asking the solver to respond. The Pegasus
mate-hanger rows follow this convention: `FEN` is before `setupMove`, and
`Moves` begins with that UCI move. These rows are nominations marked
`verified: false`.

For a playable LevelUp puzzle, retain the full source history:

- `initialFen`: the source game's starting FEN;
- `initialMoves`: every move through the defender's `setupMove`;
- `setupMove`: the last move in `initialMoves`, shown on opening and retry;
- `fen`: the solver position after `setupMove`.

The browser validates that the saved history reaches `fen`, briefly shows the
board before the final defender move, then plays that move. Solver input,
hints, reveals and the practice timer wait until it completes. Existing packs
without `setupMove` open at their solver position as before. Replaying the
move is important when it creates a one-turn en passant opportunity; carrying
the earlier history also preserves repetition context.

## Screen the Pegasus hanger nominations

`puzzles:screen:hanger` joins each row to the latest completed game in the
captured Pegasus source, replays from that game's `startFen` to the row's
`gameId`/`ply`, checks the pre-move `FEN` and applies `setupMove`. It then
runs the versioned practical mate screen with the saved variant profile and a
variant-aware Fairy Stockfish engine. The suggested `Moves` line is retained
for comparison, never used to choose the answer. The output question stores
`initialFen` and the full `initialMoves` through `setupMove`, ready for later
pack construction after proof and review.

```powershell
git pull
npm.cmd run puzzles:screen:hanger -- --source puzzle-results/pegasus-source --input puzzle-results/mate-hanger-pegasus/hanger-test-expansive.jsonl --check
npm.cmd run puzzles:screen:hanger -- --source puzzle-results/pegasus-source --input puzzle-results/mate-hanger-pegasus/hanger-test-expansive.jsonl --out puzzle-results/pegasus-hanger-screen --limit 25
npm.cmd run puzzles:screen:hanger -- --resume puzzle-results/pegasus-hanger-screen
```

This command **already runs the v3 practical mate screen** for each nomination
using its captured Pegasus variant rules. `puzzles:screen:v3` is a separate
standard-chess Lichess benchmark command: its `--input` must be a benchmark
JSON file, and it cannot read `pegasus-hanger-screen` as input. The hanger
screen's `report.json` and `results.jsonl` are the results of this stage.
The completed [report-only review](../experiments/puzzles/results/pegasus-hanger-screen-001.review.md)
records 5,759 supported practical candidates from 6,672 nominations.

Use a separate output folder. The input, source, engine and screening policy
are pinned for resume. The screen reports practical **mate candidates** with
the setup move and both FENs; it does not turn a sampled engine line into an
all-defense proof or an importable puzzle pack. Human review and proof remain
separate steps.

For experimenting directly with saved games, use the
[single-game replay example](puzzle-candidate-workbench.md). Its `createProbe()`
lets you apply a hypothetical `setupMove` through `board.push(uci)` without
changing the source replay.
