# Material screen at a 3,000,000-node ceiling

The user supplied a completed `puzzles:screen:v4` `report.json`; its exact
bytes are saved as [the report](practical-material-v4-3m-001.report.json)
(SHA-256 `52f683873df063759801c3c5246177e803eebb3a7881b4086753060887c806e0`).
Only the report was supplied, so individual decisions, actual nodes searched,
engine-binary identity, and run ownership cannot be independently checked.

| Budget | Supported | Rejected | Unverified | Searches | Recorded time |
| --- | ---: | ---: | ---: | ---: | ---: |
| [250k nodes, depth 14](practical-material-v4-001.review.md) | 278/300 | 19 | 3 | 381 | 262.117 s |
| 3m nodes, depth 14 | 280/300 | 17 | 3 | 373 | 287.114 s |

The twelvefold node *ceiling* yielded two additional net supports. One-move
support fell from 99 to 98, two-move support stayed at 94, and three-move
support rose from 85 to 88. These aggregate counts do not reveal which
positions changed or whether some previously supported positions regressed.
The command also caps depth at 14, so increasing nodes alone does not ensure
deeper searches. The recorded time difference is not a controlled speed test.
Inspect the run journal's per-search `nodes` and `depth` before raising either
budget again. Supported positions remain practical candidates, not proofs.
