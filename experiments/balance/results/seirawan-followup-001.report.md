# Seirawan grant-design follow-up

200/200 games finalized; 200 games in complete same-opening color pairs.

Scores describe a design against its declared equal-cost opponent basket under one frozen engine protocol. Only complete same-opening color pairs score. Available scores from incomplete coverage are provisional and must not rank designs. Cost rows combine different designs and opponent baskets; they are diagnostics, not grant prices, piece Elo or a cross-cost ranking. Related pawn prefixes are not independent opening samples.

40,000 nodes, Skill 20, 1 thread and 32 MiB per worker. The ordinary royal king remains; grants are finite nonroyal reserves using optional development gates.

Pawn-only prefixes retain the original back-rank gate rights and reserves. Entry plies include the forced prefix. Opening evaluations come from the first actual search after that prefix; no additional search is run.

| Design | Cost | W / D / L | Full score | Available score | Pairs | White | Black | Deployed / scored | Mean / median entry ply |
| --- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Diagonal steps with home-rank quiet forward two | 1 | 12 / 12 / 16 | 45.00% | 45.00% | 20/20 | 57.50% | 32.50% | 40/40 | 43.7 / 41.5 |
| Diagonal steps with home-rank quiet forward one or two | 1 | 15 / 16 / 9 | 57.50% | 57.50% | 20/20 | 62.50% | 52.50% | 40/40 | 47.5 / 47.5 |
| Half-knight with forward two-square jump | 1 | 24 / 5 / 11 | 66.25% | 66.25% | 20/20 | 77.50% | 55.00% | 39/40 | 40.4 / 41.0 |
| Forward knight jumps and forward diagonal steps | 2 | 29 / 8 / 3 | 82.50% | 82.50% | 20/20 | 82.50% | 82.50% | 40/40 | 18.8 / 16.5 |
| Backward knight jumps and forward two-square king lines | 4 | 14 / 12 / 14 | 50.00% | 50.00% | 20/20 | 62.50% | 37.50% | 40/40 | 20.4 / 16.0 |

Latest truncated / aborted / error: 0 / 0 / 0. Historical error attempts: 0.

A win is one point and a draw half from the grant army’s perspective. Errors, aborted games, unpaired completions and total-ply truncations are unscored. Full scores require complete declared coverage. Read opening and opponent rows before choosing a design; this screen does not fit material values or produce confidence intervals.

## Cost coverage

Each row pools that cost’s selected designs; it does not rank costs or establish their prices.

| Cost | Designs complete | Pairs | W / D / L | Available score |
| ---: | ---: | ---: | :--- | ---: |
| 1 | 3/3 | 60/60 | 51 / 33 / 36 | 56.25% |
| 2 | 1/1 | 20/20 | 29 / 8 / 3 | 82.50% |
| 4 | 1/1 | 20/20 | 14 / 12 / 14 | 50.00% |

## Opening diagnostics

Exact centipawn values below are normalized to the grant side. Mate scores, bounds and missing scores are counted separately; evaluations never replace game results. These mixtures span different designs and costs.

| Case | Forced moves | Pairs | Exact CP samples | Mean grant CP | Mate for / against | Bounded / unavailable |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| start | (none) | 25/25 | 36 | 52.7 | 0 / 0 | 14 / 0 |
| open-e-pawns | e2e4 e7e5 | 25/25 | 37 | 24.5 | 0 / 0 | 13 / 0 |
| open-d-pawns | d2d4 d7d5 | 25/25 | 36 | 51.8 | 0 / 0 | 14 / 0 |
| open-g-pawns | g2g3 g7g6 | 25/25 | 36 | 52.7 | 0 / 0 | 14 / 0 |

## Diagonal steps with home-rank quiet forward two — cost 1

Movement: `FimfnD`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider | single-l1 | 2 / 2 / 4 | 37.50% | 37.50% | 4/4 | 50.00% | 25.00% |
| Cavalier | single-l1 | 3 / 4 / 1 | 62.50% | 62.50% | 4/4 | 75.00% | 50.00% |
| Acolyte | single-l1 | 1 / 4 / 3 | 37.50% | 37.50% | 4/4 | 62.50% | 12.50% |
| Halberdier | single-l1 | 1 / 0 / 7 | 12.50% | 12.50% | 4/4 | 25.00% | 0.00% |
| Duchess | single-l1 | 5 / 2 / 1 | 75.00% | 75.00% | 4/4 | 75.00% | 75.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 4 / 1 / 5 | 45.00% | 45.00% | 5/5 | 80.00% | 10.00% | 9 / 101.2 |
| open-e-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 70.00% | 40.00% | 9 / 103.1 |
| open-d-pawns | 3 / 2 / 5 | 40.00% | 40.00% | 5/5 | 50.00% | 30.00% | 8 / 85.6 |
| open-g-pawns | 1 / 6 / 3 | 40.00% | 40.00% | 5/5 | 30.00% | 50.00% | 9 / 90.4 |

## Diagonal steps with home-rank quiet forward one or two — cost 1

