# Seirawan grant-design screen

720/720 games finalized; 720 games in complete same-opening color pairs.

Scores describe a design against its declared equal-cost opponent basket under one frozen engine protocol. Only complete same-opening color pairs score. Available scores from incomplete coverage are provisional and must not rank designs. Cost rows combine different designs and opponent baskets; they are diagnostics, not grant prices, piece Elo or a cross-cost ranking. Related pawn prefixes are not independent opening samples.

40,000 nodes, Skill 20, 1 thread and 32 MiB per worker. The ordinary royal king remains; grants are finite nonroyal reserves using optional development gates.

Pawn-only prefixes retain the original back-rank gate rights and reserves. Entry plies include the forced prefix. Opening evaluations come from the first actual search after that prefix; no additional search is run.

| Design | Cost | W / D / L | Full score | Available score | Pairs | White | Black | Deployed / scored | Mean / median entry ply |
| --- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Three forward steps | 1 | 9 / 16 / 15 | 42.50% | 42.50% | 20/20 | 32.50% | 52.50% | 40/40 | 45.5 / 45.0 |
| Diagonal steps | 1 | 12 / 15 / 13 | 48.75% | 48.75% | 20/20 | 47.50% | 50.00% | 40/40 | 44.5 / 43.5 |
| Wide forward and tall backward jumps | 1 | 7 / 19 / 14 | 41.25% | 41.25% | 20/20 | 45.00% | 37.50% | 38/40 | 49.2 / 50.5 |
| Diagonal and sideways steps | 2 | 11 / 14 / 15 | 45.00% | 45.00% | 20/20 | 37.50% | 52.50% | 40/40 | 40.5 / 39.0 |
| Sideways steps and blocked wide knight moves | 2 | 8 / 10 / 22 | 32.50% | 32.50% | 20/20 | 17.50% | 47.50% | 38/40 | 44.6 / 45.5 |
| Forward knight jumps and backward diagonal steps | 2 | 18 / 13 / 9 | 61.25% | 61.25% | 20/20 | 60.00% | 62.50% | 37/40 | 24.1 / 21.0 |
| Orthogonal one- and two-square jumps | 3 | 13 / 12 / 15 | 47.50% | 47.50% | 20/20 | 42.50% | 52.50% | 40/40 | 34.3 / 34.5 |
| Nonroyal king steps | 3 | 14 / 11 / 15 | 48.75% | 48.75% | 20/20 | 60.00% | 37.50% | 40/40 | 33.6 / 33.0 |
| Camel jumps | 3 | 12 / 14 / 14 | 47.50% | 47.50% | 20/20 | 52.50% | 42.50% | 40/40 | 15.8 / 11.0 |
| Diagonal and vertical steps with wide knight jumps | 4 | 11 / 16 / 13 | 47.50% | 47.50% | 20/20 | 50.00% | 45.00% | 38/40 | 31.0 / 30.5 |
| Forward knight jumps and two-square backward king lines | 4 | 15 / 9 / 16 | 48.75% | 48.75% | 20/20 | 47.50% | 50.00% | 40/40 | 18.6 / 16.0 |
| Blocked knight and orthogonal two-square moves | 4 | 7 / 11 / 22 | 31.25% | 31.25% | 20/20 | 30.00% | 32.50% | 37/40 | 36.1 / 34.0 |
| Knight and orthogonal two-square jumps | 5 | 16 / 10 / 14 | 52.50% | 52.50% | 20/20 | 55.00% | 50.00% | 40/40 | 20.6 / 20.0 |
| Knight and diagonal two-square jumps | 5 | 12 / 8 / 20 | 40.00% | 40.00% | 20/20 | 57.50% | 22.50% | 40/40 | 21.3 / 22.0 |
| King steps and orthogonal two-square jumps | 5 | 13 / 12 / 15 | 47.50% | 47.50% | 20/20 | 57.50% | 37.50% | 40/40 | 24.4 / 20.5 |
| King steps and knight jumps | 6 | 19 / 11 / 10 | 61.25% | 61.25% | 20/20 | 62.50% | 60.00% | 40/40 | 17.3 / 15.0 |
| King steps and all two-square orthogonal/diagonal jumps | 6 | 22 / 8 / 10 | 65.00% | 65.00% | 20/20 | 95.00% | 35.00% | 40/40 | 14.6 / 13.0 |
| Knight jumps and one- or two-square diagonal moves | 6 | 17 / 13 / 10 | 58.75% | 58.75% | 20/20 | 67.50% | 50.00% | 40/40 | 16.3 / 14.5 |

