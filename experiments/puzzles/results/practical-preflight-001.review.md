# Completed tactical-preflight benchmark review

All eight uploaded files are archived. Owner, input, code, engine, journal and report bindings are checked; recorded lines and search receipts are replayed without starting an engine. CSV fields match all 600 copied JSON puzzle records.

| Puzzle group | Accepted candidates | Engine searches | Recorded work |
| --- | ---: | ---: | ---: |
| mate_1 | 96/100 (96.0%) | 0 | 16.027 s |
| mate_2 | 97/100 (97.0%) | 100 | 56.938 s |
| mate_3 | 90/100 (90.0%) | 200 | 92.994 s |
| material_1 | 49/100 (49.0%) | 162 | 158.189 s |
| material_2 | 46/100 (46.0%) | 220 | 177.014 s |
| material_3 | 40/100 (40.0%) | 231 | 144.839 s |

All 300 mate rows reach checkmate on the displayed line. Four have multiple opening mates and thirteen have a nonunique continuation; 283 pass the unique displayed-line policy. There are no incomplete mate searches. Longer mates remain sampled engine evidence, not all-defense certificates.

Material support is 135/300: 71 engine-supported and 64 capture-supported. All 135 supported opening moves match the reference answer; 290/300 openings match across all outcomes. Withheld outcomes:

| Reason | Positions | Meaning |
| --- | ---: | --- |
| no-clear-engine-move | 113 | Top two centipawn evaluations differ by less than 200; seven at the root, 55 at solver turn two, 51 at turn three. This does not prove there are multiple valid puzzle answers. |
| material-target-not-stably-met-within-bound | 46 | The short tactical audit does not establish the declared gain within the continuation limit. |
| mate-valued-engine-lines | 5 | A mate score occurs in the selected engine pair; route for mate review rather than treat it as centipawn material evidence. |
| incomplete-multipv | 1 | No acceptable complete MultiPV frame consistent with final bestmove. |

None reaches the 3,000-visit capture cap. 253 rows encounter a truncated tactical horizon somewhere, including accepted rows; this flag is not itself a rejection. 138 withheld rows previously reached the raw 200-unit gain but received an unresolved audit. Their eventual failure is not evidence that the initial tactic was wrong.

The audit treats any checked horizon or terminal tactical branch as unknown, including a solver-favorable branch. It can then continue after a material win and demand a new 200-centipawn move gap. That is a stopping/settling issue to fix before raising node budgets; it is not an engine timeout.

All 297 logged immediate-gain audit values independently reproduce. 225 are unknown: 217 end while checked, and 8 encounter solver checkmate on a tactical branch but still propagate unknown. A local audit-only toggle excluding newly added noncapturing checks settles 66 of these audits across 56 puzzles. This diagnoses the horizon interaction; it does not validate disabling checks or show that the full verifier would accept those puzzles.

## Quiet moves

Here “quiet” means no capture, promotion or check. Classification uses the original supplied solver line so rejected, shortened verifier lines do not bias this comparison.

| Material category | Includes a quiet solver move | No quiet solver move |
| --- | ---: | ---: | ---: |
| material_1 | 0/0 (—) | 49/100 (49.0%) |
| material_2 | 15/36 (41.7%) | 31/64 (48.4%) |
| material_3 | 19/41 (46.3%) | 21/59 (35.6%) |
| All material | 34/77 (44.2%) | 101/223 (45.3%) |

Quiet-reference puzzles have similar overall support here. Actual accepted material lines include a quiet solver move in 23 cases, including 8 with a quiet continuation. The source contains only four quiet-solver mate puzzles, too few for a useful mate comparison. Noncapturing checks are separate from quiet moves.

If “quiet” is used more broadly to mean any noncapturing move, including checks, 58 accepted material lines contain one; 16 contain a noncapturing solver continuation after the first turn.

This is an association, not an enabled/disabled quiet-move experiment. Engine continuations can choose quiet moves; the bounded material audit still does not examine every quiet defense or exclude all quiet alternative answers.

## Rating and screening yield

| Lichess puzzle rating | Mate accepted | Material accepted |
| --- | ---: | ---: |
| <900 | 56/60 (93.3%) | 41/64 (64.1%) |
| 900–1299 | 56/60 (93.3%) | 32/64 (50.0%) |
| 1300–1699 | 58/60 (96.7%) | 27/64 (42.2%) |
| 1700–2099 | 55/60 (91.7%) | 24/63 (38.1%) |
| 2100+ | 58/60 (96.7%) | 11/45 (24.4%) |

Mate acceptance has no evident downward rating trend. Material support is lower for higher-rated puzzles overall; the length-specific rates are noisy rather than monotonic:

| Category | <900 | 900–1299 | 1300–1699 | 1700–2099 | 2100+ |
| --- | ---: | ---: | ---: | ---: | ---: |
| mate_1 | 20/20 (100.0%) | 19/20 (95.0%) | 20/20 (100.0%) | 18/20 (90.0%) | 19/20 (95.0%) |
| mate_2 | 19/20 (95.0%) | 18/20 (90.0%) | 20/20 (100.0%) | 20/20 (100.0%) | 20/20 (100.0%) |
| mate_3 | 17/20 (85.0%) | 19/20 (95.0%) | 18/20 (90.0%) | 17/20 (85.0%) | 19/20 (95.0%) |
| material_1 | 15/24 (62.5%) | 15/24 (62.5%) | 11/24 (45.8%) | 7/23 (30.4%) | 1/5 (20.0%) |
| material_2 | 13/20 (65.0%) | 12/20 (60.0%) | 6/20 (30.0%) | 10/20 (50.0%) | 5/20 (25.0%) |
| material_3 | 13/20 (65.0%) | 5/20 (25.0%) | 10/20 (50.0%) | 7/20 (35.0%) | 5/20 (25.0%) |

Most length/rating cells contain twenty selected puzzles; material_1 has only five in the highest band, with 24/24/24/23 in the lower bands. These selected positives measure recovery/yield under our policy, not precision or a human difficulty calibration. A valid database puzzle can fail our fixed gap or bounded material audit.

## Earlier normal-budget comparison

| Goal | Earlier accepted | Current accepted | Gained / lost on matching IDs |
| --- | ---: | ---: | ---: |
| mate | 247/300 (82.3%) | 283/300 (94.3%) | 36 / 0 |
| material | 178/300 (59.3%) | 135/300 (45.0%) | 25 / 68 |

The mate flow recovers 36 former incomplete results without losing an accepted ID. The material flow gains 25 and loses 68; its expanded checks/evasions and stopping behavior change the question. This is not a controlled quiet-move or runtime ablation. Preserve these receipts as the comparison baseline.

Next: instrument why material audits return unknown, handle decisive/irrelevant terminal branches by side and goal, and separate a settled tactic endpoint from a new answer-uniqueness test. Compare the changed policy on a fixed disagreement shortlist plus negative and ambiguous controls before a fresh full run.

Reproduce with `node scripts/review-practical-preflight-001.js --check`. Full per-puzzle classifications and conditional Wilson intervals are retained in the JSON; the CSV is convenient for filtering by ID, category, rating, status and quiet-move class.
