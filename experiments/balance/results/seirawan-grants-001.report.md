# Seirawan grant pilot

258/258 games finalized; 258 games in complete color pairs.

40k nodes, Skill 20, one thread and 32 MiB per worker. Every game starts from the initial position; no forced opening consumes gate rights.

| Grant | Cost | W / D / L | Score | Available score | Comparisons | White | Black | Deployed / scored games | Mean / median entry ply |
| --- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pawn grant | 1 | 1 / 5 / 4 | 35.00% | 35.00% | 5/5 | 30.00% | 40.00% | 9/10 | 54.9 / 56.0 |
| Diagonal grant | 2 | 0 / 13 / 25 | 17.11% | 17.11% | 19/19 | 15.79% | 18.42% | 38/38 | 45.3 / 45.0 |
| Warden | 3 | 18 / 24 / 16 | 51.72% | 51.72% | 29/29 | 55.17% | 48.28% | 58/58 | 28.2 / 27.0 |
| King grant | 4 | 12 / 13 / 51 | 24.34% | 24.34% | 38/38 | 28.95% | 19.74% | 75/76 | 34.2 / 34.0 |
| Quiet-knight king grant | 5 | 10 / 9 / 29 | 30.21% | 30.21% | 24/24 | 33.33% | 27.08% | 48/48 | 19.8 / 16.5 |
| Two-step king grant | 6 | 14 / 7 / 7 | 62.50% | 62.50% | 14/14 | 60.71% | 64.29% | 27/28 | 17.5 / 14.0 |

Latest truncated / aborted / error: 0 / 0 / 0. Historical error attempts: 0.

Scores are the grant army’s perspective; draws count half. A comparison is scored only after both physical colors finish. Errors, aborted games, unpaired completions and 400-ply truncations are not draws or losses.

This initial-position pilot screens deployment and gross strength problems. It does not establish a grant price or a confidence interval. Different costs face different declared opponent baskets; their row scores are not an unconditional ranking.

The first three search priors are retained. Costs 4–6 use provisional cost-scaled Warden priors; these are controlled engine settings, not fitted material values. Checking gates are legal. An unused reserve cannot be deployed after all its original gate rights are spent.

## Pawn grant — cost 1

| Board package | Kind | Grant W / D / L | Grant score | Grant White | Grant Black |
| --- | --- | :--- | ---: | ---: | ---: |
| Pawn grant versus Strider | single-l1 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Pawn grant versus Cavalier | single-l1 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Pawn grant versus Acolyte | single-l1 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Pawn grant versus Halberdier | single-l1 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Pawn grant versus Duchess | single-l1 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |

## Diagonal grant — cost 2

| Board package | Kind | Grant W / D / L | Grant score | Grant White | Grant Black |
| --- | --- | :--- | ---: | ---: | ---: |
| Diagonal grant versus Flanker | single-l2 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Diagonal grant versus Nightrider | single-l2 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Diagonal grant versus Prelate | single-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Diagonal grant versus Wayfarer | single-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Diagonal grant versus Matriarch | single-l2 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Diagonal grant versus Strider + Strider | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Diagonal grant versus Strider + Cavalier | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Diagonal grant versus Strider + Acolyte | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Diagonal grant versus Strider + Halberdier | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Diagonal grant versus Strider + Duchess | pair-l1-l1 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Diagonal grant versus Cavalier + Cavalier | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Diagonal grant versus Cavalier + Acolyte | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Diagonal grant versus Cavalier + Halberdier | pair-l1-l1 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Diagonal grant versus Cavalier + Duchess | pair-l1-l1 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Diagonal grant versus Acolyte + Acolyte | pair-l1-l1 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Diagonal grant versus Acolyte + Halberdier | pair-l1-l1 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Diagonal grant versus Acolyte + Duchess | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Diagonal grant versus Halberdier + Halberdier | pair-l1-l1 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Diagonal grant versus Halberdier + Duchess | pair-l1-l1 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |

## Warden — cost 3

