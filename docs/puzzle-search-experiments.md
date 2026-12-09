# Puzzle cost and MultiPV experiments

The [saved Pegasus comparison](../experiments/puzzles/results/pegasus-pv-cost-001.review.json)
is reproducible with `python3 scripts/analysis/compare-pegasus-pv-yield.py --check`.
No source games or mining decisions change when running that analysis.

## What the expanded study bought

The earlier short study used 1,200 recorded roots, 69 PV continuations,
one-/two-move goals, a strict verifier and 500k visits / 15 seconds per proof.
It produced 46 bank entries and 23 exports with 128.592 seconds of recorded
main-proof work. The expanded study used 4,468 roots and 224 PVs, two-/five-move
bounds, the displayed-line policy and one million visits without a proof
clock. It reports 73 bank entries, 53 exports and 218,149.52 main-proof seconds.
Sampling, goal lengths, policy, caps and the export mixture all changed:
this is not a controlled measurement of the PV settings alone.

The cleaner comparison is between the two snapshots of the expanded study.
All recorded roots were already processed. Another **152 PV candidates**
added **35 bank puzzles and twenty exports**, taking **16h 13m 54s** of
reported main-proof work. Three additional source games gained exports;
all 33 previous exports remain. That is about 1.23 extra exports per reported
main-proof hour, excluding screening, relevance and overhead. Those hours
include CPU scheduling delays while the balance experiment was running.

Keep bounded PV exploration for related tactical alternatives, but do not
automatically increase every quota or mate bound again. For new tactical
families, fresh games with an economical proof pass are the next useful
breadth test. A matched pilot is needed before claiming a throughput win.

## Source skill levels

Each equal-strength cohort has eight source games; each mixed-strength
cohort has sixteen, covering both orientations of the weaker player.

| Source engines | Games | Short-study exports | Expanded exports |
| --- | ---: | ---: | ---: |
| 4 / 4 | 8 | 4 | 4 |
| 8 / 8 | 8 | 2 | 3 |
| 12 / 12 | 8 | 0 | 3 |
| 16 / 16 | 8 | 1 | 3 |
| 20 / 20 | 8 | 0 | 2 |
| 4 versus 20 | 16 | 6 | 12 |
| 8 versus 20 | 16 | 5 | 12 |
| 12 versus 20 | 16 | 4 | 7 |
| 16 versus 20 | 16 | 1 | 7 |

Higher-skill cohorts contribute more of the expanded pack. The two lowest
skills, equal or mixed, still provide 31/53 exports, versus 17/23 earlier.
These are export counts, not independent quality observations or full-bank
efficiency rates: mixed 8/20 alone supplies twelve puzzles from three games.
The new minimum excludes old mates in one, and the relevance mixture changed.
Use the full journal audit below for bank and cost breakdowns by cohort.

## First measure the expensive tail

At least 96 million of the expanded report's 120.9 million main-proof visits
occurred in the 96 candidates reaching the million-visit limit: approximately
79.4% of visits, not necessarily 79.4% of elapsed time.

| Cap on each proof separately | Existing exported main and relevance proofs fitting |
| ---: | ---: |
| 50k | 33 / 53 |
| 100k | 46 / 53 |
| 250k | 50 / 53 |
| 500k | 52 / 53 |
| 1m | 53 / 53 |

This is a retrospective receipt check, not a lower-budget rerun or predicted
pack size. The unexported bank and quota recalculation can change exports.
Both current mate-in-four exports exceed 250k main visits; retain selective
high-budget work for interesting longer tactics. All 25 exported mates in
two used fewer than 4,400 main visits.

A sensible next budget experiment is a 250k first pass followed by a declared
selection of unresolved candidates at a higher cap. Conclusive results need
no rerun. Proof state is not checkpointed: rerunning every unknown at 100k,
250k and then 1m can cost 1.35m visits for a stubborn case. Selective escalation
is essential. Existing owned runs retain their original settings; the
current focus command does not select v3 node-limited cases automatically.
Reaching a cap leaves a candidate unproven; it does not relax the acceptance
rules for puzzles that do finish verification.

Version 0.20.8 adds a read-only audit of a stopped v2 mining or v3 study
directory. Use the directory containing its `mining.json` and
`candidates.jsonl`, not the original game collector. Replace the example
study path with the one used locally:

```powershell
npm.cmd run puzzles:cost -- --run puzzle-results/pegasus-mate-pv-expanded --out reports/pegasus-cost.md
```

It writes Markdown and JSON outside the source, with recorded/PV and
skill-cohort costs, full verified-bank cap coverage, proof-work histograms
and missing telemetry. Multiple `--run` arguments compare separate runs.
It starts no engines, verifies saved identities and refuses active locks or
changed/torn journals. It does not repair, reprove or reinterpret a source.

## Parallelism and laptop resources

Native Stockfish screens candidate positions. The exhaustive mate proof is
single-threaded JavaScript using WASM board rules; its work visits are not
Stockfish search nodes. More Stockfish threads do not accelerate that proof.
`MultiPV` also means multiple candidate lines, not multiple CPU threads.