Movement: `FimfW2`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider | single-l1 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 75.00% | 50.00% |
| Cavalier | single-l1 | 3 / 5 / 0 | 68.75% | 68.75% | 4/4 | 75.00% | 62.50% |
| Acolyte | single-l1 | 2 / 6 / 0 | 62.50% | 62.50% | 4/4 | 62.50% | 62.50% |
| Halberdier | single-l1 | 3 / 1 / 4 | 43.75% | 43.75% | 4/4 | 37.50% | 50.00% |
| Duchess | single-l1 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 62.50% | 37.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 4 / 6 / 0 | 70.00% | 70.00% | 5/5 | 80.00% | 60.00% | 7 / 101.0 |
| open-e-pawns | 3 / 4 / 3 | 50.00% | 50.00% | 5/5 | 60.00% | 40.00% | 7 / 93.9 |
| open-d-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 50.00% | 60.00% | 9 / 96.9 |
| open-g-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 60.00% | 50.00% | 7 / 72.6 |

## Half-knight with forward two-square jump — cost 1

Movement: `fsNbNfD`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider | single-l1 | 5 / 1 / 2 | 68.75% | 68.75% | 4/4 | 50.00% | 87.50% |
| Cavalier | single-l1 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 62.50% | 37.50% |
| Acolyte | single-l1 | 6 / 0 / 2 | 75.00% | 75.00% | 4/4 | 100.00% | 50.00% |
| Halberdier | single-l1 | 5 / 1 / 2 | 68.75% | 68.75% | 4/4 | 100.00% | 37.50% |
| Duchess | single-l1 | 5 / 1 / 2 | 68.75% | 68.75% | 4/4 | 75.00% | 62.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 8 / 0 / 2 | 80.00% | 80.00% | 5/5 | 80.00% | 80.00% | 6 / 176.0 |
| open-e-pawns | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 60.00% | 60.00% | 4 / 126.8 |
| open-d-pawns | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 70.00% | 50.00% | 7 / 141.6 |
| open-g-pawns | 6 / 1 / 3 | 65.00% | 65.00% | 5/5 | 100.00% | 30.00% | 8 / 156.5 |

## Forward knight jumps and forward diagonal steps — cost 2

Movement: `fhNfF`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Flanker | single-l2 | 6 / 1 / 1 | 81.25% | 81.25% | 4/4 | 75.00% | 87.50% |
| Nightrider | single-l2 | 3 / 3 / 2 | 56.25% | 56.25% | 4/4 | 75.00% | 37.50% |
| Prelate | single-l2 | 6 / 2 / 0 | 87.50% | 87.50% | 4/4 | 75.00% | 100.00% |
| Wayfarer | single-l2 | 6 / 2 / 0 | 87.50% | 87.50% | 4/4 | 87.50% | 87.50% |
| Matriarch | single-l2 | 8 / 0 / 0 | 100.00% | 100.00% | 4/4 | 100.00% | 100.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 8 / 2 / 0 | 90.00% | 90.00% | 5/5 | 90.00% | 90.00% | 7 / -40.9 |
| open-e-pawns | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 50.00% | 70.00% | 8 / -15.1 |
| open-d-pawns | 8 / 2 / 0 | 90.00% | 90.00% | 5/5 | 100.00% | 80.00% | 7 / -71.3 |
| open-g-pawns | 8 / 2 / 0 | 90.00% | 90.00% | 5/5 | 90.00% | 90.00% | 7 / -40.6 |

## Backward knight jumps and forward two-square king lines — cost 4

Movement: `bhNfK2`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider + Pegasus | cyclic-l1-l3 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 50.00% | 50.00% |
| Cavalier + Crusader | cyclic-l1-l3 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 87.50% | 37.50% |
| Acolyte + Vanguard | cyclic-l1-l3 | 1 / 3 / 4 | 31.25% | 31.25% | 4/4 | 37.50% | 25.00% |
| Halberdier + Amazon | cyclic-l1-l3 | 4 / 0 / 4 | 50.00% | 50.00% | 4/4 | 100.00% | 0.00% |
| Duchess + Ranger | cyclic-l1-l3 | 2 / 5 / 1 | 56.25% | 56.25% | 4/4 | 37.50% | 75.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 3 / 6 / 1 | 60.00% | 60.00% | 5/5 | 70.00% | 50.00% | 7 / -70.3 |
| open-e-pawns | 4 / 1 / 5 | 45.00% | 45.00% | 5/5 | 70.00% | 20.00% | 9 / -118.2 |
| open-d-pawns | 4 / 2 / 4 | 50.00% | 50.00% | 5/5 | 50.00% | 50.00% | 5 / -36.6 |
| open-g-pawns | 3 / 3 / 4 | 45.00% | 45.00% | 5/5 | 60.00% | 30.00% | 5 / -78.4 |

Run: dd89b14f-62fe-4416-beec-33488306eb5e. Plan: grant-design-followup-001 / e44d450d39d26207460977c963f119159991f7bbad51b17475b2dffe28ada94b. Engine: 848ad74c3fbc2684e57b42c581ee94e93e5ed832fb536846a37f9dddebbb8b16.
