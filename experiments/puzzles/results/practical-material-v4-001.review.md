# Mate-aware material screen: 300-position review

The uploaded v4 run completed all 300 Lichess material positions. Its report
and journal are preserved as compressed source bytes with SHA-256 checksums in
[the manifest](practical-material-v4-001.sources.json). Every row hash matches,
the report can be reconstructed from the journal, all 381 native search frames
reparse, and 10,277 selected PV plies replay legally. Position fields match the
archived 600-puzzle source. The run owner and copied input were not uploaded,
so the exact binary and code bindings cannot be independently reconstructed.
No engine search or full screening-decision replay was performed here.

| Source length | Supported | Rejected | Unverified |
| --- | ---: | ---: | ---: |
| One solver move | 99/100 | 1 | 0 |
| Two solver moves | 94/100 | 6 | 0 |
| Three solver moves | 85/100 | 12 | 3 |
| **All** | **278/300** | **19** | **3** |

Support means a practical candidate, not an all-defense proof or a playable
puzzle. The selected benchmark contains positive Lichess puzzles, so 278/300 is
a candidate-recovery rate rather than general verifier accuracy. All 278
supported first moves match the source answer. There were 381 engine searches
and 262.117 seconds of recorded screening work; timing is descriptive because
execution conditions were not controlled between runs.

Against the archived v3 run, 273 supports remained, five were gained, and one
became unverified. The net change is **274 → 278 supported**:

| Position | Change | Finding |
| --- | --- | --- |
| `8wfch` | Unverified → engine-supported | A centipawn best move outranks a losing-mate runner-up; the complete selected line matches the source and retains a bounded 600-centipawn gain. |
| `Q1VGC` | Unverified → engine-supported | Mixed-score comparison passes; the bounded gain is 500 centipawns. The screen stops once material is settled, before the longer source line ends. |
| `Vb695` | Unverified → capture-supported | Mixed-score comparison passes; a unique bounded capture settles a 400-centipawn gain before the longer source line ends. |
| `Poc3m` | Rejected → engine-supported | An exact mate in one refutes the apparent recapture at the audit horizon; `...Qxd7` retains a bounded 500-centipawn gain. |
| `2izAk` | Rejected → engine-supported | The same horizon check finds an exact mate after a poor recapture; the bounded material target is 200 centipawns. |
| `brNEy` | Engine-supported → unverified | The added horizon scan raises capture visits from 1,610 to the 3,000-visit cap. Its recorded line still matches the source; this is a budget limit, not an engine refutation. |

A separate local sensitivity replay used `brNEy`'s saved v4 native receipts
and changed only the capture-visit cap from 3,000 to 5,000. It recovered
`engine-supported` with a bounded 200-centipawn gain at 3,493 visits. This
replay is supplementary analysis, not a result in the uploaded journal.

The remaining 19 rejections lack a 200-centipawn gap at some solver step.
`37WF7` and `NRp9g` remain unverified because stronger defenses postpone the
material gain beyond three solver moves. In `37WF7`, the source defense
`...Kd8` is weaker than the engine's `...Ke7`; retire it from the short
material-puzzle shortlist. `NRp9g` can be considered separately under a
declared longer material or advantage goal. The third unverified case is
`brNEy`, which hit the capture-visit cap. These withheld decisions are not
proofs that the positions have no tactic.

The full reason counts and case notes are retained in
[the machine-readable review](practical-material-v4-001.review.json). Keep v4
run identity frozen; a later v5 can reduce horizon work by shortlisting
SAN-marked mates before mutating the board, with its own output folder.