Latest truncated / aborted / error: 0 / 0 / 0. Historical error attempts: 0.

A win is one point and a draw half from the grant army’s perspective. Errors, aborted games, unpaired completions and total-ply truncations are unscored. Full scores require complete declared coverage. Read opening and opponent rows before choosing a design; this screen does not fit material values or produce confidence intervals.

## Cost coverage

Each row pools that cost’s selected designs; it does not rank costs or establish their prices.

| Cost | Designs complete | Pairs | W / D / L | Available score |
| ---: | ---: | ---: | :--- | ---: |
| 1 | 3/3 | 60/60 | 28 / 50 / 42 | 44.17% |
| 2 | 3/3 | 60/60 | 37 / 37 / 46 | 46.25% |
| 3 | 3/3 | 60/60 | 39 / 37 / 44 | 47.92% |
| 4 | 3/3 | 60/60 | 33 / 36 / 51 | 42.50% |
| 5 | 3/3 | 60/60 | 41 / 30 / 49 | 46.67% |
| 6 | 3/3 | 60/60 | 58 / 32 / 30 | 61.67% |

## Opening diagnostics

Exact centipawn values below are normalized to the grant side. Mate scores, bounds and missing scores are counted separately; evaluations never replace game results. These mixtures span different designs and costs.

| Case | Forced moves | Pairs | Exact CP samples | Mean grant CP | Mate for / against | Bounded / unavailable |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| start | (none) | 90/90 | 142 | 2.6 | 0 / 0 | 38 / 0 |
| open-e-pawns | e2e4 e7e5 | 90/90 | 147 | -1.1 | 0 / 0 | 33 / 0 |
| open-d-pawns | d2d4 d7d5 | 90/90 | 139 | -0.4 | 0 / 0 | 41 / 0 |
| open-g-pawns | g2g3 g7g6 | 90/90 | 140 | 1.4 | 0 / 0 | 40 / 0 |

## Three forward steps — cost 1

Movement: `fFfW`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider | single-l1 | 2 / 4 / 2 | 50.00% | 50.00% | 4/4 | 37.50% | 62.50% |
| Cavalier | single-l1 | 3 / 3 / 2 | 56.25% | 56.25% | 4/4 | 37.50% | 75.00% |
| Acolyte | single-l1 | 1 / 3 / 4 | 31.25% | 31.25% | 4/4 | 25.00% | 37.50% |
| Halberdier | single-l1 | 1 / 2 / 5 | 25.00% | 25.00% | 4/4 | 12.50% | 37.50% |
| Duchess | single-l1 | 2 / 4 / 2 | 50.00% | 50.00% | 4/4 | 50.00% | 50.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 2 / 3 / 5 | 35.00% | 35.00% | 5/5 | 20.00% | 50.00% | 9 / 42.1 |
| open-e-pawns | 2 / 3 / 5 | 35.00% | 35.00% | 5/5 | 30.00% | 40.00% | 9 / 56.9 |
| open-d-pawns | 2 / 5 / 3 | 45.00% | 45.00% | 5/5 | 40.00% | 50.00% | 9 / 63.9 |
| open-g-pawns | 3 / 5 / 2 | 55.00% | 55.00% | 5/5 | 40.00% | 70.00% | 8 / 51.9 |

## Diagonal steps — cost 1

Movement: `F`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider | single-l1 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 62.50% | 25.00% |
| Cavalier | single-l1 | 4 / 3 / 1 | 68.75% | 68.75% | 4/4 | 75.00% | 62.50% |
| Acolyte | single-l1 | 0 / 6 / 2 | 37.50% | 37.50% | 4/4 | 25.00% | 50.00% |
| Halberdier | single-l1 | 2 / 1 / 5 | 31.25% | 31.25% | 4/4 | 0.00% | 62.50% |
| Duchess | single-l1 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 75.00% | 50.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 60.00% | 50.00% | 7 / 75.4 |
| open-e-pawns | 3 / 2 / 5 | 40.00% | 40.00% | 5/5 | 30.00% | 50.00% | 9 / 97.9 |
| open-d-pawns | 3 / 4 / 3 | 50.00% | 50.00% | 5/5 | 50.00% | 50.00% | 6 / 80.2 |
| open-g-pawns | 2 / 6 / 2 | 50.00% | 50.00% | 5/5 | 50.00% | 50.00% | 7 / 126.4 |

