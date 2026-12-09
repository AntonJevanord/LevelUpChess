# Material verification follow-up

The [first routed batch](../experiments/puzzles/results/goal-screen-001.review.md)
validates the routing machinery, but does not justify continuing the remaining
151 nomination decisions unchanged. Preserve its complete output.

## Positive material controls

The [control report](../experiments/puzzles/results/material-controls-001.report.md)
starts with a retained, game-derived one-move puzzle: Black's Pegasus jumps
from d7 to b5, captures the queen and checks. Even after `axb5`, the exchange
wins three declared material points (queen nine, Pegasus six). Both the
original and exact-bound material verifiers confirm the unique first move.
Independent replay covers all four legal defenses and the settling branches;
ordinary knight movement cannot achieve the same bounded goal.

The same study includes the user's six authored positions: two claimed
one-move wins and four claimed two-move wins. Saved native MultiPV lines only
guide move ordering. Each bounded proof ranges over all legal root moves;
any extra probe restricted to the suggested first move is clearly diagnostic
and cannot enter the playable pack. Work-limited outcomes remain unknown.

Recheck the saved certificates without new searches:

```powershell
node scripts/verify-material-controls.js --check
```

Import `experiments/puzzles/results/material-controls-001.puzzles.json` from
the puzzle menu to play the fully checked subset. The control's short length
does not predict the cost of two- or three-move proofs. Use the authored
questions to expose that difference before expanding material mining.

The returned control run exports three fully checked one-move puzzles: the
archived queen capture, authored position 1 (exclusive), and authored position
2 (ordinary movement also works). All four authored two-move questions remain
unproven under the 15-second cap. Restricting the first move does not resolve
them either; position 4 also returns a fixed settling/core unknown before its
watchdog. These results do not refute the author's tactics or establish that
larger time budgets would suffice. Retain them as hard controls for profiling
and for locating conservative settling failures.

## Returned focused study

The [archived review](../experiments/puzzles/results/material-focus-001.review.md)
replays the four fresh defender searches and checks all twelve proof records.
Neither selected root currently warrants a larger material-proof budget.

Recheck the saved receipts and replay the continuations without fresh engine
searches or proof work:

```powershell
node scripts/review-material-focus-001.js --check
```

| Source | Fresh continuation evidence for winning at least two points within three solver moves | Decision |
| --- | --- | --- |
| `equal-8_open-c_w` | Both `Bxf6` and `Fxf6+` predict only one point inside the horizon; the first line's exchange occurs on solver move four | Defer: no current signal for this bounded goal |
| `mixed-4-20_d-e_b` | Both `Fb5+` and `Qxg6` predict qualifying gains | Defer: likely ambiguous for this goal |

`F` is the archived Pegasus (`NAD`). These are legal native continuations,
not exhaustive proofs that an attack fails or that two moves force a win.
Material gains use the puzzle's declared counting rule, not fitted piece
values or Stockfish's centipawn evaluation. Native child scores use the
defender-to-move perspective.

All twelve probes reached their two-second watchdog, using only 125–171 of
their 1,000 permitted visits. Every exact-bound probe entered the requested
three-move horizon and stopped during tactical settling. Each performed three
core queries and 23–89 settling queries. The four PV/cache probes used deeper
hints, but had zero cache hits. No strategy was certified and no puzzle was
exported.

The instrumentation records 712–3,262 SAN calls per probe. Capture detection
currently generates SAN for every legal move, and gated SAN repeats move
generation and temporary move execution. That identifies redundant work to
measure; call counts alone do not establish its share of elapsed time. The
capped runs also do not rank the three methods by speed, especially since the
legacy bound policy differs and PV ordering/cache changed together.

Keep the large routed run paused. The next small experiment should profile a
separately versioned verifier against a known positive material control and
negative/ambiguous controls. Test native capture detection and per-position
legal-move reuse while preserving source replay, gate validation, en passant,
promotion, check evasions, clocks and repetition. Extend incomplete native
alternatives before spending large proof budgets on other candidates. Keep
these two roots as diagnostic fixtures rather than expected puzzle successes.

## Reproduce the focused study

Use `puzzles:material:focus` for these two archived positions. Their complete
histories are already in the repository, so no `--run` path or new games are
needed. The returned run above is already complete; these commands document
its reproduction rather than a request to run it again.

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

## Why these questions were selected

The earlier saved lines suggested material gains, but the new independently
searched child continuations above supersede them for this screening decision.
Their old proof caps remain historical evidence, not failed tactics.

| Source | Best native continuation | Current verification |
| --- | --- | --- |
| `equal-8_open-c_w` | `Bxf6 Kf7 a3 Fb8 Bxd8 Fxd8` | All 25k/100k/250k stages node-limited; fresh child search inserts `...Qh5` before the exchange |
| `mixed-4-20_d-e_b` | `Fb5+ Kc6 cxd5+ Qxd5 Fxd5 Kxd5` | Two caps, then unresolved settling/core branch |

The second line contains a variant decoy idea. Its alternative was originally
saved only as **Qxg6**, an immediate rook capture with no defender continuation.
The focused study now supplies that continuation and predicts a qualifying
gain too. Treating the original incomplete alternative as nonqualifying was
too weak a reason to spend a large uniqueness-proof budget on the first move.

Across the twenty routed material questions, three have a one-ply second PV.
The next screen should extend uncertain alternatives or defer those questions;
it must not label them as losing or establish uniqueness from missing moves.

## Requirements for follow-up work

1. Compare the separately searched best-move and alternative continuations.
   If an alternative is still truncated, retain the uncertainty rather than
   treating it as a failed tactic. Collect no new games for this comparison.
2. Preserve explicit bounds and phase metrics. The original material verifier
   starts with bound one and returns immediately on
   an unresolved branch; `maxMoves=3` does not guarantee it reaches bound three.
   A shorter unresolved bound must not masquerade as a completed longer query.
3. Compare ordering, state reuse and board-creation metrics on the same exact
   bounded questions, including a known positive control. The original prover uses the
   fresh root preference, but does not follow the supplied PV deeper in search.
   It also reconstructs boards and searches many quiet core alternatives; the
   experimental modes expose those counts without changing the paused run.
4. Keep fixed-move strategy checks separate from full-root uniqueness. A proof
   that one selected move works says nothing about other correct moves. Any
   changed proof or displayed-line uniqueness policy needs a separate method
   and independent certificate replay before puzzle export.

Use small fixed visit/time ceilings first, record unknowns, and compare actual
completed questions and accepted certificates. Raising every remaining task's
budget would not resolve a fixed settling horizon or uncertain alternative
evidence. Keep current owned runs resumable while testing improvements in a
separate command or experiment.
