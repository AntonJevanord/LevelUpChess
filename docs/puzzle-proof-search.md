# Bounded mate proofs and proof-number search

The [matched mate-three comparison](../experiments/puzzles/results/pegasus-mate-three-node-only-001.review.md)
changed only the proof time cap: 60 seconds versus node-only, with the same
500,000-visit ceiling and identical 1,227 candidates and saved screens.

| Outcome | 60 seconds | Node-only |
| --- | ---: | ---: |
| Verified bank | 2 | 6 |
| Variant-exclusive exports | 2 | 4 |
| Ambiguous | 12 | 34 |
| Time limit reached | 27 | 0 |
| Node limit reached | 0 | 1 |
| Main-proof time | 34m 03s | 1h 55m 16s |

Of the 27 old timeouts, 22 proved ambiguous, four became verified puzzles
and one remained unproven at the node cap. The two ordinary recoveries stay
in the bank under the rounded 90/10 export policy. Establishing the 34
ambiguity decisions consumed about **79m 32s**, more than proving the six
accepted mates. A larger cap does not guarantee another usable puzzle.

## Why mate in three can exceed 500,000 visits

Mate in three counts the solver's moves, so its longest line is five plies:
solver, defender, solver, defender, solver. The current verifier searches
bounded goals at one, three and five plies. Even 20 legal choices per ply
would give 3.2 million fifth-ply paths before pruning; this is an illustration,
not the measured branching factor of these positions.

The 500,000 setting is a maximum work allowance, not a fixed Stockfish
search. The verifier exits as soon as its bounded question is settled. Its
counter includes recursive visits, edge checks and final-ply mate probes;
it does not count 500,000 distinct board positions. Exhausting it returns
`unproven`, never a claim that no mate exists. The slowest uploaded case
reached 500,001 attempted work checks and took 22m 12s.

Finding one mating line is easier than establishing a forced, unique puzzle.
On a solver turn, at least one move must force the goal. On a defender turn,
every legal reply must lose. The existing strict puzzle policy additionally
requires one winning solver move at every solver turn, across all legal
defenses and within the remaining root bound. A second answer after a weak
defense can therefore reject a puzzle even if its main line is unique.
Optimization must keep that policy distinct from future changes to accepted
answers or puzzle presentation.

## AND/OR, PN/DFPN and predecessor positions

The existing verifier already uses AND/OR logic: a solver node is OR, and a
defender node is AND. A refuting defender reply cuts a candidate line. Checking
only forcing checks would be unsound because quiet mating keys can be unique.