On the four-core/eight-logical-processor laptop, four balance workers plus
one proof already compete for four physical cores. Pause balance work for
timing comparisons. A future proof pool should start with two independent
processes, one native thread per process, and measured memory use. A central
candidate queue and one journal writer would avoid duplicated work. Promises
on one JavaScript thread do not create proof parallelism. The current miner
has no `--jobs` or `--threads` setting; do not start two owners on one output
or run several identical copies and count them as additional coverage.

## Start with a small MultiPV screening probe

The old `--pv-*` settings walk descendants of a saved best line. UCI
`MultiPV=3` instead evaluates three alternative moves from one root. A new,
separate probe compares MultiPV 1 and 3 on the same 24 variant-present source
positions, one broadly sampled position per game, with cohort round-robin
selection before truncation. Both arms use **80k total native nodes**,
Skill 20, one thread and 32 MiB hash. Hash is cleared before each arm and
arm order is counterbalanced.

After the source collection has stopped, run:

```powershell
git pull --ff-only
npm.cmd run puzzles:multipv -- --run puzzle-results/pegasus-source --check
npm.cmd run puzzles:multipv -- --run puzzle-results/pegasus-source --out puzzle-results/pegasus-multipv-001
```

The declaration check replays sources without engines or outputs. The pilot
performs at most 48 native analyses and no puzzle proofs. It retains exact
source profiles, histories, executable/code receipts and raw UCI lines.
Use a compatible engine through `--engine` or `FAIRY_STOCKFISH_PATH` if the
Windows bundled executable is not applicable.

For a short invocation, add `--stop-after 6`; continue with:

```powershell
npm.cmd run puzzles:multipv -- --run puzzle-results/pegasus-source --resume puzzle-results/pegasus-multipv-001
```

Keep all four output files (`probe.json`, `positions.jsonl`, `report.json`,
`report.md`). Ctrl+C retains completed searches; resume restarts only an
unfinished one. Sampling/node changes require a fresh output.

The report compares search cost, completed depths, best-move changes and
best/second-best gaps. A gap requires two exact centipawn scores at one
coherent completed depth; mate scores and bounds are not converted to cp.
Eighty thousand nodes are shared among MultiPV lines, not allocated to each.
The first pilot is not an equal-depth or matched-per-line-strength experiment.

The probe marks check/capture/recapture context rather than excluding every
position after a capture. A second-ranked move losing at least 100 engine cp
can be saved as an **unverified nomination**. That is a diagnostic threshold,
not a material value or proof of a tactical punishment. The initial probe
does not verify those positions or export puzzles.

Review this small result before adding work: a promising mistake should be
played, then its opponent's response freshly analyzed and proved with the
normal uniqueness, goal and relevance checks. Separate hanging material,
missed recaptures, forcing combinations and defensive saves into different
budgets so simple blunders do not consume the whole pack. MultiPV can also
prioritize alternative winning moves when testing ambiguity; that would be
a later matched verifier experiment, not a change to current certificates.

## Validation scope

The [first uploaded pilot report](../experiments/puzzles/results/multipv-pilot-001.review.md)
contains 24 matched positions and about ten seconds of native search work.
Mean completed depth is 13.000 for MultiPV 1 and 10.375 for MultiPV 3, with
two unverified nominations. The 846-cp case has recapture context; the 167-cp
case needs its absolute scores and second line inspected too. The later
[full-record audit](../experiments/puzzles/results/multipv-pilot-001.full.review.md)
confirms the 80k budget and all 48 saved results. The 167-cp example is a
missed improvement (+228 to +61). The 846-cp example begins with Black already
worse, but ...Fc6 creates a unique defensive rook save: one of 28 legal White
moves avoids immediate capture, versus four moves with an ordinary knight.

This calls for separate defensive goals and relevance of the unique answer,
not blanket rejection of every already-losing source. A manual study PGN is
retained. Version 0.20.9 also adds a separate, explicitly bounded rescue goal
to the viewer; the original miners retain their existing goals.
The next cheap breadth probe can reuse all 104 source games at 80k:

```powershell
npm.cmd run puzzles:multipv -- --run puzzle-results/pegasus-source --out puzzle-results/pegasus-multipv-broad-001 --max-games 104 --max-positions 104 --nodes 80000
```

That is at most 208 native analyses and no puzzle proofs. Keep the first
output unchanged. Confirm selected nominations more deeply once their actual
objective is clear; a larger best/second gap is not itself a puzzle theorem.

## Defensive puzzles

The user supports “prevent checkmate” and “prevent material loss” as less
common goals. Start with roughly 10–20% defensive puzzles in a research pack,
then adjust from human feedback. This goal mixture is separate from the
percentage requiring variant movement.

Use explicit bounded objectives. “Avoid mate in three” requires one adequate
solver move, a forced-mate witness after every wrong move, and a conclusive
check that the correct move avoids that bounded threat. It does not claim
the game can never be lost. Material defense needs the corresponding net
material objective and settling/recapture checks, so compensated sacrifices
are not rejected merely because a piece disappears.

