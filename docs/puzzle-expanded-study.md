# Expanded Pegasus puzzle study

Use the same 104 source games. Keep collection outcomes separate from puzzle
yield: related versions of one tactic are useful alternatives, not independent
discoveries. The source contains **7,574 eligible recorded positions** while
custom pieces remain, according to the original sampling receipts.

## What the proposed commands do

- `puzzles:mine` defaults to **mates and material wins**. Its current parser
  requires a positive proof time cap; `--proof-ms 0` is a study option.
- `--max-positions 4800` alone still samples at most 12 positions per game:
  nominally 1,248 across these games. Add `--positions-per-game 48`. The fair
  4,800-position allocation would actually select about **4,468** positions
  here, because some games have fewer eligible positions. Unused quotas are
  not reassigned. This is a larger sample, not an exhaustive census.
- A study has no `--subset all` option; that flag belongs to `puzzles:focus`.
- `--pv-positions 2400 --pv-per-game 16` allows at most 1,664 continuations
  across 104 games. Raising the latter to 24 removes that particular ceiling.
  Only legal descendants of saved positive mating PVs are nominated, so the
  actual count can be much lower. This does not explore arbitrary branches
  of Stockfish's search tree or generate reverse predecessors.
- Studies reuse recorded native screens but **run the root proofs again**.
  New continuation positions receive new screens and proofs. Mate and
  ordinary-movement counterfactuals each have their own declared proof limits.

## Recommended mate run

Use the [displayed-line policy](puzzle-line-policy.md) for new mate work:
unique solver decisions on the shown line, with forced mate still proved
against every defense. Command and implementation hashes are stored in the
run identity. Original and strict-fast commands remain available for their
existing experiments. A line study can use original, strict-fast or line
mining baselines with matching source, engine and implementation receipts.

First expand the recorded-position sample, keeping material proofs separate:

```powershell
npm.cmd run puzzles:mine-line -- --run puzzle-results/pegasus-source --out puzzle-results/pegasus-puzzles-expanded --goals mate --min-moves 2 --max-moves 5 --variant-share 70 --proof-ms 60000 --proof-nodes 1000000 --positions-per-game 48 --max-positions 4800 --max-puzzles 1000 --max-games 104
```

Then finish that run before freezing it as the continuation baseline:

```powershell
npm.cmd run puzzles:study-line -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-expanded --out puzzle-results/pegasus-mate-pv-expanded --min-moves 2 --max-moves 5 --pv --pv-positions 2400 --pv-per-root 8 --pv-per-game 24 --proof-ms 0 --proof-nodes 1000000
```

The first cap keeps broad verification economical. The second intentionally
removes the proof clock while retaining the million-visit limit; individual
long-mate proofs can still take a long time. Both preserve Ctrl+C and resume.
For example:

```powershell
npm.cmd run puzzles:study-line -- --run puzzle-results/pegasus-source --baseline puzzle-results/pegasus-puzzles-expanded --resume puzzle-results/pegasus-mate-pv-expanded
```

`--variant-share 70` sets the exported pack mixture, not the sampling or
verification mixture. Every verified overflow puzzle remains in the journal.
The viewer accepts at most 1,000 puzzles / 20 MiB; the exporter reduces the
pack if its byte limit is reached without deleting verified bank entries.

If the expanded miner was already started with `puzzles:mine-fast`, finish or
resume it with that command. Its completed output can still be the baseline
for `puzzles:study-line`; use a new study output instead of changing ownership.

## Material wins and runtime

The new commands use optimized **mate** existence/uniqueness and mate
relevance checks. Material verification is unchanged. In the original
1,200-position run, 640 material attempts took **2h 37m** of main-proof time;
45 mate attempts took **4m 34s**. Material hit the 15-second cap 617 times,
with no material puzzle accepted. Including material cost roughly **35.5
times** the mate-only proof work in that sample, excluding screening and
relevance. That is historical evidence, not a forecast for 2–5-move searches.

Even a 3.2× speedup across all mate proofs would save only about **2%** of
that old mixed-goal proof time. There is no measured speedup for material,
and removing its time cap could make the proposed run substantially slower.
The displayed-line policy also accepts work the strict verifier rejected, so
its whole-run time cannot be predicted from the old five-case speed test.

Before a broad material sweep, use a separate bounded pilot. Include one-move
material tactics: twelve old candidates were rejected for being too short.
The [focused recheck](../experiments/puzzles/results/pegasus-material-one-001.md)
produced **ten unique bounded one-move wins and two ambiguous positions**, in
36.15 seconds of main-proof work with no caps reached. All ten certificates
replayed successfully. Relevance, participation tags and human review remain
unfinished, so these are not yet an exported pack. This deliberately selected
subset does not predict broad material yield or longer-proof speed.

```powershell
npm.cmd run puzzles:mine -- --run puzzle-results/pegasus-source --out puzzle-results/pegasus-material-pilot --goals material --min-moves 1 --max-moves 2 --proof-ms 15000 --proof-nodes 500000 --positions-per-game 1 --max-positions 104 --max-puzzles 50 --max-games 104
```

This is one sampled root per game, not a rerun of those twelve specific
positions. Review yield, settling failures and cost before expanding it.
Material certificates use the declared counting scale and a bounded tactical
settling audit, not a proof of permanent strategic advantage.
The focused archived result can be checked without new searches with
`node scripts/review-pegasus-material-pilot.js --check`.

## Compare and playtest

```powershell
npm.cmd run puzzles:compare -- --run puzzle-results/pegasus-puzzles-fixed --run puzzle-results/pegasus-puzzles-expanded --run puzzle-results/pegasus-mate-pv-expanded --out puzzle-results/pegasus-expanded-comparison.md
```

Replace the original baseline name if different. Report recorded versus PV
yield, puzzle-family overlap, goal lengths, relevance and unresolved caps.
Changing sampling, mate bounds, verifier and quotas together does not isolate
the effect of the 1,200-position limit. The saved overlap report helps separate
new positions from changed decisions on old ones; sampling is not nested.

In the website's puzzle library, **Solution continuations** filters later
positions on another puzzle's verified line in the imported pack. It keeps
unrelated tactics from the same game. **Fewest moves first** sorts globally
while preserving stable game/puzzle labels; Next and timed practice use that
same selected order. A PV nomination alone does not establish that a puzzle
continues another exported puzzle. Human playtests still determine whether
the additional puzzles are interesting and readable.

The [33-puzzle practice snapshot](../experiments/puzzles/results/pegasus-expanded-progress-001.review.md)
has 18 clean solves and complete offline certificate/event checks. The
[latest 53-puzzle snapshot](../experiments/puzzles/results/pegasus-expanded-progress-002.review.md)
reports all recorded and PV quotas examined. Its three displayed enemy
Pegasus jump examples are ordinary under the present goal-based relevance
test: removing an extra defense can leave mate intact. Both colors are
included, but attribution and observed defensive movement are separate
questions. Existing studies keep their original classification and code.

The [cost and MultiPV experiment guide](puzzle-search-experiments.md) compares
the saved studies, provides a no-search journal cost audit and starts a small
matched MultiPV 1/3 probe. It keeps native screening nodes separate from
single-threaded proof visits and leaves current study identities intact.