## Wide forward and tall backward jumps — cost 1

Movement: `fsNbN`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider | single-l1 | 3 / 3 / 2 | 56.25% | 56.25% | 4/4 | 75.00% | 37.50% |
| Cavalier | single-l1 | 1 / 3 / 4 | 31.25% | 31.25% | 4/4 | 25.00% | 37.50% |
| Acolyte | single-l1 | 1 / 5 / 2 | 43.75% | 43.75% | 4/4 | 50.00% | 37.50% |
| Halberdier | single-l1 | 0 / 4 / 4 | 25.00% | 25.00% | 4/4 | 25.00% | 25.00% |
| Duchess | single-l1 | 2 / 4 / 2 | 50.00% | 50.00% | 4/4 | 50.00% | 50.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 2 / 3 / 5 | 35.00% | 35.00% | 5/5 | 40.00% | 30.00% | 7 / 94.7 |
| open-e-pawns | 3 / 4 / 3 | 50.00% | 50.00% | 5/5 | 60.00% | 40.00% | 9 / 98.0 |
| open-d-pawns | 1 / 5 / 4 | 35.00% | 35.00% | 5/5 | 30.00% | 40.00% | 8 / 87.8 |
| open-g-pawns | 1 / 7 / 2 | 45.00% | 45.00% | 5/5 | 50.00% | 40.00% | 9 / 111.4 |

## Diagonal and sideways steps — cost 2

Movement: `FsW`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Flanker | single-l2 | 3 / 3 / 2 | 56.25% | 56.25% | 4/4 | 37.50% | 75.00% |
| Nightrider | single-l2 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 37.50% | 62.50% |
| Prelate | single-l2 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 50.00% | 37.50% |
| Wayfarer | single-l2 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 25.00% | 62.50% |
| Matriarch | single-l2 | 1 / 3 / 4 | 31.25% | 31.25% | 4/4 | 37.50% | 25.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 2 / 2 / 6 | 30.00% | 30.00% | 5/5 | 10.00% | 50.00% | 9 / -28.9 |
| open-e-pawns | 4 / 4 / 2 | 60.00% | 60.00% | 5/5 | 50.00% | 70.00% | 6 / 6.3 |
| open-d-pawns | 3 / 4 / 3 | 50.00% | 50.00% | 5/5 | 40.00% | 60.00% | 6 / -4.3 |
| open-g-pawns | 2 / 4 / 4 | 40.00% | 40.00% | 5/5 | 50.00% | 30.00% | 9 / -24.9 |

## Sideways steps and blocked wide knight moves — cost 2

Movement: `sWsnN`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Flanker | single-l2 | 1 / 0 / 7 | 12.50% | 12.50% | 4/4 | 0.00% | 25.00% |
| Nightrider | single-l2 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 25.00% | 62.50% |
| Prelate | single-l2 | 1 / 0 / 7 | 12.50% | 12.50% | 4/4 | 0.00% | 25.00% |
| Wayfarer | single-l2 | 2 / 5 / 1 | 56.25% | 56.25% | 4/4 | 50.00% | 62.50% |
| Matriarch | single-l2 | 2 / 2 / 4 | 37.50% | 37.50% | 4/4 | 12.50% | 62.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 3 / 2 / 5 | 40.00% | 40.00% | 5/5 | 30.00% | 50.00% | 8 / -37.4 |
| open-e-pawns | 1 / 4 / 5 | 30.00% | 30.00% | 5/5 | 20.00% | 40.00% | 9 / -45.1 |
| open-d-pawns | 2 / 2 / 6 | 30.00% | 30.00% | 5/5 | 20.00% | 40.00% | 8 / -64.9 |
| open-g-pawns | 2 / 2 / 6 | 30.00% | 30.00% | 5/5 | 0.00% | 60.00% | 9 / -36.7 |

## Forward knight jumps and backward diagonal steps — cost 2

