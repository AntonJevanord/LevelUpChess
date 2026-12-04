# Independent displayed-line uniqueness audit

16/16 newly accepted later-ambiguity cases examined. {"passed":16}.

43 displayed solver turns checked: 27 fresh strict local proofs; the remaining openings reuse the exact completed strict audit.

A strict result ambiguous only deeper in the tree establishes a unique move at its own root: the audited algorithm checks every root alternative before descending. The winning root move and minimal bound must also equal the displayed move and remaining bound. Caps remain unknown. The new played-line prover is never called by this audit.

| Question | Status | Solver turns | Strict local proofs | Seconds |
| --- | --- | ---: | ---: | ---: |
| fd69965701f8 | passed | 2 | 1 | 0.941 |
| a65a7483454b | passed | 2 | 1 | 0.273 |
| bbb7b4e89a79 | passed | 2 | 1 | 0.221 |
| 681083b24e63 | passed | 2 | 1 | 0.359 |
| fc3650cb6346 | passed | 2 | 1 | 0.290 |
| a8e6871b6511 | passed | 3 | 2 | 1.496 |
| 359f7d7777f7 | passed | 3 | 2 | 1.298 |
| f741702af7ba | passed | 3 | 2 | 1.415 |
| c8d12cc35006 | passed | 3 | 2 | 1.353 |
| 079b6df9c433 | passed | 3 | 2 | 1.637 |
| 1cb6846aeb99 | passed | 3 | 2 | 1.656 |
| 0668df43be9e | passed | 3 | 2 | 1.827 |
| 0a0856457ddd | passed | 3 | 2 | 1.411 |
| f8109be612b8 | passed | 3 | 2 | 1.345 |
| 1b0160a87416 | passed | 3 | 2 | 2.246 |
| ae077722cf8f | passed | 3 | 2 | 1.416 |

Before uniqueness checks, every complete mating certificate is replayed with its full original history and every legal defensive reply. The displayed moves are validated against that full certificate and then replayed legally through checkmate. Subsequent local proofs receive the original source prefix plus the already displayed moves, not a FEN-only restart.

Per fresh local proof: 1000000 work visits, no proof clock. No native analysis engine, screening, relevance classification, tags or puzzle export is performed. Input comparison/reference/source hashes, profile snapshots and actual verifier/rules/helper/WASM fingerprints are retained in JSON.
