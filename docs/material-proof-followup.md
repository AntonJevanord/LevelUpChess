# Material verification follow-up

The [first routed batch](../experiments/puzzles/results/goal-screen-001.review.md)
validates the routing machinery, but does not justify continuing the remaining
151 nomination decisions unchanged. Preserve its complete output.

## Run the focused study

Use `puzzles:material:focus` for these two archived positions. Their complete
histories are already in the repository, so no `--run` path or new games are
needed. Keep the larger routed run paused.

Check the archived inputs without native analysis, proof work or output:

```powershell
npm.cmd run puzzles:material:focus -- --check
```

Run the small study in a new directory:

```powershell
npm.cmd run puzzles:material:focus -- --out puzzle-results/material-focus-001
```

If interrupted, retain completed records and resume:

```powershell
npm.cmd run puzzles:material:focus -- --resume puzzle-results/material-focus-001
```

The study saves `focus.json`, `screens.jsonl`, `proofs.jsonl` and
`report.md`/`report.json`. It exports no puzzle pack. Review those reports
before raising any limits or returning to the larger schedule.

To inspect the new continuations before any proof work, add `--analysis-only`
to the new-output command, then use the same resume command above. The
original output settings are retained on resume.

Each position has two candidate first moves: the previously saved best move
and its alternative. The study plays each fixed first move, then runs fresh
MultiPV 2 analysis at 320k total native nodes to obtain the defender's replies.
Those native scores are explicitly from the defender's perspective. Missing
or truncated continuations remain unknown rather than failed tactics.

Twelve small proof probes compare those four fixed-move questions in three
modes:

| Mode | Question and purpose |
| --- | --- |
| Legacy verifier | Original search up to three solver moves; it may stop on a shorter unresolved bound |
| Exact bound, lexical ordering | Three solver moves directly, with the experimental cache disabled |
| Exact bound, PV ordering and cache | The same three-move bound, with deeper continuation hints and bounded state reuse |

The initial ceilings are 1,000 proof visits and a 2,000 ms watchdog **per
probe**. Setup, replay and native analysis add wall time. Work-limited results
stay unknown. The two exact-bound modes ask the same bounded question; the
legacy mode's bound policy differs, so its time is not an equivalent-query
speed comparison. The PV/cache mode tests both changes together and cannot
attribute an improvement to either one alone.

For a new output, `--nodes`, `--proof-nodes`, `--proof-ms` and `--moves` adjust
those limits; omit them on resume. This small diagnostic requires a positive
proof watchdog, unlike the older verifier's node-only option. `--stop-after N`
can pause after at most N new completed probes, from 1 to 12.

A successful fixed-first-move certificate is replayed independently, but
does not establish that other first moves fail. These are strategy and cost
diagnostics, not evidence of full-root uniqueness or release-ready puzzles.

## What the batch established

All 163 fresh screens completed in 131.829 reported native seconds. They
selected 20 material questions and no in-bound mate questions, plus ten
fixed-budget audits later in the schedule. The first twelve decisions reached
two material questions; neither was certified. Their six proof stages used
698,401 visits and 11,046,207 reported milliseconds (3h 04m 06s).

The two defensive exports are prior baseline puzzles. No new bank entry was
created. The empty mixed pack follows its defensive-share limit, rather than
indicating that the imported rescues were lost.

Every best-line native score in this sample is a centipawn score. Also, the
original five-line nomination policy required a numeric cp gap: this sample
cannot estimate mate yield for moves already reported with mate scores.
Elapsed figures are wall time, not a controlled CPU throughput comparison.

## Two questions to keep

Both legal native lines predict a gain of 300 declared material-count units
after three solver moves. These are hints, not all-defense proofs.

| Source | Best native continuation | Current verification |
| --- | --- | --- |
| `equal-8_open-c_w` | `Bxf6 Kf7 a3 Fb8 Bxd8 Fxd8` | All 25k/100k/250k stages node-limited |
| `mixed-4-20_d-e_b` | `Fb5+ Kc6 cxd5+ Qxd5 Fxd5 Kxd5` | Two caps, then unresolved settling/core branch |

`F` denotes the archived Pegasus (`NAD`). The second line is a promising
variant decoy idea. Its alternative, however, is saved only as **Qxg6**: an
immediate rook capture without a defender continuation. Its eventual gain is
unknown. Treating that incomplete alternative as nonqualifying is too weak a
reason to spend a large uniqueness-proof budget on the first move.

Across the twenty routed material questions, three have a one-ply second PV.
The next screen should extend uncertain alternatives or defer those questions;
it must not label them as losing or establish uniqueness from missing moves.

## What to decide after the study

1. Compare the separately searched best-move and alternative continuations.
   If an alternative is still truncated, retain the uncertainty rather than
   treating it as a failed tactic. Collect no new games for this comparison.
2. Inspect which solver-move bound and settling phase consume proof work. The
   current material verifier starts with bound one and returns immediately on
   an unresolved branch; `maxMoves=3` does not guarantee it reaches bound three.
   A shorter unresolved bound must not masquerade as a completed longer query.
3. Compare ordering, state reuse and board-creation metrics on the same exact
   three-move questions. The current material prover uses the
   fresh root preference, but does not follow the supplied PV deeper in search.
   It also reconstructs boards and searches many quiet core alternatives; the
   experimental modes expose those costs without changing the paused run.
4. Keep fixed-move strategy checks separate from full-root uniqueness. A proof
   that one selected move works says nothing about other correct moves. Any
   changed proof or displayed-line uniqueness policy needs a separate method
   and independent certificate replay before puzzle export.

Use small fixed visit/time ceilings first, record unknowns, and compare actual
completed questions and accepted certificates. Raising every remaining task's
budget would not resolve a fixed settling horizon or uncertain alternative
evidence. Keep current owned runs resumable while testing improvements in a
separate command or experiment.
