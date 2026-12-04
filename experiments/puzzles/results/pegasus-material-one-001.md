# Pegasus one-move material pilot

12/12 positions examined; {"ambiguous":2,"proved":10}. Main proof time: 36.15 seconds.

These twelve recorded positions previously qualified as shorter than the baseline minimum of two solver moves. This pilot asks for a unique one-move material win with the same 200-unit gain and four-ply tactical-settling policy. It is a deliberately selected diagnostic, not an estimate of material-puzzle yield across all games.

Each proof has a 500,000-visit and 15-second cap. The experimental mate verifier is not used here. Saved Stockfish PVs only order moves; no new native searches or games are started.

| Candidate | Game | Source ply | Result | Seconds | Work visits |
| --- | --- | ---: | --- | ---: | ---: |
| 2fa72587e979 | mixed-8-20_fianchetto_w | 30 | ambiguous | 5.491 | 424 |
| 2b42bb70c6a0 | equal-4_open-e_w | 20 | proved | 3.260 | 280 |
| 1e7912107836 | equal-8_open-d_w | 87 | proved | 3.052 | 276 |
| 24922da12b77 | equal-20_fianchetto_w | 95 | proved | 0.589 | 53 |
| eac814a90cfc | mixed-12-20_quiet-e_b | 97 | proved | 0.834 | 80 |
| d020f8198213 | mixed-4-20_open-e_w | 42 | proved | 6.026 | 391 |
| d83f0b2e1ec3 | equal-12_start_w | 269 | proved | 0.624 | 59 |
| 0f52d186ce5a | mixed-12-20_open-e_w | 90 | proved | 2.737 | 258 |
| 49ec0d07cf08 | equal-12_d-e_w | 63 | proved | 1.002 | 101 |
| e8ac6b5b6d85 | mixed-4-20_fianchetto_w | 49 | ambiguous | 3.846 | 335 |
| 8caf3c18b1df | mixed-8-20_e-d_b | 68 | proved | 7.675 | 584 |
| 7beeccc6c664 | equal-16_fianchetto_w | 114 | proved | 1.017 | 76 |

10 proved material certificates were independently replayed with the complete source prefix, every legal core defense and all declared tactical-settling branches. Their values use base-plus-level counting units, not fitted fairy-piece prices.

No ordinary-movement relevance check, participation tagging or human-quality review is performed. These are not export-ready puzzles. Caps remain unproven, and broader material proofs can cost substantially more than this one-move subset.

Source manifest SHA-256: `85da2bb500ddd98de0b4355d6c1c3c12a8d080005ce0bfb01acf9789d7373eb7`. The JSON retains the exact archive/raw source receipts, implementation/WASM hashes, full histories and any proved certificates. Use --check to validate those receipts and replay accepted certificates without repeating rejected searches.
