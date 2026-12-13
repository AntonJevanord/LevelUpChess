# Version 20

Branch **`version_20`** begins at the **`v0.19.24`** closeout. The selected
grants are already playable: the Seirawan launch roster uses Vizier (1, blue),
Manticore (4, orange) and Chimera (6, purple); workshops offer all nine.

## Six-point army panel

The experiment uses the fifteen selected board designs and working gated
grants at costs 1–6. The recipe is one L1 + one L2 + one L3, or one L4 king
grant + one nonking L2, one L5 king grant + one nonking L1, or the L6 grant.
Normal starting capacity excludes three knights/bishops/rooks and multiple
queens or king purchases. This gives **181 + 5 + 5 + 1 = 192 armies**.

Each unordered opponent pair receives both colors. Reciprocal matrix cells
reuse those games. There are **18,336 matchups and 36,672 games per case**,
without automatic mirror controls. This is a large experiment; use bounded
invocations if useful. No games are required merely to inspect the declaration.

| Total cases | Competitive games |
| ---: | ---: |
| 1 | 36,672 |
| 8 | 293,376 |
| 16 | 586,752 |
| 32 | 1,173,504 |
| 64 | 2,347,008 |

The first case is the untouched initial position. Later totals retain that
case and add shared short ordinary-pawn prefixes. Upgraded pawns occupy c/e/g
files, while prefixes use ordinary a/b/d/f/h pawns. When a family is bought
more than once, the higher-cost piece takes its first declared home. Placements
are fixed in this experiment; no claim of placement-independent values is made.

All games use **40,000 nodes, Skill 20, one thread and 32 MiB hash**. A shared
queue assigns complete color pairs to free workers; each worker uses one
engine. Twenty-two shared profiles cover the possible grant unions with at
most seventeen custom types per profile. Native movement/value preflight
checks every profile; each actual army prefix is checked before its search.
This is not an exhaustive preflight of millions of future games.

```powershell
git fetch origin
git switch version_20
git pull --ff-only
npm.cmd ci
npm.cmd run balance:v20:armies -- --check
npm.cmd run balance:v20:armies -- --out balance-results/v20-six-point --jobs 3 --openings 1
```

For a short first session, add `--stop-after-pairs 10`: it bounds this
invocation, retaining the complete frozen schedule for later resume. It is
not a ten-pair substitute for the panel. Resume the untouched-start pass:

```powershell
npm.cmd run balance:v20:armies -- --resume balance-results/v20-six-point
```

After reviewing a completed pass, use the same directory and `--openings 8`,
then 16/32/64 if useful. The number is the total case target. Never use `--out`
to extend an existing run. Resume requires the same executable and owned code.

**q / Ctrl+C** stops now; **g** finishes active games; **p** finishes active
color pairs. Every game is appended and flushed. An interrupted game restarts;
completed games remain. There are no per-ply checkpoints. Keep the entire
output directory, including `runtime/`, profiles and `army-panel.json`.

`progress.json` refreshes every ten records. Full JSON, Markdown and CSV
reports refresh every thousand records and on exit to limit USB-disk writes.
After stopping, rebuild reports without engines or searches:

```powershell
npm.cmd run balance:v20:armies -- --report balance-results/v20-six-point
```

`matrix.csv` contains reciprocal army scores; `cells.csv` adds W/D/L, color
splits and paired coverage. Only complete same-case color pairs score.
Partial scores have unequal opponent coverage and cannot rank the roster
reliably. Equal-budget outcomes describe armies in this protocol, not material
values or individual piece Elo. Material fitting needs a separate adapter and
unequal-budget/ordinary-army anchors.

## Piece scores and partner leaderboards

Version **0.20.1** adds a read-only overview for existing or active runs:

```powershell
npm.cmd run balance:v20:report -- --run balance-results/v20-six-point --out balance-results/v20-overview.md
```

Use your actual run directory. This command reads the latest saved full
`report.json` snapshot and its frozen army declaration. It starts no engines,
replays no journals and changes no source files or locks. Repeat it to refresh
the overview; workers may have newer games until their next full-report write.
It works with the original version-20 runtime without stopping the experiment.

The overview includes **all 192 armies**, piece-presence scores and up to three
partners per piece. The earlier Markdown selection showed the top twenty plus
twenty unplayed armies, hiding losing teams in the middle. The underlying
JSON and scores retained those teams. A weighted all-army accounting check
is always 50% for complete color pairs.

