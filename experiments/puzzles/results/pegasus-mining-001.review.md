# Pegasus mining review

104 games, 1200 sampled candidates, 4 verified bank puzzles and 3 exported puzzles.

Three exclusive and one ordinary bank puzzle export as three: a four-puzzle 90% target rounds to four exclusive slots. The ordinary puzzle remains saved in the bank.

## Where the proof time went

| Goal | Attempts | Timeouts | Other inconclusive | Proved | Recorded seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| mate | 45 | 14 | 0 | 5 | 273.70 |
| material | 640 | 617 | 11 | 0 | 9434.49 |

The 631 timeouts comprise **617 material candidates and 14 mate candidates**. All fourteen mate timeouts had a native mate-in-three screening score. Material verification used 97.18% of recorded main-proof time and accepted no material puzzles.

A timeout withholds an unproven candidate; it does not establish that a real puzzle exists. One further mate was proved but withheld because its pre-root history repeated a position, preventing a conclusive movement counterfactual.

## Human difficulty

All exported puzzles are check-first mate-in-two problems with one or two defenses. Sacrifices and unfamiliar or stationary Pegasus controls create human recognition demands not measured by proof time or node count.

No calibrated human solver data supports Chess.com-equivalent Elo. Tactical depth, branching and variant familiarity should be described separately.

| Puzzle | Exported | First move | Defenses | Recorded proof visits | Observed tactical demands |
| --- | --- | --- | ---: | ---: | --- |
| Rook sacrifice with two mating finishes | yes | Rc8+ | 2 | 4546 | Recognize the added orthogonal and diagonal escape-square controls in two branches. |
| Ordinary rook-file mating goal | bank only | Rg4+ | 1 | 2545 | A variant defender participates, but upgraded movement is not needed to retain the mating goal. |
| Pegasus sacrifice and pawn deflection | yes | Fg3+ | 1 | 5721 | Recognize a leap-based check through the pawn, then a familiar deflection pattern. |
| Stationary Pegasus seals king escapes | yes | Rxf2+ | 1 | 1154 | See static control from a piece that never moves in the solution. |

**Rook sacrifice with two mating finishes:** Rc8+ offers a rook to either a bishop or the king. The two replies require different mates. Pegasus added controls close b7 in the queen branch and b8 in the Pegasus branch.

`Rc8+ Bxc8 Qxa7#` / `Rc8+ Kxc8 Fd6#`

**Ordinary rook-file mating goal:** Rg4+ forces the sole blocking defender onto g6, followed by Rxg6#. The original ordinary-movement comparison also achieves the goal within the bound.

`Rg4+ Fg6 Rxg6#`

**Pegasus sacrifice and pawn deflection:** Fg3+ uses a normal knight relocation whose check relies on the added diagonal leap toward e1. The forced pawn capture opens the queen diagonal for Qxg3#.

`Fg3+ fxg3 Qxg3#`

**Stationary Pegasus seals king escapes:** Rxf2+ Kh3 Bf5# depends on the stationary Pegasus e1 controlling g1 and g3 with its added jumps.

`Rxf2+ Kh3 Bf5#`

Record first-attempt time, wrong moves, hints and movement-guide use on fresh puzzles. Teach NAD movement and compare different matched positions; repeated known solutions measure memory. A small pilot can support broad relative bands, not a precise platform rating.

## Next test

1. Recheck the 14 cached mate-three timeouts first with the focused longer-time-cap command; keep engine/source identities and proof-node limits fixed.
2. Hold the broad material pass while evaluating its verifier or narrower screening: it consumed about 97% of recorded main-proof time and produced no accepted material puzzle.
3. Next compare 1–2-move mate-only roots and bounded PV continuations for simpler learning examples; expand to 1–5 only after reviewing verification costs and human quality.

## Verification scope

All four accepted bank source histories and every legal-defense certificate were replayed in the current trusted playable profile. This review tool does not rerun rejected proofs, alternative winning solver moves or original relevance searches. Full original collector runtime files were not supplied in these five uploads.

The five exact uploaded byte streams are archived with raw and archive SHA-256 pins. The original mining report reproduces exactly. This review starts no engines and does not re-prove the 1,200 candidates.