Movement: `fhNbF`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Flanker | single-l2 | 3 / 4 / 1 | 62.50% | 62.50% | 4/4 | 62.50% | 62.50% |
| Nightrider | single-l2 | 5 / 2 / 1 | 75.00% | 75.00% | 4/4 | 75.00% | 75.00% |
| Prelate | single-l2 | 4 / 1 / 3 | 56.25% | 56.25% | 4/4 | 62.50% | 50.00% |
| Wayfarer | single-l2 | 3 / 4 / 1 | 62.50% | 62.50% | 4/4 | 62.50% | 62.50% |
| Matriarch | single-l2 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 37.50% | 62.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 6 / 2 / 2 | 70.00% | 70.00% | 5/5 | 90.00% | 50.00% | 7 / -33.9 |
| open-e-pawns | 5 / 3 / 2 | 65.00% | 65.00% | 5/5 | 50.00% | 80.00% | 8 / -18.0 |
| open-d-pawns | 3 / 5 / 2 | 55.00% | 55.00% | 5/5 | 70.00% | 40.00% | 7 / 1.9 |
| open-g-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 30.00% | 80.00% | 5 / 0.0 |

## Orthogonal one- and two-square jumps — cost 3

Movement: `WD`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Ranger | single-l3 | 1 / 3 / 4 | 31.25% | 31.25% | 4/4 | 12.50% | 50.00% |
| Pegasus | single-l3 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 12.50% | 75.00% |
| Crusader | single-l3 | 2 / 5 / 1 | 56.25% | 56.25% | 4/4 | 75.00% | 37.50% |
| Vanguard | single-l3 | 1 / 1 / 6 | 18.75% | 18.75% | 4/4 | 12.50% | 25.00% |
| Amazon | single-l3 | 7 / 0 / 1 | 87.50% | 87.50% | 4/4 | 100.00% | 75.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 40.00% | 80.00% | 8 / -6.6 |
| open-e-pawns | 2 / 4 / 4 | 40.00% | 40.00% | 5/5 | 50.00% | 30.00% | 8 / -7.0 |
| open-d-pawns | 2 / 3 / 5 | 35.00% | 35.00% | 5/5 | 30.00% | 40.00% | 6 / 17.2 |
| open-g-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 50.00% | 60.00% | 8 / 13.6 |

## Nonroyal king steps — cost 3

Movement: `K`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Ranger | single-l3 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 37.50% | 50.00% |
| Pegasus | single-l3 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 75.00% | 25.00% |
| Crusader | single-l3 | 3 / 1 / 4 | 43.75% | 43.75% | 4/4 | 62.50% | 25.00% |
| Vanguard | single-l3 | 2 / 4 / 2 | 50.00% | 50.00% | 4/4 | 75.00% | 25.00% |
| Amazon | single-l3 | 4 / 1 / 3 | 56.25% | 56.25% | 4/4 | 50.00% | 62.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 2 / 6 / 2 | 50.00% | 50.00% | 5/5 | 60.00% | 40.00% | 7 / -0.7 |
| open-e-pawns | 4 / 2 / 4 | 50.00% | 50.00% | 5/5 | 60.00% | 40.00% | 6 / -41.8 |
| open-d-pawns | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 70.00% | 50.00% | 7 / 3.4 |
| open-g-pawns | 3 / 1 / 6 | 35.00% | 35.00% | 5/5 | 50.00% | 20.00% | 9 / -18.4 |

## Camel jumps — cost 3

Movement: `C`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Ranger | single-l3 | 3 / 3 / 2 | 56.25% | 56.25% | 4/4 | 37.50% | 75.00% |
| Pegasus | single-l3 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 25.00% | 62.50% |
| Crusader | single-l3 | 4 / 1 / 3 | 56.25% | 56.25% | 4/4 | 87.50% | 25.00% |
| Vanguard | single-l3 | 2 / 2 / 4 | 37.50% | 37.50% | 4/4 | 62.50% | 12.50% |
| Amazon | single-l3 | 1 / 5 / 2 | 43.75% | 43.75% | 4/4 | 50.00% | 37.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 80.00% | 40.00% | 7 / 37.1 |
| open-e-pawns | 4 / 1 / 5 | 45.00% | 45.00% | 5/5 | 60.00% | 30.00% | 5 / 3.8 |
| open-d-pawns | 2 / 4 / 4 | 40.00% | 40.00% | 5/5 | 40.00% | 40.00% | 9 / 2.1 |
| open-g-pawns | 1 / 7 / 2 | 45.00% | 45.00% | 5/5 | 30.00% | 60.00% | 7 / 14.1 |

