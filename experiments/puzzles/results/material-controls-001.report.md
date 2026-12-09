# Verified material controls

Seven fixed questions: one retained game-derived positive and six user-authored positions. F is Pegasus (NAD). The goal is a gain of at least two declared material points; Pegasus counts as six and a queen as nine. Each proof question has a 10,000-visit, 15-second cap and four-ply tactical settling. Native MultiPV is advisory ordering only, not a uniqueness or value certificate.

| Case | Requested solver moves | Advisory first move | Full-root result | Restricted-root strategy | Movement relevance |
| --- | ---: | --- | --- | --- | --- |
| archived-positive | 1 | Fxb5+ | proved | same as full | exclusive |
| authored-01 | 1 | Fxh5 | proved | same as full | exclusive |
| authored-02 | 1 | Fxg5 | proved | same as full | ordinary |
| authored-03 | 2 | Fxg4+ | unproven / proof-time-limit | unproven | not checked |
| authored-04 | 2 | Qf7+ | unproven / proof-time-limit | unproven | not checked |
| authored-05 | 2 | Be7+ | unproven / proof-time-limit | unproven | not checked |
| authored-06 | 2 | Fg6+ | unproven / proof-time-limit | unproven | not checked |

3 puzzles passed full-root proof, independent certificate replay, participation tagging and conclusive movement comparison. Restricted-root proofs never enter the pack. Unknowns are not failed tactics; the exact-bound proof does not establish minimal length, and later solver uniqueness is stricter than the displayed-line-only mate policy.

The archived positive is Fxb5+: a two-square diagonal jump captures the queen and checks the king. All four legal replies retain a gain; axb5 leaves 9−6=3 points, including delayed recaptures in the settling tree. It is a short positive control, not a multi-move showcase.

Import material-controls-001.puzzles.json in the puzzle menu. The report retains complete histories, full certificates and diagnostic metrics. Run node scripts/verify-material-controls.js --check for receipt and certificate replay without new searches. Existing miners, owned runs and frozen verifiers are unchanged.
