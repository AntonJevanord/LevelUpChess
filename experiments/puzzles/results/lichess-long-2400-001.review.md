# Longer Lichess puzzle sample: source check

The user-supplied 2,400-row `puzzles.csv` is preserved byte for byte as
[gzip](lichess-long-2400-001.csv.gz), with raw and archive SHA-256 checksums in
[the manifest](lichess-long-2400-001.sources.json). The companion benchmark
JSON was not supplied, so its format, corrected solver FENs, category fields
and exact source binding are not validated here.

| Solver moves | Mate | Material |
| ---: | ---: | ---: |
| 3 | 400 | 400 |
| 4 | 400 | 400 |
| 5 | 324 | 303 |
| 6 | 48 | 74 |
| 7 | 25 | 12 |
| 8 | 2 | 7 |
| 9 | 1 | 4 |
| **Total** | **1,200** | **1,200** |

All 2,400 IDs are distinct. The source FEN is before the first, defender setup
move; every setup and solution move replays legally with `chess.js`. None of
the resulting solver roots is terminal. All 1,200 mate lines end in checkmate,
and all 1,200 material lines end without checkmate and gain at least 200
centipawns of board material along the listed line. This checks the supplied
line, not whether it is the only or strongest answer against every defense.

The `mateIn3`, `mateIn4` and `mateIn5` themes agree with the line lengths up to
five solver moves. All 76 longer mate lines instead have `mateIn5`: 48 lines of
six moves, 25 of seven, two of eight and one of nine. Thus the theme is too
coarse for the longer categories; use the listed solution length and test the
actual position. The small eight- and nine-move groups cannot support a
stable yield estimate on their own.
