# Simplified verifier pilot review

All seventeen uploaded files are retained under a byte/checksum manifest, alongside a source snapshot from commit 225ebcc0c49e51360560c41d458b9c77bbf1838c. Seven summaries reconstruct from their journals. The 600 CSV/JSON puzzle records agree, and every setup plus all 1,800 listed solution plies legally replay; listed mates and material gains match. The 104 historical position-receipt checksums also validate. No engine or proof search ran for this review.

| Workload | Rows | Supported candidates | Recorded time | Median per row |
| --- | ---: | ---: | ---: | ---: |
| Lichess material, 250k / depth 14 | 300 | 178 | 269.076 s | 669 ms |
| Lichess material, 3M / depth 20 | 300 | 191 | 1883.827 s | 5844 ms |
| Lichess mate, 250k / depth 14 | 300 | 247 | 102.843 s | 312 ms |
| Lichess mate subset, 3M / depth 20 | 300 | 240 | 1250.554 s | 3818 ms |
| Pegasus original + null, 250k / depth 14 | 208 | 24 | 96.753 s | 431 ms |
| Pegasus original + null, 500k / depth 16 / five moves | 208 | 24 | 195.247 s | 830 ms |

Support labels are heuristic screening outcomes. Mate candidates follow an actual mating line and pass budgeted fastest-mate comparisons; material candidates pass their stated engine/capture screens. They are not interchangeable with exhaustive all-defense certificates.

Deeper material searches gain 36 candidates and lose 23, leaving a net increase of 13 (178 to 191) for 7.00 times the recorded cost. Deeper mate searches gain 26 and lose 33 on the same 300 mate roots (247 to 240), at 12.16 times the cost. The mate node/depth settings are absent from the summaries but their run keys reconstruct exactly using the saved source and dataset line-ending variants. The deeper all-600 mate run also returns zero candidates on its 300 material rows.

The cheap original/null Pegasus comparison gives 9 original supports and 15 null supports, with 2 source positions represented by both arms and 22 by either. The deeper comparison gives 10 original and 14 null, still 22 source positions. These are different hypothetical side-to-move questions, so null yield is candidate discovery, not an accuracy or verifier speed improvement. Three null positions are explicitly skipped for passing in check.

The sample is a valuable positive-control benchmark. Its fixed groups, quality filters and rating bands do not represent random mining positions; listed material gains do not prove the same gain against every defense. Add independently checked negative/ambiguous controls and review the fast/deep disagreement cases before treating support rates as accuracy. Preserve a cheap-screen/deeper-confirmation funnel rather than applying the deepest budget to every root. Original Pegasus wide source/profile histories and actual engine executable fingerprints were not supplied, so those identities remain limited.

All 37 cheap and 45 deeper mate inconclusives end with incomplete-multipv. Their solver-step counts are 19/10/8 and 20/14/11 respectively. This label also covers bound/depth/duplicate-PV validation failures; the rejected raw pair and exact failing guard were not retained. Record those details and consider an earlier fully valid common-depth pair before assuming that deeper search fails to find the tactic.

Four Lichess mate-in-one examples independently have two legal mating moves each. Their ambiguity rejection is appropriate for a unique-answer policy; not every positive database puzzle is a unique-answer positive control. The exact witnesses are retained in JSON.
