# Broader MultiPV screening audit

208 searches across 104 positions; 21 unverified nominations.

Both arms used 80,000 total native nodes per root. MultiPV 1 took 35.724 seconds and MultiPV 3 35.552 seconds. Timing differences are too small to establish a speed advantage.

The arms chose different best moves in 40/104 positions. Mean coherent depth was 13.25 versus 10.38. MultiPV 3 was shallower in 103 positions, tied in 1, and deeper in 0.

92 exact top-two cp gaps; 12 withheld as unreliable. Of the nominations, 10 followed a capture with a legal recapture available. These are context flags, not automatic rejections.

| Source cohort | Positions | Nominations | Native seconds |
| --- | ---: | ---: | ---: |
| equal-12 | 8 | 3 | 4.883 |
| equal-16 | 8 | 3 | 5.871 |
| equal-20 | 8 | 0 | 5.392 |
| equal-4 | 8 | 2 | 5.493 |
| equal-8 | 8 | 1 | 5.339 |
| mixed-12-20 | 16 | 2 | 10.847 |
| mixed-16-20 | 16 | 2 | 10.903 |
| mixed-4-20 | 16 | 4 | 11.368 |
| mixed-8-20 | 16 | 4 | 11.180 |

A lower second-best score can represent a missed improvement or an already-lost position. A 100 cp gap is not itself evidence that the opponent can win material or force mate. Verification must start after the inferior move, with separate defensive-goal handling where appropriate.

All 4096 source-history plies and 3684 saved coherent PV plies replayed. The source-journal digest, current trusted profile, bundled Windows engine digest and captured implementation receipts match.

Uploaded checksums, source prefixes, native PV legality and exact transcript snapshots validated. Original positions.jsonl and collector runtime are absent. Screening only; no new native searches, forcedness proofs, puzzle yields or human difficulty estimates.
