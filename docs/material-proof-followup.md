# Material verification follow-up

The [first routed batch](../experiments/puzzles/results/goal-screen-001.review.md)
validates the routing machinery, but does not justify continuing the remaining
151 nomination decisions unchanged. Preserve its complete output.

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

## Contained next experiment

1. Reuse these two positions and their saved histories. Collect no new games.
   Obtain complete, separately searched continuations for the best move and
   uncertain alternative, retaining native scores and material changes.
2. Record which solver-move bound and settling phase consume proof work. The
   current material verifier starts with bound one and returns immediately on
   an unresolved branch; `maxMoves=3` does not guarantee it reaches bound three.
   A shorter unresolved bound must not masquerade as a completed longer query.
3. Benchmark move ordering beyond the root, state reuse and board-creation
   costs on identical bounded questions. The current material prover uses the
   fresh root preference, but does not follow the supplied PV deeper in search.
   It also reconstructs boards and searches many quiet core alternatives.
4. Keep fixed-move strategy checks separate from full-root uniqueness. A proof
   that one selected move works says nothing about other correct moves. Any
   changed proof or displayed-line uniqueness policy needs a separate method
   and independent certificate replay before puzzle export.

Use small fixed visit/time ceilings first, record unknowns, and compare actual
completed questions and accepted certificates. Raising every remaining task's
budget would not resolve a fixed settling horizon or uncertain alternative
evidence. Keep current owned runs resumable while testing improvements in a
separate command or experiment.