## Diagonal and vertical steps with wide knight jumps — cost 4

Movement: `FvWsN`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider + Pegasus | cyclic-l1-l3 | 2 / 2 / 4 | 37.50% | 37.50% | 4/4 | 62.50% | 12.50% |
| Cavalier + Crusader | cyclic-l1-l3 | 1 / 4 / 3 | 37.50% | 37.50% | 4/4 | 37.50% | 37.50% |
| Acolyte + Vanguard | cyclic-l1-l3 | 3 / 5 / 0 | 68.75% | 68.75% | 4/4 | 62.50% | 75.00% |
| Halberdier + Amazon | cyclic-l1-l3 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 37.50% | 62.50% |
| Duchess + Ranger | cyclic-l1-l3 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 50.00% | 37.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 40.00% | 70.00% | 9 / 27.7 |
| open-e-pawns | 3 / 6 / 1 | 60.00% | 60.00% | 5/5 | 70.00% | 50.00% | 7 / -43.9 |
| open-d-pawns | 4 / 1 / 5 | 45.00% | 45.00% | 5/5 | 60.00% | 30.00% | 5 / -32.6 |
| open-g-pawns | 0 / 6 / 4 | 30.00% | 30.00% | 5/5 | 30.00% | 30.00% | 8 / -21.1 |

## Forward knight jumps and two-square backward king lines — cost 4

Movement: `fhNbK2`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider + Pegasus | cyclic-l1-l3 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 50.00% | 50.00% |
| Cavalier + Crusader | cyclic-l1-l3 | 4 / 1 / 3 | 56.25% | 56.25% | 4/4 | 75.00% | 37.50% |
| Acolyte + Vanguard | cyclic-l1-l3 | 5 / 1 / 2 | 68.75% | 68.75% | 4/4 | 37.50% | 100.00% |
| Halberdier + Amazon | cyclic-l1-l3 | 2 / 1 / 5 | 31.25% | 31.25% | 4/4 | 25.00% | 37.50% |
| Duchess + Ranger | cyclic-l1-l3 | 1 / 4 / 3 | 37.50% | 37.50% | 4/4 | 50.00% | 25.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 40.00% | 80.00% | 6 / -90.2 |
| open-e-pawns | 3 / 1 / 6 | 35.00% | 35.00% | 5/5 | 50.00% | 20.00% | 9 / -102.9 |
| open-d-pawns | 3 / 3 / 4 | 45.00% | 45.00% | 5/5 | 40.00% | 50.00% | 8 / -79.6 |
| open-g-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 60.00% | 50.00% | 6 / -45.2 |

## Blocked knight and orthogonal two-square moves — cost 4

Movement: `nNnD`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Strider + Pegasus | cyclic-l1-l3 | 3 / 0 / 5 | 37.50% | 37.50% | 4/4 | 50.00% | 25.00% |
| Cavalier + Crusader | cyclic-l1-l3 | 1 / 4 / 3 | 37.50% | 37.50% | 4/4 | 37.50% | 37.50% |
| Acolyte + Vanguard | cyclic-l1-l3 | 1 / 2 / 5 | 25.00% | 25.00% | 4/4 | 25.00% | 25.00% |
| Halberdier + Amazon | cyclic-l1-l3 | 1 / 1 / 6 | 18.75% | 18.75% | 4/4 | 12.50% | 25.00% |
| Duchess + Ranger | cyclic-l1-l3 | 1 / 4 / 3 | 37.50% | 37.50% | 4/4 | 25.00% | 50.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 2 / 3 / 5 | 35.00% | 35.00% | 5/5 | 30.00% | 40.00% | 8 / 118.4 |
| open-e-pawns | 2 / 2 / 6 | 30.00% | 30.00% | 5/5 | 40.00% | 20.00% | 10 / 107.9 |
| open-d-pawns | 2 / 5 / 3 | 45.00% | 45.00% | 5/5 | 40.00% | 50.00% | 9 / 105.7 |
| open-g-pawns | 1 / 1 / 8 | 15.00% | 15.00% | 5/5 | 10.00% | 20.00% | 8 / 99.8 |

## Knight and orthogonal two-square jumps — cost 5