Piece scores summarize teams containing each purchase; a separate contrast
excludes opponents containing the same purchase. Partner ranks exclude games
where both armies contain the same pair and require eight complete color
pairs by default. Use `--min-partner-pairs N` to change the coverage threshold.
W/D/L, color splits, army recipes and opponent coverage remain visible.
These are associations within tested armies, not isolated piece values or
proof of synergy: third purchases, placement and opponent mixtures differ.
Piece rows overlap, so their average need not be 50%.

The [initial-case review](../experiments/balance/results/v20-six-point-001.review.md)
archives 36,560 scored games across all 192 armies, with reproducible full
standings, piece summaries and common-partner contrasts. The first pass is
accepted with every piece-in-team score inside 40–60%. Keep Duchess and
Ranger unchanged; monitor Harrier and assess Matriarch/Nemesis through
puzzles and human play before changing designs. These are composition and
placement results from one case. If confirmation becomes useful, use a
smaller declared basket: moving the whole matrix from one to eight cases
adds 256,704 games. The uploaded JSON matches declared plan,
engine and settings identities and resolves 56 truncated games, each with an
excluded completed partner. Game histories and per-game reasons remain absent.

## Full-family puzzle pilot

The default collector upgrades **all four starting knights to Pegasus**.
Both sides otherwise use normal armies, with no reserves. It collects
**104 games** on eight shared cases: Skill 4/8/12/16/20 equal-strength cohorts,
plus each weaker skill against 20 in both colors. Collection uses 20k nodes;
weaker engine play only nominates positions for later strong analysis.

```powershell
npm.cmd run puzzles:collect -- --piece Pegasus --check
npm.cmd run puzzles:collect -- --out puzzle-results/pegasus-source --jobs 3
npm.cmd run puzzles:collect -- --resume puzzle-results/pegasus-source
```

Run one collection at a time alongside interactive play, or reduce workers.
Mixed-strength games use two engines per worker. Stop with q/g/p as above.
Use `--report DIRECTORY` for an offline collection summary. A different launch
board piece can be requested with `--piece NAME`; preflight its family and
prefixes first. Collection games never enter balance scores or material fits.

After collection stops, feed its exact owned histories into the existing miner:

```powershell
npm.cmd run puzzles:mine -- --run puzzle-results/pegasus-source --out puzzle-results/pegasus-puzzles --min-moves 2 --max-moves 3 --variant-share 90 --max-games 104
```

The miner also accepts the earlier original/expanded panels through repeated
`--run` arguments. Keep source directories unchanged while mining. Strong
screening and bounded mate/material certificates remain mandatory. Variant-free
roots are excluded; upgraded movement is tested against ordinary-family
counterfactuals, including stationary tactical support. The target mix remains
90% variant-specific and 10% ordinary tactics when enough verified candidates
exist. Import the resulting `puzzles.json` through **Menu → Puzzles**.

Compare verified yield and analysis cost across collection cohorts before
scaling. Mining the new army-panel format needs its own future source adapter;
the initial version-20 adapter accepts the dedicated family collector only.

## Verification of the initial tools

The initial version passes **24 focused tests** covering recipes, paired and
physical-color scores, whole-pair scheduling, q/g/p, owned-runtime resume,
engine identity, partial tails, interrupted report files and puzzle-source
validation. Native preflight passed **4,545 checks across all 22 profiles**;
the Pegasus collector passed 135 movement and eight opening checks. A bounded
two-game native protocol run produced 252 legal plies and two grant gates;
its histories replayed into the offline report. These smoke games are not
strength evidence and are not included in the declared user experiment.

Version-19 gameplay passed all 275 browser tests and the final six gated UI
checks. The broad 2,367-test unit run found five older fixture failures; the
corrected affected files then passed all 46 rechecks. The frozen scientific
balance bundle remains unchanged.

## Recover the original Pegasus mining failure

The uploaded Pegasus collection completed all **104 games** with **11,579
legal plies** and no errors. Candidate 24, `mixed-4-20_d-e_b` at ply 58,
exposed an upstream Seirawan serialization bug: capturing the last castling
rook can emit a blank rights field instead of `-`. Version 0.20.1 canonicalizes
that specific native output, retains strict input validation, and adapts old
owned collector rules without editing their captured files.

