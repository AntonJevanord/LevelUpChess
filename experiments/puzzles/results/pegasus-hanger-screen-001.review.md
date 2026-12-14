# Pegasus mate-hanger screen: report-only review

The user supplied a completed `puzzles:screen:hanger` `report.json`; its exact
bytes are saved as [the report](pegasus-hanger-screen-001.report.json)
(SHA-256 `17eedbb14c5eef66ac0d5de0e737b6632d7dc40319a2c93b3d3f923569f9cb5b`).
The owner and `results.jsonl` were not supplied. This review can check the
reported totals, but cannot audit individual nominations, engine searches,
variant profiles, or lines.

| Screen decision | Count |
| --- | ---: |
| Unique mate-line candidate | 4,844 |
| Mate-line candidate | 915 |
| Ambiguous first move | 636 |
| Nonunique continuation | 223 |
| Inconclusive | 54 |
| **Total** | **6,672** |

The first two categories total **5,759 supported practical candidates**
(86.3%). The hanger screen already runs the variant-aware v3 mate screen
after replaying each defender setup move. `puzzles:screen:v3` separately
accepts a standard-chess Lichess benchmark JSON *file*; it cannot use this
owned output directory as input. These supported rows are not all-defense
mate proofs or importable puzzle-pack entries. Review, deduplication, and
proof on a selected subset are separate next steps.