| Board package | Kind | Grant W / D / L | Grant score | Grant White | Grant Black |
| --- | --- | :--- | ---: | ---: | ---: |
| Warden versus Ranger | single-l3 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Warden versus Pegasus | single-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Warden versus Crusader | single-l3 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Warden versus Vanguard | single-l3 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Warden versus Amazon | single-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Warden versus Strider + Flanker | pair-l1-l2 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| Warden versus Strider + Nightrider | pair-l1-l2 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Warden versus Strider + Prelate | pair-l1-l2 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| Warden versus Strider + Wayfarer | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 50.00% | 100.00% |
| Warden versus Strider + Matriarch | pair-l1-l2 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Warden versus Cavalier + Flanker | pair-l1-l2 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Warden versus Cavalier + Nightrider | pair-l1-l2 | 2 / 0 / 0 | 100.00% | 100.00% | 100.00% |
| Warden versus Cavalier + Prelate | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 50.00% | 100.00% |
| Warden versus Cavalier + Wayfarer | pair-l1-l2 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Warden versus Cavalier + Matriarch | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 50.00% | 100.00% |
| Warden versus Acolyte + Flanker | pair-l1-l2 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Warden versus Acolyte + Nightrider | pair-l1-l2 | 2 / 0 / 0 | 100.00% | 100.00% | 100.00% |
| Warden versus Acolyte + Prelate | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Warden versus Acolyte + Wayfarer | pair-l1-l2 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Warden versus Acolyte + Matriarch | pair-l1-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Warden versus Halberdier + Flanker | pair-l1-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Warden versus Halberdier + Nightrider | pair-l1-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Warden versus Halberdier + Prelate | pair-l1-l2 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| Warden versus Halberdier + Wayfarer | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Warden versus Halberdier + Matriarch | pair-l1-l2 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| Warden versus Duchess + Flanker | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Warden versus Duchess + Nightrider | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Warden versus Duchess + Prelate | pair-l1-l2 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Warden versus Duchess + Wayfarer | pair-l1-l2 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |

## King grant — cost 4

| Board package | Kind | Grant W / D / L | Grant score | Grant White | Grant Black |
| --- | --- | :--- | ---: | ---: | ---: |
| King grant versus Flanker + Flanker | pair-l2-l2 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| King grant versus Flanker + Nightrider | pair-l2-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Flanker + Prelate | pair-l2-l2 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| King grant versus Flanker + Wayfarer | pair-l2-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Flanker + Matriarch | pair-l2-l2 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| King grant versus Nightrider + Nightrider | pair-l2-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Nightrider + Prelate | pair-l2-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Nightrider + Wayfarer | pair-l2-l2 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| King grant versus Nightrider + Matriarch | pair-l2-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Prelate + Prelate | pair-l2-l2 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| King grant versus Prelate + Wayfarer | pair-l2-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Prelate + Matriarch | pair-l2-l2 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Wayfarer + Wayfarer | pair-l2-l2 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| King grant versus Wayfarer + Matriarch | pair-l2-l2 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| King grant versus Strider + Ranger | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Strider + Pegasus | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Strider + Crusader | pair-l1-l3 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| King grant versus Strider + Vanguard | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Strider + Amazon | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Cavalier + Ranger | pair-l1-l3 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| King grant versus Cavalier + Pegasus | pair-l1-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| King grant versus Cavalier + Crusader | pair-l1-l3 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| King grant versus Cavalier + Vanguard | pair-l1-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| King grant versus Cavalier + Amazon | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Acolyte + Ranger | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Acolyte + Pegasus | pair-l1-l3 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| King grant versus Acolyte + Crusader | pair-l1-l3 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| King grant versus Acolyte + Vanguard | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Acolyte + Amazon | pair-l1-l3 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| King grant versus Halberdier + Ranger | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Halberdier + Pegasus | pair-l1-l3 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| King grant versus Halberdier + Crusader | pair-l1-l3 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| King grant versus Halberdier + Vanguard | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Halberdier + Amazon | pair-l1-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| King grant versus Duchess + Ranger | pair-l1-l3 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |
| King grant versus Duchess + Pegasus | pair-l1-l3 | 2 / 0 / 0 | 100.00% | 100.00% | 100.00% |
| King grant versus Duchess + Crusader | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| King grant versus Duchess + Vanguard | pair-l1-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |

