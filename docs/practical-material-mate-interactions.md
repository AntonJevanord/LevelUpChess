# Material puzzles with mating lines

The six-position [Lichess pilot](../experiments/puzzles/lichess-material-mate-six.json)
is copied from the archived CC0 600-puzzle sample. Its solutions are kept for
comparison after screening; they never choose the verifier's moves.

| Position | Archived v3 result | What happened |
| --- | --- | --- |
| `8wfch`, `Q1VGC`, `Vb695` | Unverified: mate-valued engine lines | The best move has a centipawn score; the second-ranked move loses by mate. V3 refuses to compare the different score types. |
| `37WF7` | Unverified: gain outside bound | Black's stronger `...Ke7` delays the rook gain past the third solver move. |
| `NRp9g` | Unverified: gain outside bound | Black's `...Kh7` similarly delays the material gain. The selected searches here have centipawn scores, not mate scores. |
| `Poc3m` | Rejected: no clear later move | The root `...Qxd7` is clear, but the capture audit stops before seeing that `Qxd7 Rc1+ Qd1 Rxd1#` punishes White's recapture. It then demands another 200-centipawn gap on a later move. |

Version 4 keeps the older policies and saved runs unchanged. When a centipawn
best move is paired with a **negative mate** score for the second move, it
records a categorical score separation and continues the ordinary material
audit. It never converts mate distance into centipawns. The bounded capture
audit also checks exact immediate mate at its horizon before accepting a
material stand-pat, so the `Poc3m` recapture is no longer treated as a safe
material defense. Other mixed-score arrangements remain unresolved.

Replaying the archived engine receipts gives `Poc3m` **engine-supported** with
the expected `...Qxd7` and a bounded 500-centipawn material gain. The three
mixed-score roots now select the recorded first moves, but the old runs stopped
after the first search, so the replay has no continuation receipt to finish
screening them. `37WF7` and `NRp9g` remain unverified within three solver moves
using their complete saved receipts. A fresh engine run is needed to decide
whether any of the mixed-score positions passes the material audit.

The returned [300-position v4 run](../experiments/puzzles/results/practical-material-v4-001.review.md)
has now answered that question: `8wfch` and `Q1VGC` are engine-supported,
`Vb695` is capture-supported, and `Poc3m` remains engine-supported. The newer
audit also recovers `2izAk`. `37WF7` and `NRp9g` remain unverified. The new
mate-in-one horizon scan causes one former support, `brNEy`, to reach the
3,000-visit cap; a later version should shorten that scan without rewriting
the completed v4 run.

A [report-only follow-up](../experiments/puzzles/results/practical-material-v4-3m-001.review.md)
raised the search ceiling from 250,000 to 3,000,000 nodes while retaining
depth 14. It reports 280/300 supports instead of 278/300. Without its journal,
the changed positions and actual nodes searched cannot be checked. Raising
the node ceiling alone does not ensure deeper searches when the depth limit
stays fixed.

Run the focused pilot on Windows after pulling `version_20`:

```powershell
git pull
npm.cmd run puzzles:screen:v4 -- --input experiments/puzzles/lichess-material-mate-six.json --goal material --out puzzle-results/material-mate-v4-six
```

For the full saved benchmark, use a **new** output directory:

```powershell
npm.cmd run puzzles:screen:v4 -- --input puzzle-results/lichess-600/lichess-600.json --goal material --out puzzle-results/material-v4-full
```

An `engine-supported` result means the sampled first move has a clear engine
preference and its stated material gain survives a bounded tactical audit.
It is not an all-defense proof or a playable puzzle. `37WF7` is retired from
the three-move material shortlist because its source defense `...Kd8` loses
more quickly than the engine-selected `...Ke7`. `NRp9g` can be considered
under a separate longer material or advantage goal. V3 results resume only
with `puzzles:screen:v3`.
