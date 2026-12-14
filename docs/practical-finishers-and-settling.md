# Mating finishers and material settling

Version **0.20.16** adds a separate screening policy and updates the puzzle
player. Existing experimental runs retain their original implementations.

## More than one mating finisher

At a final mating step, the player accepts any legal move that actually
checkmates, including a different piece or promotion. This also applies to
mate-in-one roots. A wrong attempt restores the position and history.
Earlier solver moves remain fixed. Hints, reveal and piece filters retain
the pack's canonical solution; practice records the move actually played.

The revised mate screen records every exact immediate mating move in
`steps[].acceptedMoves` and a `solutionTree` with alternative terminal
choices. Multiple finishers yield `mate-line-candidate`; the old status
remains in `legacyStatus`. The tree contains the selected defensive line,
so it is not an all-defense certificate or a new importable puzzle-pack format.

The saved examples confirm:

| Puzzle | Accepted mating finishers |
| --- | --- |
| `3XeWL` | `e6f4`, `e6f8` |
| `hT6RC` | `e4e5`, `e4f4` |
| `x1P5P` | `e3f4`, `g3f4` |
| `Yj6XS` | `d1f1`, `f6f1` |

`gwssC` is a different case. Its archived line starts `g5g6 f8f7`, then
the engine reports both `g6f7` and `h5h7` as mate in two. An independent
enumeration of all legal defenses and final mates also finds `e5f7`:

| Defense after `g5g6` | Solver moves forcing mate within two |
| --- | --- |
| `f8f5` | `h5h7` |
| `f8f6` | `h5h7` |
| `f8f7` | `g6f7`, `e5f7`, `h5h7` |

This ambiguity is before the finisher and remains withheld under the
incremental policy. Lichess's `...Rf5` line is clearer for training; this
does not establish how Lichess chose it. Future generation
should select a useful displayed defense from equally losing responses,
while independently validating the tactic against other defenses. The
benchmark continues to use supplied Lichess answers only for comparison.

## Settling material without extending a finished tactic

The new material screen resolves all check evasions beyond the nominal
two-ply audit, with at most eight extra checked plies and the existing
3,000-visit budget. It distinguishes solver wins, defender wins, draws and
unknowns. An unresolved optional solver branch cannot erase a known
adequate choice; an unresolved defensive branch still withholds support.

Once the gain settles, the puzzle ends. If the audit remains unresolved
after a gain, it reports `material-settling-unresolved` at that point,
rather than continuing and demanding another uniquely best move. Root
score separation, recapture checks and immediate mate/draw defenses remain.

`KzHRQ` now accepts `a7c5` with one saved engine search and one solver move:
900 immediate material units, 800 after the bounded audit, and 35 audit
visits. No second search is needed. These are practical candidate checks;
quiet alternatives and all defenses are not exhaustively proved.

## Test the revised policy

Use new output folders; old `puzzles:screen` runs keep their old entrypoint.
The new policy, source files, input, binary and budgets are fingerprinted.

```powershell
git pull
npm.cmd run puzzles:screen:v2 -- --input puzzle-results/lichess-600/lichess-600.json --goal mate --out puzzle-results/finishers-mate --limit 25
npm.cmd run puzzles:screen:v2 -- --input puzzle-results/lichess-600/lichess-600.json --goal material --out puzzle-results/settling-material --limit 25
```

Then continue completed work without repeating it:

```powershell
npm.cmd run puzzles:screen:v2 -- --resume puzzle-results/finishers-mate
npm.cmd run puzzles:screen:v2 -- --resume puzzle-results/settling-material
```

The live miner keeps its pinned verifier until this policy passes a fresh
comparison. Tests cover the supplied mate examples, wrong answers, earlier
ambiguities, quiet evasions, recapture losses, mate/draw replies, check
cycles, bounded unknowns and durable policy-specific resume.

`npm.cmd run test:practical-revised` runs the new screening checks. Browser
changes can be built with `npm.cmd run build:browser`, which updates the
page without rebuilding the Node rules bundles used by ongoing experiments.

The later [displayed-defense fallback pilot](practical-defender-fallback.md)
has its own pinned command and does not rewrite v2 result files. Resuming an
older run still requires its originally fingerprinted source bytes.

Validation passed 57 unit checks and 13 browser checks. Both existing Node
rules bundles retain their exact bytes, and the old benchmark implementation
still matches its saved owner. Direct-file navigation was blocked by the
cloud browser's administrator policy before the page loaded; HTTP tests
exercise the rebuilt page.
