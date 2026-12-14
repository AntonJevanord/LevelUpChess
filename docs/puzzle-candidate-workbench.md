# Inspecting Pegasus game positions

The small read-only example [replay-puzzle-game.js](../scripts/examples/replay-puzzle-game.js)
loads one completed Pegasus source game, creates its archived variant board from
`record.startFen`, and pushes the saved `record.moves` in order. It calls
`inspectPosition()` at the start, before each move, and at the final board.
Edit that function to try a nomination rule. It starts no engine and writes no
output files.

The saved moves are UCI strings. At each ply the replay does the equivalent of:

```js
const uci = record.moves[ply];
const san = board.san(uci);
board.push(uci);
```

```powershell
node scripts/examples/replay-puzzle-game.js puzzle-results/pegasus-source
node scripts/examples/replay-puzzle-game.js puzzle-results/pegasus-source GAME_ID
```

Each callback receives the current `board`, `rules`, `profile`, `record`, `ply`,
`nextMove`, `nextSan`, the saved prefix `initialMoves`, `createProbe()`, and
`afterForcedOpening`. `board.fen()`, `board.turn()`, `board.moves()` and
`board.outcome()` are available. The captured balance board has no `undo()`;
leave the replay board untouched. To try hypothetical moves, call
`createProbe()`, push trial moves on that separate board, then dispose it.
The probe replays the full saved history, including repetition context.
The example verifies the final FEN and outcome before finishing.

The experimental mate-hanger rows use `gameId`, `ply`, uppercase `FEN`,
`setupMove`, and a UCI `Moves` line. To examine a matching row inside
`inspectPosition()`, use a probe:

```js
if (row.gameId === record.id && row.ply === ply && row.FEN === board.fen()) {
  const probe = createProbe();
  try {
    if (!probe.push(row.setupMove)) throw new Error('Illegal hanger setup move');
    // Inspect probe.fen(), probe.moves(), or follow row.Moves.slice(1).
  } finally { probe.dispose(); }
}
```

The supplied hanger sample marks its rows `verified: false`; they are
nominations to screen, not accepted puzzles. The rows have no full game
history or variant profile, so join them to the source game before replay.

The production candidate path is:

| File | Job |
| --- | --- |
| [mine-puzzles.js](../scripts/mine-puzzles.js) | CLI and source loading |
| [sources.js](../scripts/puzzles/sources.js) | Load and verify the owned Pegasus collection and archived rules |
| [mining-sources.js](../scripts/puzzles/mining-sources.js) | Replay each completed game in `candidatesForMiningGame()`, make eligible positions, then apply `selectPositions()` and `sampleColor()` quotas |
| [mining.js](../scripts/puzzles/mining.js) | Orchestrate candidates, native screening, proof, relevance and durable results |
| [pv-candidates.js](../scripts/puzzles/pv-candidates.js) | Nominate hypothetical positions from principal variations for a separate study |

`mining.js` is the overall miner; **`mining-sources.js` is where saved moves
become candidate board positions**. The current miner skips the forced opening,
the terminal position and positions without a custom piece; it samples the
eligible positions before engine analysis. The example walks every real board
position in one game so new nomination ideas can be tried without those quotas.

If a preferred engine line fails a proposed puzzle goal, its second-ranked
line may be worth inspecting. Legally replay and independently screen that
line, including its stated move limit and final goal. A rejected preferred
line does not prove the second line is a unique solver answer. Keep such
lines as exploratory nominations until their alternatives are checked.
