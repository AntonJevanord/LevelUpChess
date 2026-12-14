# Longer Lichess puzzle screens

The practical mate screen is in `scripts/puzzles/practical/mate-screen-v3.js`;
the material screen is in `scripts/puzzles/practical/material-screen-v4.js`.
`scripts/screen-puzzles-long.js` runs them on standard-chess Lichess benchmark
JSON with categories `mate_1`–`mate_9` and `material_1`–`material_9`. It gives
each position the solver-move bound in its category. The older `puzzles:screen:v3`
and `puzzles:screen:v4` commands remain tied to their saved 1–3-move runs.

The [archived 2,400-puzzle CSV](../experiments/puzzles/results/lichess-long-2400-001.review.md)
has 1,200 mate and 1,200 material positions.
Every supplied setup and solution move replays legally; the mate lines end in
checkmate and the material lines gain at least 200 centipawns. For mate lengths
6–9, Lichess still uses the `mateIn5` theme. The screen uses the JSON category
and move sequence length, not that theme. The local JSON file was not uploaded,
so validate it before a run. Its `fen` must be **after** the first CSV move
(the defender's setup move), and `solution` must contain the remaining moves.

In PowerShell, set the filename to the JSON you generated:

```powershell
Get-ChildItem .\puzzle-results\lichess-2400\*.json
$benchmark = ".\puzzle-results\lichess-2400\puzzles.json" # adjust the filename shown above
npm.cmd run puzzles:screen:long -- --input $benchmark --goal mate --check
```

Start with a bounded category, then resume its same output folder:

```powershell
npm.cmd run puzzles:screen:long -- --input $benchmark --goal mate --category mate_4 --out puzzle-results/long-mate-4 --nodes 250000 --depth 20 --limit 25
npm.cmd run puzzles:screen:long -- --resume puzzle-results/long-mate-4
npm.cmd run puzzles:screen:long -- --input $benchmark --goal material --category material_4 --out puzzle-results/long-material-4 --nodes 250000 --depth 20 --limit 25
npm.cmd run puzzles:screen:long -- --resume puzzle-results/long-material-4
```

Omit `--category` to screen all selected mate or material lengths in one fresh
run, or use separate folders for each length. The input, selection, code,
engine and finite search budgets are pinned to each output. `--nodes` and
`--depth` are both limits: the engine stops when either is reached. Depth 14
cannot meet the mate screen's minimum search depth for mate-in-8 or mate-in-9;
depth 20 clears that minimum but does not guarantee a discovered mate. The
material screen also has a separate 3,000-visit tactical-audit cap, which may
withhold longer cases independently of engine nodes. Inspect a pilot's saved
search receipts and reasons before increasing budgets.

These screens nominate practical candidates. Their sampled lines do not prove
every defense or make an importable puzzle pack.