The stopped mining run has 23 analyzed candidates and no verified puzzles.
After pulling the fix, keep both old folders and use a fresh mining output:

```powershell
npm.cmd run puzzles:mine -- --run puzzle-results/pegasus-source --out puzzle-results/pegasus-puzzles-fixed --min-moves 2 --max-moves 3 --variant-share 90 --max-games 104
```

All source games are reused; only those 23 analyses repeat. Code and adapter
fingerprints changed, so the old mining identity deliberately cannot resume
under the new implementation. New mining outputs support normal `--resume`.
The ongoing army panel keeps using its original owned runtime.

## Controlled puzzle follow-ups

Version 0.20.2 adds separate `puzzles:study` and `puzzles:compare` commands for
[fixed-root and PV-expansion experiments](puzzle-continuation-study.md).
All version-0.20.1 analysis files remain byte-identical, so an active original
miner keeps its resume identity. The commands wait for a completed or paused,
unlocked baseline and reuse its games and matching saved screening results.

## Pegasus results and mate-only follow-up

Version 0.20.3 archives the [completed first collection](../experiments/puzzles/results/pegasus-mining-001.review.md)
and adds a separate `puzzles:focus` adapter. The 631 actual timeouts were 617
material and fourteen mate-in-three candidates; material consumed 97.18% of
recorded main-proof time and produced no verified puzzles. Follow the
[targeted testing plan](pegasus-puzzle-testing.md) instead of repeating all
material attempts while widening the mate bounds.

## Numbered puzzle packs

Version **0.20.4** gives imported packs their own list, replacing the practice
examples and any previously imported pack. Numbers follow the file's puzzle
order and remain stable when filters hide entries. The list groups puzzles
by source game, using labels **1a, 1b, 2a**. A game can contain unrelated
tactics as well as related versions; grouping does not classify them as one
tactical idea. The solving toolbar shows the game label and original pack
number. **Next puzzle** follows the grouped matching entries and stops at
the end instead of wrapping.

Related-position labels help distinguish longer versions, continuations and
positions from the same source game. These labels do not reveal solution
moves or establish independent tactical ideas. A mate-in-one and its longer
parent can remain available for different learning stages. Changing the
viewer does not alter existing generated packs or their mining identities.

The short/PV Pegasus study examined 1,200 recorded roots and 69 continuation
nominations. Its verified bank grew from nine recorded-position puzzles to
46 total; the rounded relevance mix and parent limit exported 23. Main-proof
work took 128.59 seconds and reached no proof time or node limits. See the
[archived study review](../experiments/puzzles/results/pegasus-short-pv-001.review.md)
for coverage, related positions and verification scope. Review independent
tactics and related variants separately before collecting more games.

### Timed practice and testing logs

**Start timed practice** freezes the matching puzzle sequence. There is no
time limit or automatic failure after a wrong move. Next records a skip;
Retry creates a separate attempt; showing the solution records a reveal.
The last solved or revealed puzzle ends the run. End run also stops it,
and returning to the game or changing packs ends it safely.

The timer counts active solving time, excluding menus, hidden tabs, manual
pauses, puzzle loading and time spent on a completed solution. Pausing also
disables move entry and hints until resumed. **Export results** downloads
`levelup-puzzle-practice-v1` JSON with puzzle IDs, original pack numbers,
game labels, source identities, positions, goals, solver move attempts,
automatic defensive replies, hints, outcomes and timings. Exporting during
a run takes a snapshot without ending it. Earlier finished runs on the same
page are included when a later run is exported. Export before closing or
reloading the page; these observations are not uploaded automatically.

Known revisits and earlier same-game exposure are logged separately. Exposure
before recording began is unknown. A clean solve means no recorded wrong
attempts, hints or prior attempt at that puzzle ID; it is not proof that the
tactic was unfamiliar. Use first encounters and familiar continuations as
separate groups when reviewing difficulty.

Validation: 100 puzzle unit checks and 13 browser cases pass, including
timed JSON export, grouped navigation, clock/menu pauses and restoring the
parked game. The 24 original mining/study/focus and frozen balance-runtime
files retain their committed bytes. Direct `file://` browser checks were
blocked by the cloud browser's administrator policy; the generated page was
tested through the local server.

