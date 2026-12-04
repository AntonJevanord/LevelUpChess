# Pegasus mate-three proof-budget comparison

Both runs examine the same **1,200 frozen recorded roots and 27 PV
nominations**, with exactly three solver moves, 320k-node screening and a
500,000-visit proof cap. The only changed declaration is the proof time cap:
**60 seconds becomes node-only verification**. Candidate IDs, full supplied
provenance, source/engine identity inputs and all saved screening results
match. The nomination files are byte-identical.

| Result | 60-second run | Node-only run |
| --- | ---: | ---: |
| Verified bank | 2 | 6 |
| Variant-exclusive / ordinary bank | 2 / 0 | 4 / 2 |
| Exported pack | 2 | 4 |
| Ambiguous decisions | 12 | 34 |
| Time-limit outcomes | 27 | 0 |
| Node-limit outcomes | 0 | 1 |
| Main proof visits | 1,325,019 | 3,458,213 |
| Main proof time | 34m 02.935s | 1h 55m 16.013s |
| Recorded relevance-proof time | 32.304s | 2m 02.654s |

The **27 former timeouts become 22 ambiguous decisions, four verified
puzzles and one remaining node-limit result**. Two recovered puzzles are
variant-exclusive; two are ordinary mates. All six accepted entries belong
to different parent roots. The rounded 90% relevance target exports the
four exclusive entries and leaves both ordinary entries in the bank.

Wall times are observations from an uncontrolled host. Matching inputs and
screens isolate the changed declaration, but do not establish identical
machine throughput. Screening, source replay and other overhead are not
included in the proof-time figures.

## Where the node-only work went

| Outcome | Count | Visits | Main proof time |
| --- | ---: | ---: | ---: |
| Shorter than three moves | 31 | 30,576 | 56.031s |
| Ambiguous | 34 | 2,557,422 | 1h 19m 31.900s |
| Proved | 6 | 370,214 | 12m 35.996s |
| Node limit, still unproven | 1 | 500,001 | 22m 12.086s |

Most main-proof time went into establishing ambiguity, which can occur at
the root or a later solver turn. A timeout is not evidence of a valid lost
puzzle. Likewise, the remaining node-limit result is **unproven**, not a
proof that no mate exists. The counter stops on its first over-budget visit,
which explains the recorded value of 500,001.

The unresolved candidate is `654aa505765b4b379a026ee2866e73d52484f579bac44db4e0a1d003a9b686d3`,
from `mixed-8-20_e-d_w`, ply 51. The largest completed ambiguous case took
459.487 seconds and 133,781 visits. The largest successful proof took
166,751 visits and 310.247 seconds; that puzzle is ordinary and bank-only.

Mate in three allows **five plies**: solver, defender, solver, defender,
solver. This verifier's visit allowance bounds work over that tree and its
iterative shorter-bound checks; it is neither a requested depth nor a target
that every position must consume. Finding one mating line, establishing
that every defense loses, and checking unique solver choices are different
requirements.

## Phase coverage

| Phase | 60-second verified / timeouts / ambiguous | Node-only verified / node limit / ambiguous | Node-only main proof time |
| --- | ---: | ---: | ---: |
| Recorded roots | 1 / 9 / 4 | 2 / 0 / 12 | 25m 31.003s |
| PV continuations | 1 / 18 / 8 | 4 / 1 / 22 | 1h 29m 45.010s |

The recorded phase also contains the same 31 shorter-mate results in both
runs. The other sampled roots have no qualifying tactical screen or repeat
a sampled position. The comparison's JSON retains all 72 main-proof cases
and the 27 changed outcomes for subsequent profiling.

## Exported packs and practice observations

Both prior exclusive puzzles remain in the new pack. Two additional
exclusive puzzles come from `equal-4_d-e_w`, ply 64, and
`mixed-12-20_open-d_w`, ply 61. Pack numbering is local to each file; the
new pack's `3a` is the previous pack's pawn mate `2a`.

The 60-second pack's practice log records two solves, no hints or wrong
attempts and 149.999 seconds of active time. The node-only pack's log records
four solves, one hint, two wrong attempts and 169.919 seconds of active time:

| New-pack label | Active seconds | Hints | Wrong attempts |
| --- | ---: | ---: | ---: |
| 1a | 7.414 | 0 | 0 |
| 2a | 12.460 | 0 | 0 |
| 3a | 21.199 | 0 | 0 |
| 4a | 128.846 | 1 | 2 |

The earlier upload confirms prior attempts for the two retained puzzle IDs.
The logger's clean-solve count and `seenInRecordedRuns` flag do not establish
human freshness. Prior exposure to the other positions or tactical families
is unspecified. These logs validate actions and navigation, not a calibrated
human rating or a fresh-position difficulty comparison.

## Retained evidence and verification scope

The exact six uploads for each run are pinned in the
[60-second source manifest](pegasus-mate-three-001.sources.json) and
[node-only source manifest](pegasus-mate-three-node-only-001.sources.json).
Owner, candidate and private-rule checksums pass. Each run's 22 analysis
fingerprints match their validated LF/CRLF spellings. The original reports
and parent/quota selections reproduce exactly.

The old run's two accepted histories (152 plies), six solver certificate
nodes and two mate leaves replay correctly. The new run's six accepted
histories (412 plies), 20 solver certificate nodes and eight mate leaves
also replay correctly. Participation tags match throughout. Both practice
logs replay: six/12 accepted solver moves and ten/20 played plies,
respectively, including automatic replies and SAN. The two rejected new-run
attempts were legal moves outside the required mating line.

This review started no native searches and did not repeat rejected proofs,
exhaustive uniqueness searches or ordinary-movement searches. Nominations
match the previously audited 60-second set byte-for-byte; they were not
regenerated here. Complete terminal collector runtimes were not supplied.
Detailed case data and practice summaries are retained in
[the comparison JSON](pegasus-mate-three-node-only-001.review.json).

The evidence supports profiling and improving the verifier before another
broad increase in proof budgets. Keep new verifier experiments separate
from these immutable runs and compare conclusions, certificates and costs
on these same roots.