The rook-rescue fixture has a narrower, fully enumerated objective: save the
rook from any immediate legal capture. Its first artifact was a manual PGN;
the separate 0.20.9 adapter below now exports a scored defensive pack with
its own validation, certificates and viewer instructions. Existing mate and
material-gain packs keep their semantics and fingerprints.
For defensive goals, participation and unique-answer checks must include the
failed-move witnesses: a stationary enemy can rule out alternatives without
appearing in the displayed successful line.

The new parser and probe have protocol/sampling/stop/resume tests using a
controlled fake engine and an optional native chess protocol smoke check;
the cost audit has v2/v3 ownership and telemetry fixtures. The cost tool also
reproduces the exact archived short study's
1,269 decisions, 46 bank puzzles, 23 exports, 128.592 main-proof seconds
and 16.936 relevance-proof seconds. The user pilot supplies reported native
costs; a matched verified-puzzle yield comparison remains pending. The uploaded collector copy lacks its owned
runtime directory, so it is not a substitute for the user's intact source
when running the declaration check.

```sh
npm run test:puzzle-search
```

## Five-line follow-up and playable verification (0.20.9)

The [broader upload](../experiments/puzzles/results/multipv-broad-001.review.md)
contains 104 matched roots and 208 searches. Both arms took about 35.6 native
seconds; mean coherent depth was 13.25 for one line and 10.38 for three.
There were 21 nominations, including eight missed improvements and eight
already-worse roots. These are screening suggestions, not 21 proved puzzles.

MultiPV saves every requested ranked move, score and continuation. The first
pilot nominated rank **2**, not rank 3. The next experiment uses five lines
at **160,000 total nodes**, considering ranks 2–5 independently. Twice the total
budget does not guarantee deeper lines when the number of lines also grows.
The engine does not distribute nodes equally between ranks. Compare actual
coherent depths and verified yield; do not treat screening cp as material fits.

```powershell
npm.cmd run puzzles:multipv:wide -- --probe puzzle-results/pegasus-multipv-broad-001 --check
npm.cmd run puzzles:multipv:wide -- --probe puzzle-results/pegasus-multipv-broad-001 --out puzzle-results/pegasus-multipv-five-001
```

This reuses the exact 104 selected positions, without collecting games or
repeating the one-line arm. It saves `wide.json`, `positions.jsonl`, `report.json`
and `report.md`. Native hash is cleared for each root. Exact cp gaps require a
coherent completed frame and consistent best move; bounds/mates/incomplete
frames do not become numeric gaps. An alternative must remain legal,
nonterminal and variant-present. Resume with the same `--probe` and replace
`--out` with `--resume`; Ctrl+C retains completed roots. Original probes and
miners keep their runtime files and resume identities.

Then verify the saved nominations, without repeating native searches:

```powershell
npm.cmd run puzzles:multipv:verify -- --probe puzzle-results/pegasus-multipv-five-001 --check
npm.cmd run puzzles:multipv:verify -- --probe puzzle-results/pegasus-multipv-five-001 --out puzzle-results/pegasus-multipv-five-verified-001 --max-moves 3 --proof-nodes 25000 --proof-ms 0
```

The same verifier accepts the original three-line probe directory. Defaults
are 1–2 solver moves, 25k proof visits per goal, and no time watchdog. Start
with a small batch using `--stop-after 8` if measuring cost before continuing;
resume keeps the saved proof settings. A work-limited proof is withheld. Mate
proofs cover every defense and require unique solver moves on the displayed
line. Material proofs retain the declared base-plus-level counting policy and
bounded tactical settling; scores from screening do not substitute for proof.

Outputs include durable `attempts.jsonl`, `verification-report.md/json`, and
two importable packs. `puzzles.json` contains attacking puzzles plus at most
20% defensive ones. `defensive-puzzles.json` contains the separate defensive
review bank, including when no attacking puzzle has yet passed. Neither
quota manufactures extra puzzles. Duplicate same-root/same-answer rescues
are collapsed. Completed nominations resume without repeating their proofs;
changed inputs, proof code or rules binaries require a separate output.

The first defensive goal is deliberately narrow: **save the specified piece
from an immediate capture**. It enumerates all legal solver choices and all
immediate legal captures, retaining the full original history. There must be
exactly one saving move. Promotions/castling that make tracking ambiguous,
terminal alternatives and a save allowing immediate opponent checkmate are
withheld. This is not permanent safety, avoidance of mate at greater depth,
or net-material preservation: a correct move can sacrifice a different piece.
Those broader defensive goals remain separate TODO items.

The viewer accepts these explicitly labelled schema-v2 packs, rechecks their
certificate before play, and supports hints, retry, next-puzzle navigation and
practice exports. Wrong-move capture witnesses supply participation tags, so
stationary enemy controls can matter. The ordinary-movement comparison keeps
goal exclusivity separate from variant-dependent answer uniqueness. Existing
schema-v1 mate/material packs and miner fingerprints are preserved.

The [25k progress snapshot](../experiments/puzzles/results/goal-screen-budget-001.review.md)
subsequently hit the node limit on every attacking proof examined. For the
next experiment use the separate [goal-specific screening workflow](puzzle-goal-screening.md),
which analyses each post-mistake position before choosing a proof and can
import the previous verifier's accepted bank.