## Experimental mate-proof comparison

Version **0.20.5** archives the matched exact-mate-three studies and adds a
separate [proof comparison laboratory](puzzle-proof-search.md). It tests
bounded mate existence before strict uniqueness, records ambiguity witnesses
and caches completed answers with depth and draw-history context. It is a
first AND/OR optimization prototype rather than DFPN, and existing mining
commands retain their original verifier and resume identities. Use
`npm.cmd run test:puzzle-proof` for its regression checks and
`npm.cmd run puzzles:proof-benchmark -- --help` for the bounded comparison.
All 17 targeted proof/command checks pass. The five-case diagnostic returned
two matching conclusive answers and three pairs of time-limited unknowns;
one ambiguity rejection improved from 7.14 to 2.59 seconds, while the proved
mate remained essentially tied. Existing miners have not been switched.

## Seven-position material test

Version **0.20.12** adds the separate [laptop material test](material-controls-laptop.md)
for the archived Pegasus queen capture and the six authored positions.
`puzzles:material:controls` records seven fresh MultiPV 3 searches before
bounded full-root checks, restricted-first-move diagnostics and movement
comparisons. Completed stages survive interruption; resume retains the same
settings and does not retry completed caps. It changes no archived result,
active miner or owned balance runtime. No build or new source games are needed.

## Non-capturing material continuations

Version **0.20.13** adds a separately versioned [material recovery experiment](material-recovery.md).
The solver can now retreat, check, block or make another legal quiet move
while securing a gain. Defensive checks and immediate terminal defenses are
also audited; positive strategy certificates pass independent replay.

Thirty focused checks pass. The seven-position 2,000-visit integration run
replayed both simple authored captures; five positions remain visit-limited.
A restricted two-move `Qf7+` strategy now verifies with quiet recoveries,
while its full-root uniqueness check still caps at 10,000 visits. The new
command reuses saved native analyses and supports a focused 80,000-visit,
node-only follow-up with durable progress and resume. Existing mining
commands and browser pack validation retain their earlier policy pending
review of the controlled results.

The [completed 80,000-visit follow-up](../experiments/puzzles/results/material-recovery-002.review.md)
reproduces all fourteen decisions and independently replays the known
one-move positive plus the restricted `Qf7+` strategy. All four two-move
full-root questions remain capped after about 74 minutes of proof work.
Keep this run as the profiling benchmark before raising limits or starting
broad material mining.

## Practical screens and bounded profiling

Version **0.20.14** preserves and reviews the user's [simplified screens](practical-verifier-review.md)
at `225ebcc`, including all 600 Lichess examples and the original/null
Pegasus comparisons. The normal-budget screens are the preferred first
pass: deeper work gives little additional material yield and fewer complete
mate candidates. Support labels remain distinct from exhaustive proofs.
An optional exact mate-in-one helper resolves all 96 unique roots and
identifies four ambiguous roots in the sampled mate-one group. Existing
experimental screeners and their recorded run keys are unchanged.

The separate [bounded profiler](material-recovery-profile.md) observes the
frozen recovery verifier without changing its decisions. Its first local
2,000-visit sample attributes about 92% of observed time to board creation;
retained paths and capped work counters replay. The [320k overnight review](../experiments/puzzles/results/material-recovery-003.review.md)
now establishes a complete ordinary-compatible two-move `Qf7+` puzzle,
while three other questions remain capped. Keep these results as fixed
evidence when improving the mining funnel and board adapter.

## Tactical preflights

Version **0.20.15** adds [one-ply tactical checks](practical-tactical-preflight.md)
before every engine request in the revised practical screens. Immediate
mates finish exactly at the root or later solver turns; a mate-in-two
continuation skips its final engine request. Captures, promotions and
checks are retained, bounded capture finishes remain candidate evidence,
and immediate mating/drawing defenses stop unsupported lines.

Reusable code lives in `scripts/puzzles/practical/`; `puzzles:screen`
provides separate resumable mate/material benchmarks with raw engine
transcripts and complete input/code/binary identity. Earlier experimental
files and active miner formats retain their original bytes. The 100
mate-one sample resolves as 96 unique and four ambiguous positions with
no engine process. Native Pegasus and gate-notation fixtures also pass.