Movement: `ND`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Flanker + Pegasus | cyclic-l2-l3 | 1 / 4 / 3 | 37.50% | 37.50% | 4/4 | 37.50% | 37.50% |
| Nightrider + Crusader | cyclic-l2-l3 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 62.50% | 62.50% |
| Prelate + Vanguard | cyclic-l2-l3 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 87.50% | 37.50% |
| Wayfarer + Amazon | cyclic-l2-l3 | 3 / 0 / 5 | 37.50% | 37.50% | 4/4 | 25.00% | 50.00% |
| Matriarch + Ranger | cyclic-l2-l3 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 62.50% | 62.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 0 / 5 / 5 | 25.00% | 25.00% | 5/5 | 30.00% | 20.00% | 6 / -18.7 |
| open-e-pawns | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 40.00% | 80.00% | 7 / -71.7 |
| open-d-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 70.00% | 40.00% | 7 / -88.4 |
| open-g-pawns | 7 / 0 / 3 | 70.00% | 70.00% | 5/5 | 80.00% | 60.00% | 6 / -108.0 |

## Knight and diagonal two-square jumps — cost 5

Movement: `NA`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Flanker + Pegasus | cyclic-l2-l3 | 1 / 2 / 5 | 25.00% | 25.00% | 4/4 | 50.00% | 0.00% |
| Nightrider + Crusader | cyclic-l2-l3 | 3 / 2 / 3 | 50.00% | 50.00% | 4/4 | 75.00% | 25.00% |
| Prelate + Vanguard | cyclic-l2-l3 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 50.00% | 37.50% |
| Wayfarer + Amazon | cyclic-l2-l3 | 3 / 1 / 4 | 43.75% | 43.75% | 4/4 | 62.50% | 25.00% |
| Matriarch + Ranger | cyclic-l2-l3 | 3 / 0 / 5 | 37.50% | 37.50% | 4/4 | 50.00% | 25.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 3 / 1 / 6 | 35.00% | 35.00% | 5/5 | 70.00% | 0.00% | 10 / -95.4 |
| open-e-pawns | 2 / 3 / 5 | 35.00% | 35.00% | 5/5 | 50.00% | 20.00% | 9 / -124.1 |
| open-d-pawns | 4 / 1 / 5 | 45.00% | 45.00% | 5/5 | 50.00% | 40.00% | 8 / -87.9 |
| open-g-pawns | 3 / 3 / 4 | 45.00% | 45.00% | 5/5 | 60.00% | 30.00% | 7 / -105.4 |

## King steps and orthogonal two-square jumps — cost 5

Movement: `KD`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Flanker + Pegasus | cyclic-l2-l3 | 0 / 3 / 5 | 18.75% | 18.75% | 4/4 | 25.00% | 12.50% |
| Nightrider + Crusader | cyclic-l2-l3 | 2 / 3 / 3 | 43.75% | 43.75% | 4/4 | 50.00% | 37.50% |
| Prelate + Vanguard | cyclic-l2-l3 | 6 / 2 / 0 | 87.50% | 87.50% | 4/4 | 87.50% | 87.50% |
| Wayfarer + Amazon | cyclic-l2-l3 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 75.00% | 50.00% |
| Matriarch + Ranger | cyclic-l2-l3 | 1 / 2 / 5 | 25.00% | 25.00% | 4/4 | 50.00% | 0.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 3 / 3 / 4 | 45.00% | 45.00% | 5/5 | 60.00% | 30.00% | 10 / -94.7 |
| open-e-pawns | 4 / 2 / 4 | 50.00% | 50.00% | 5/5 | 70.00% | 30.00% | 9 / -79.9 |
| open-d-pawns | 2 / 3 / 5 | 35.00% | 35.00% | 5/5 | 30.00% | 40.00% | 9 / -94.3 |
| open-g-pawns | 4 / 4 / 2 | 60.00% | 60.00% | 5/5 | 70.00% | 50.00% | 9 / -107.9 |

## King steps and knight jumps — cost 6

