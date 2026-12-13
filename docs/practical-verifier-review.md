# Simplified puzzle screens: first review

Reviewed the user additions at `225ebcc` and the seventeen uploaded files.
The [reproducible evidence review](../experiments/puzzles/results/practical-screens-001.review.md)
retains the data, source snapshot, reconstructed summaries and matched
results. These screens are a useful direction for candidate discovery.
Their supported lines are engine evidence, rather than exhaustive proofs.

## What the runs show

The same 300 material puzzles and 300 mate puzzles were compared at two
settings. Both node and depth limits changed: 250,000 / depth 14 versus
3,000,000 / depth 20. Stockfish stops when either limit is reached.

| Matched cohort | Normal supported candidates | Deeper supported candidates | Recorded cost |
| --- | ---: | ---: | --- |
| Material, 1–3 solver moves | 178 / 300 | 191 / 300 | 4m 29s → 31m 24s |
| Mates, unique displayed lines | 247 / 300 | 240 / 300 | 1m 43s → 20m 51s |

Every supported material first move matches the Lichess solution. However,
the deeper run adds 36 supports and loses 23 earlier supports, leaving
155 supported by both. It is not simply the shallow result plus thirteen
rescues. The mate comparison similarly has 214 shared supports, 33 shallow
only and 26 deeper only. Review disagreements before treating either
budget as the definitive answer.

All 37 normal-budget mate inconclusives and 45 deeper-budget mate
inconclusives have the combined `incomplete-multipv` reason. This includes
missing pairs, bounds and other validity guards; the rejected raw pairs
were not retained, so the precise cause is unknown. Preserve those receipts
and test selecting the deepest fully valid complete pair before interpreting
these misses as insufficient engine strength.

All 600 sampled setup moves and solution lines replay legally. The sampler
correctly applies Lichess's first, opposing move before starting the puzzle.
There are 100 examples per category; the ratings are stratified, with fewer
available high-rated one-move material examples. This is a positive-example
benchmark. It measures recovery of known tactics, not the false-positive
rate on ordinary game positions. Alternative legal defenses may also
produce valid lines different from the recorded solution.

The Pegasus runs show useful additional candidate positions after changing
the side to move. A null arm asks a different question from the original
arm: it is a hypothetical position, not a legal pass in the source game.
Count source positions, derived positions and verified puzzles separately.
The source `wide.json` and actual engine binary were not supplied, so those
parts of the run identity cannot be independently reconstructed.

## Checks before export integration

- **Answer quality:** a 200cp best-versus-second gap does not establish a
  single move that wins the required material. Both moves may win. Later
  `capture-supported` answers deliberately allow low-gap alternatives;
  truncate such puzzles or accept every adequate finishing move.
- **Defensive coverage:** material lines follow one engine defense and a
  small capture tree. Quiet checks and longer tactics can escape that audit.
  Use a stronger targeted final check on shortlisted candidates and keep
  negative controls for recaptures, quiet mates and ambiguous answers.
- **Diagnostics and routing:** preserve raw scores, depth, bounds and PVs
  when a material screen encounters mate scores or incomplete MultiPV.
  Those cases should be distinguishable rather than sharing one rejection.
- **Mate length:** the displayed line must agree with the advertised mate
  distance. The current follower can accept a mocked sequence reporting
  mate in two but delivering mate in three. No supplied result showed this
  inconsistency; add the guard before integrating the follower.
- **Run identity:** record the engine binary hash, imported helper hashes
  and explicit settings. The recovered run keys establish the supplied
  settings/code combinations, but omit some helpers and actual engine bytes.
  Stop or restart the UCI session after a protocol timeout before resuming
  another search.

The main files are `scripts/puzzles/practical-material-verifier.js` and
`scripts/puzzles/practical-mate-screen.js`. The batch scripts supply rules,
UCI analysis and journaling. Production integration belongs in
`scripts/puzzles/mining.js` and `scripts/puzzles/goal-screen-run.js`; the
existing miner still uses `scripts/puzzles/material-proof.js`. Keep the
recorded experimental implementations available for reproduction.

The Pegasus sandbox defines only `f:NAD`. A production adapter should load
the source game's complete archived profile, including roles, promotion,
gating and engine value settings, rather than generalizing this limited
variant definition to the rest of the roster. Reuse the first MultiPV
receipt to route mate/material goals instead of analyzing both separately.

## Cheap exact mate-in-one check

The 100 mate-in-one roots contain 96 positions with one mating move and
four with several mating moves. The normal engine follower finds 90 of the
96 unique ones; its six misses report incomplete MultiPV. The deeper run
finds 88. A new optional `scripts/puzzles/practical-mate-one.js` helper
checks every legal first move directly, avoiding engine search for this
goal. It reports all mating moves and distinguishes unique and ambiguous
roots. It does not alter the recorded screens or replace longer-mate
verification.

## Next experiment

Keep the normal-budget screen as the first pass. Add negative and ambiguous
controls, then inspect a small matched sample of shallow/deep disagreements
and Pegasus original/null supports. Apply deeper analysis to that shortlist
and retain its raw receipts. Measure accepted, playable puzzles per analysis
minute and human review, rather than repeatedly raising the budget for all
600 positives. Finish the small quality checks before collecting another
large batch or changing the live miner.