## Quiet-knight king grant — cost 5

| Board package | Kind | Grant W / D / L | Grant score | Grant White | Grant Black |
| --- | --- | :--- | ---: | ---: | ---: |
| Quiet-knight king grant versus Flanker + Ranger | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Flanker + Pegasus | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| Quiet-knight king grant versus Flanker + Crusader | pair-l2-l3 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Quiet-knight king grant versus Flanker + Vanguard | pair-l2-l3 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Quiet-knight king grant versus Flanker + Amazon | pair-l2-l3 | 1 / 1 / 0 | 75.00% | 50.00% | 100.00% |
| Quiet-knight king grant versus Nightrider + Ranger | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Nightrider + Pegasus | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Nightrider + Crusader | pair-l2-l3 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Quiet-knight king grant versus Nightrider + Vanguard | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| Quiet-knight king grant versus Nightrider + Amazon | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Prelate + Ranger | pair-l2-l3 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Quiet-knight king grant versus Prelate + Pegasus | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| Quiet-knight king grant versus Prelate + Crusader | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| Quiet-knight king grant versus Prelate + Vanguard | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| Quiet-knight king grant versus Prelate + Amazon | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Wayfarer + Ranger | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Wayfarer + Pegasus | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Wayfarer + Crusader | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| Quiet-knight king grant versus Wayfarer + Vanguard | pair-l2-l3 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Quiet-knight king grant versus Wayfarer + Amazon | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| Quiet-knight king grant versus Matriarch + Ranger | pair-l2-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Quiet-knight king grant versus Matriarch + Pegasus | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| Quiet-knight king grant versus Matriarch + Crusader | pair-l2-l3 | 1 / 0 / 1 | 50.00% | 100.00% | 0.00% |
| Quiet-knight king grant versus Matriarch + Vanguard | pair-l2-l3 | 0 / 1 / 1 | 25.00% | 0.00% | 50.00% |

## Two-step king grant — cost 6

| Board package | Kind | Grant W / D / L | Grant score | Grant White | Grant Black |
| --- | --- | :--- | ---: | ---: | ---: |
| Two-step king grant versus Ranger + Ranger | pair-l3-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Two-step king grant versus Ranger + Pegasus | pair-l3-l3 | 0 / 1 / 1 | 25.00% | 50.00% | 0.00% |
| Two-step king grant versus Ranger + Crusader | pair-l3-l3 | 1 / 1 / 0 | 75.00% | 50.00% | 100.00% |
| Two-step king grant versus Ranger + Vanguard | pair-l3-l3 | 2 / 0 / 0 | 100.00% | 100.00% | 100.00% |
| Two-step king grant versus Ranger + Amazon | pair-l3-l3 | 2 / 0 / 0 | 100.00% | 100.00% | 100.00% |
| Two-step king grant versus Pegasus + Pegasus | pair-l3-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Two-step king grant versus Pegasus + Crusader | pair-l3-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Two-step king grant versus Pegasus + Vanguard | pair-l3-l3 | 2 / 0 / 0 | 100.00% | 100.00% | 100.00% |
| Two-step king grant versus Pegasus + Amazon | pair-l3-l3 | 2 / 0 / 0 | 100.00% | 100.00% | 100.00% |
| Two-step king grant versus Crusader + Crusader | pair-l3-l3 | 1 / 1 / 0 | 75.00% | 100.00% | 50.00% |
| Two-step king grant versus Crusader + Vanguard | pair-l3-l3 | 0 / 2 / 0 | 50.00% | 50.00% | 50.00% |
| Two-step king grant versus Crusader + Amazon | pair-l3-l3 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
| Two-step king grant versus Vanguard + Vanguard | pair-l3-l3 | 0 / 0 / 2 | 0.00% | 0.00% | 0.00% |
| Two-step king grant versus Vanguard + Amazon | pair-l3-l3 | 1 / 0 / 1 | 50.00% | 0.00% | 100.00% |