Movement: `KN`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Ranger + Pegasus | cyclic-l3-l3 | 4 / 4 / 0 | 75.00% | 75.00% | 4/4 | 62.50% | 87.50% |
| Pegasus + Crusader | cyclic-l3-l3 | 3 / 4 / 1 | 62.50% | 62.50% | 4/4 | 75.00% | 50.00% |
| Crusader + Vanguard | cyclic-l3-l3 | 5 / 1 / 2 | 68.75% | 68.75% | 4/4 | 62.50% | 75.00% |
| Vanguard + Amazon | cyclic-l3-l3 | 5 / 1 / 2 | 68.75% | 68.75% | 4/4 | 75.00% | 62.50% |
| Amazon + Ranger | cyclic-l3-l3 | 2 / 1 / 5 | 31.25% | 31.25% | 4/4 | 37.50% | 25.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 6 / 0 / 4 | 60.00% | 60.00% | 5/5 | 40.00% | 80.00% | 9 / 21.7 |
| open-e-pawns | 5 / 4 / 1 | 70.00% | 70.00% | 5/5 | 70.00% | 70.00% | 8 / 16.3 |
| open-d-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 60.00% | 50.00% | 10 / 23.4 |
| open-g-pawns | 4 / 4 / 2 | 60.00% | 60.00% | 5/5 | 80.00% | 40.00% | 8 / 14.1 |

## King steps and all two-square orthogonal/diagonal jumps — cost 6

Movement: `KDA`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Ranger + Pegasus | cyclic-l3-l3 | 2 / 4 / 2 | 50.00% | 50.00% | 4/4 | 75.00% | 25.00% |
| Pegasus + Crusader | cyclic-l3-l3 | 5 / 0 / 3 | 62.50% | 62.50% | 4/4 | 100.00% | 25.00% |
| Crusader + Vanguard | cyclic-l3-l3 | 5 / 1 / 2 | 68.75% | 68.75% | 4/4 | 100.00% | 37.50% |
| Vanguard + Amazon | cyclic-l3-l3 | 6 / 1 / 1 | 81.25% | 81.25% | 4/4 | 100.00% | 62.50% |
| Amazon + Ranger | cyclic-l3-l3 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 100.00% | 25.00% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 5 / 1 / 4 | 55.00% | 55.00% | 5/5 | 90.00% | 20.00% | 7 / 11.6 |
| open-e-pawns | 7 / 1 / 2 | 75.00% | 75.00% | 5/5 | 100.00% | 50.00% | 9 / 39.0 |
| open-d-pawns | 5 / 4 / 1 | 70.00% | 70.00% | 5/5 | 100.00% | 40.00% | 8 / 20.4 |
| open-g-pawns | 5 / 2 / 3 | 60.00% | 60.00% | 5/5 | 90.00% | 30.00% | 8 / 19.1 |

## Knight jumps and one- or two-square diagonal moves — cost 6

Movement: `NFA`. Search prior status: frozen-native-movement-heuristic.

| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |
| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |
| Ranger + Pegasus | cyclic-l3-l3 | 4 / 2 / 2 | 62.50% | 62.50% | 4/4 | 62.50% | 62.50% |
| Pegasus + Crusader | cyclic-l3-l3 | 1 / 6 / 1 | 50.00% | 50.00% | 4/4 | 62.50% | 37.50% |
| Crusader + Vanguard | cyclic-l3-l3 | 5 / 2 / 1 | 75.00% | 75.00% | 4/4 | 87.50% | 62.50% |
| Vanguard + Amazon | cyclic-l3-l3 | 6 / 1 / 1 | 81.25% | 81.25% | 4/4 | 87.50% | 75.00% |
| Amazon + Ranger | cyclic-l3-l3 | 1 / 2 / 5 | 25.00% | 25.00% | 4/4 | 37.50% | 12.50% |

| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |
| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| start | 3 / 3 / 4 | 45.00% | 45.00% | 5/5 | 60.00% | 30.00% | 8 / 59.5 |
| open-e-pawns | 6 / 3 / 1 | 75.00% | 75.00% | 5/5 | 80.00% | 70.00% | 10 / 37.5 |
| open-d-pawns | 4 / 3 / 3 | 55.00% | 55.00% | 5/5 | 60.00% | 50.00% | 9 / 21.2 |
| open-g-pawns | 4 / 4 / 2 | 60.00% | 60.00% | 5/5 | 70.00% | 50.00% | 9 / 15.7 |

Run: 2fcb511c-0b97-4203-bd92-54c9d0dba276. Plan: grant-design-screen-001 / b73bc08b880b0fdbe925e10250de95120fa974698f404759da0a664b44d8fe22. Engine: 848ad74c3fbc2684e57b42c581ee94e93e5ed832fb536846a37f9dddebbb8b16.