[Proof-number search](https://algorithm.tamnd.com/proof-number-search/) directs
expansion toward promising proof/disproof frontiers. At an OR node its proof
number is the minimum child proof number and its disproof number is their
sum; an AND node exchanges minimum and sum.
[DFPN](https://algorithm.tamnd.com/df-pn/) uses depth-first thresholds and a
transposition table. These methods prioritize a forward search and propagate
conclusions upward. They do not automatically generate legal predecessor
positions, and proving that a mate exists still needs an additional uniqueness
test before accepting a puzzle.

Retrograde generation is a separate problem: predecessor moves may require
restoring a captured piece, promotion, en-passant state, castling/gating rights,
pockets or draw history. The safest first source of earlier positions is a
known legal game or analysis path. A mating leaf on one such path only
nominates an ancestor; all alternative defenses and solver answers still need
verification. The existing PV experiment already uses this principle for
recorded mating lines. Harvesting more search branches should be separately
capped and keep complete legal prefixes.

## Separate comparison prototype

Version **0.20.5** adds an experimental bounded AND/OR verifier. This first
prototype is **not an implementation of DFPN** and is not activated in existing
miners. It separates two jobs:

1. Establish whether the bounded forced mate exists, short-circuiting OR after
   a winning child and AND after a refuting child.
2. Only after existence is established, audit solver alternatives and every
   legal defense, producing the same strict uniqueness policy and certificate.

It memoizes completed true/false answers with full FEN, remaining plies and
the complete repetition-count context, with profile and solver isolated per
call. The cache holds at most 2,048 entries by default. A budget-limited
answer is never cached as false. Ambiguous results include the position,
legal path from the root and two winning moves, making root ambiguity
distinguishable from ambiguity later in a defensive branch.

The prototype retains the current board clone and SAN APIs. Board allocation,
legal-move generation and SAN work can still dominate runtime; the wrappers
do not expose a public reversible move API. Small positions can become slower
because existence and uniqueness now have separate passes. Measure before
integrating; do not assume a general speedup from a few examples.

The first [five-case cloud diagnostic](../experiments/puzzles/results/pegasus-proof-comparison-001.md)
used 15 seconds and 50,000 work visits per verifier. Both returned the same
conclusive answer on two cases: an ambiguity rejection took 7.14 versus
2.59 seconds, while a proved mate took 7.65 versus 7.58 seconds. Both
verifiers reached the time cap on the other three cases. This is promising
for one kind of rejection, not evidence of a general speedup.

The user's [four follow-up reports](../experiments/puzzles/results/pegasus-proof-comparison-002.review.md)
include a node-only run with a five-million ceiling in which both verifiers
completed all five cases and agreed. Their total wall time was 22m 35s versus
7m 00s, with the largest ambiguity rejection improving from 16m 33s to
3m 17s. The proved mate stayed essentially tied. Board creation fell about
67.5%, with only nine cache hits; avoiding unnecessary proof work appears
to drive most savings. These are five deliberately selected cases, and the
uploaded Markdown summaries omit the detailed JSON fingerprints and
witnesses. That evidence motivated the broader reference validation below.

The new ambiguity witness in that first case occurs four plies after the
root: the final solver turn offers two different mating moves. The opening
move passed the unique-move audit. Such a puzzle might still be useful under
a policy allowing multiple finishing mates, but that would change the
puzzle rules and require viewer support. This prototype preserves the
existing strict policy and makes the distinction inspectable.

## Run a bounded comparison

Use the completed **node-only mate-three study folder**, with its unchanged
`mining.json`, `candidates.jsonl` and `puzzles.json`:

```powershell
npm.cmd run puzzles:proof-benchmark -- --run puzzle-results/pegasus-mate-three-node-only --out puzzle-results/pegasus-proof-comparison
```

Replace the source path with its actual name if different. Defaults select
five cost-spanning diagnostic cases, giving each verifier five seconds and
20,000 work visits. For a longer comparison, use a new output folder:

```powershell
npm.cmd run puzzles:proof-benchmark -- --run puzzle-results/pegasus-mate-three-node-only --out puzzle-results/pegasus-proof-comparison-longer --proof-ms 15000 --proof-nodes 50000
```

The comparison validates owner-bound inputs, source profiles and exact legal
prefixes; it does not require a native analysis executable or revalidate the
original collector's terminal-game receipts. Saved engine PVs only order legal
moves. It alternates solver order, warms rule initialization, counts public
rule calls and replays every returned proof certificate. It creates no games
or puzzle packs, changes no source decisions and preserves existing resume
identities. Ctrl+C retains the available case results.

Compare conclusive outcomes first, then wall time and rule calls. Work-visit
counters are implementation-specific. One verifier completing while the
other reaches a cap is useful diagnostic evidence; two capped results do not
establish equal performance or a correctness disagreement.

## Selected for new mate runs in 0.20.6

The [complete reference audit](../experiments/puzzles/results/pegasus-proof-validation-001.review.md)
checked **204 questions**: all 203 previously conclusive outcomes matched,
and the one previously capped case resolved as ambiguous. Every one of the
57 returned mate certificates replayed successfully. All 32 ordinary-movement
proof comparisons matched. No proof limit was reached.

Use `puzzles:mine-fast` and `puzzles:study-fast` for new work. These separate
adapters select the faster mate prover for both the main goal and mate
relevance checks. Their own hashes are included in run identities. Original
commands still resume original runs; they reject outputs owned by the new
adapters. Material proof and material relevance remain unchanged.

This is a bounded AND/OR existence and uniqueness algorithm, not a DFPN or
reverse-position generator. The earlier five-case 3.2× timing result is
promising for hard ambiguity searches, not a whole-miner forecast. The larger
audit reused old exhaustive answers, so its 25m 56s runtime cannot be compared
directly with historical timings on another machine.

The [expanded Pegasus guide](puzzle-expanded-study.md) gives corrected commands
for more recorded positions and mating-PV continuations, plus a separate
bounded material pilot. The main miner still requires a positive proof clock;
node-only verification is available in the study command.

## Displayed-line uniqueness in 0.20.7

The user's selected policy keeps unique opening and displayed solver moves,
while allowing several wins after unplayed defenses. A separate prover and
the `puzzles:mine-line` / `puzzles:study-line` adapters preserve every old strict
implementation and receipt. The [policy guide](puzzle-line-policy.md) explains
the full defensive certificates, selected full-length line and validation.
The same 204-question comparison retained all 57 proved mates and all 119
negative controls, accepting 16 of the 28 later ambiguities without a cap.
This is an acceptance-policy change, separate from the earlier speed result.
