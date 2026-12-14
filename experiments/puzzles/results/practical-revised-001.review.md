# Revised practical-screen benchmark

All four uploaded report/journal files are preserved by byte/checksum manifest. Both cohorts complete 300 positions. The reviewer verifies every journal hash, reconstructs both reports, reparses 678 native search receipts and legally replays selected lines and PVs, without starting an engine. Source fields match the archived 600-puzzle dataset. New owners and copied inputs were not supplied, so this does not reconstruct their complete code/binary bindings or repeat every screening decision.

| Goal | Supported | Previous policy | Retained / gained / lost | Engine requests | Recorded work |
| --- | ---: | ---: | ---: | ---: | ---: |
| Material | 274/300 (91.3%) | 135/300 | 135 / 139 / 0 | 378 | 228.712 s |
| Mate | 299/300 (99.7%) | 283/300 | 283 / 16 / 0 | 300 | 157.513 s |

These are candidate-recovery rates on selected positive puzzles, not general verifier accuracy. Recorded times are descriptive; execution conditions and the complete new binary identity are not independently established.

## Material outcomes

Support comprises 155 engine-supported and 119 capture-supported candidates. All 274 supported opening moves match the supplied Lichess answer. Acceptance by source length is 97/100 for one move, 94/100 for two moves and 83/100 for three moves.

| Withheld reason | Count | Interpretation |
| --- | ---: | --- |
| `no-clear-engine-move` | 21 | Top two centipawn scores are less than 200 apart: seven at the root, eleven at solver turn two, three at turn three. |
| `mate-valued-engine-lines` | 3 | The runner-up has a negative mate score, while the preferred move has a positive centipawn score. The mixed-score guard withholds material support. |
| `material-target-not-stably-met-within-bound` | 2 | The selected line has not realized 200 material units after three solver turns. |

There are zero capture-visit caps, zero check-extension caps and zero `material-settling-unresolved` outcomes. The new audit used 324 check extensions. Low score separation is an answer-policy limit, not proof that a source puzzle is invalid.

The mixed-score cases are `8wfch` (best +555 cp, runner-up mate −1), `Q1VGC` (+350 cp, mate −6) and `Vb695` (+494 cp, mate −8). These are not positive mate candidates. More material-audit visits do not address this score-type limitation.

The two length-limited questions illustrate defensive-line selection:

- `37WF7`: the source line uses `...Kd8`, then `Nf7+` and `Nxh8` to gain a rook. The engine instead plays `...Ke7`, then `Qxf7+ ...Kd8 Qf6+`; the raw gain is 100 after three solver turns.
- `NRp9g`: the source's `...Rxf7` permits `Qxf7` and a 300-unit gain. The selected `...Kh7` instead leads to `Ng5`, postponing material realization; raw gain is zero at the bound.

The full withheld-ID breakdown, selected scores, PVs and audit results remain in the JSON and original journals.

## Mate outcomes

All 300 selected lines reach checkmate. The revised policy retains 283 uniquely screened lines and accepts sixteen with multiple exact final mating moves. Only `gwssC` remains `nonunique-continuation`: its selected `...Rf7` defense permits multiple earlier mate-in-two choices. A clearer equally losing defense can be useful for training, but selecting it must preserve the solver's mate horizon and keep alternative-defense evidence separate from the displayed-line policy.

Reproduce this review with `node scripts/review-practical-revised-001.js --check`. No engine or proof searches run.
