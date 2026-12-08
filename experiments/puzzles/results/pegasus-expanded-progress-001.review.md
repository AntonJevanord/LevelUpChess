# Expanded Pegasus progress and practice

The 7 December 2026 uploads are a progress snapshot from a still-running
study and a completed practice session. Exact source bytes are retained in
[the manifest](pegasus-expanded-progress-001.sources.json). A saved `Paused`
report does not establish that the user's resumed process stopped.

The pack has **33 puzzles**: fifteen mates in two, seventeen in three and one
in four. There are 23 variant-exclusive and ten ordinary exports, 27 recorded
roots and six PV continuations, from 22 source games. Every position contains
Pegasus (`NAD`); none contains Matriarch or Nemesis. Unused definitions in a
shared profile are not evidence that a piece appears in the puzzle.

All 33 full source histories, complete legal-defense certificates, displayed
lines through checkmate and recomputed participation tags replay correctly.
They contain **400 solver positions and 314 mating leaves**. No new uniqueness
or ordinary-movement counterfactual searches were run. The reported bank of
38 puzzles, rejected candidates and proof costs cannot be independently
reproduced without the owner and candidate journal.

## Practice

Sequence IDs, positions, goals, profile digests, accepted moves and event
counters all match the exported pack.

| Measure | Result |
| --- | ---: |
| Eventually solved | 33 / 33 |
| Clean solves | 18 / 33 |
| Hints / puzzles receiving hints | 12 / 9 |
| Wrong moves / puzzles with wrong moves | 41 / 15 |
| Skipped / revealed | 0 / 0 |
| Active time / median | 25m 02.881s / 26.319s |

| Goal | Puzzles | Clean solves | Median active time |
| --- | ---: | ---: | ---: |
| Mate in 2 | 15 | 10 | 11.660s |
| Mate in 3 | 17 | 8 | 52.418s |
| Mate in 4 | 1 | 0 | 109.197s |

The first recorded puzzle from each source game has a median of 50.892s
(nine clean solves out of 22), versus 10.214s for eleven later same-game
puzzles (nine clean). Related tactics, lengths and order differ; this is not
a controlled learning estimate. Eight full-history roots appeared in earlier
archived exports, though only seven retain the same ID. A first recorded
attempt does not establish unfamiliarity or a platform-equivalent rating.

## Progress and decisions

The supplied report records all 4,468 frozen roots examined and 72/224 PV
nominations examined, with 27 recorded and eleven continuation bank puzzles.
Its 159,715.93 seconds of main-proof work are reported telemetry, not measured
wall time or human difficulty. Sixty proofs reached the million-visit bound;
four have unresolved relevance and remain withheld. The export is smaller
than the bank because of the parent-root cap and rounded relevance mixture.

The user's feedback supports retaining the longer and branching tactical
puzzles. Keep related alternatives in the bank while selecting distinct
families for fresh human trials. Finish the active study with unchanged
settings and code.

The six-point army first pass is accepted with every piece-in-team score
inside 40–60%. Leave Duchess and Ranger unchanged. Monitor Harrier and
human-test Matriarch/Nemesis threat readability and counterplay before
changing their designs. These Pegasus puzzles do not yet supply that evidence.
The existing full-family collector supports Matriarch; Nemesis needs owned
balance sources or a separate selected-profile collector.

Reproduce this review without engines or new searches:

```sh
node scripts/review-pegasus-expanded-progress-001.js --check
```

The [machine review](pegasus-expanded-progress-001.review.json) retains
per-puzzle practice and replay results. The original pack is unchanged.
