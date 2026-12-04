# Unique moves on the displayed line

Defenders may have many legal replies. Every reply still has to lose within
the declared mate bound. That was already true of the strict verifier; it
did not reject puzzles merely for having several defenses.

The new policy requires one winning opening move and one winning solver move
at each later position on the **displayed line**. An unplayed weaker defense
may allow several winning continuations. The complete certificate still
records a valid mate against every defense; it no longer claims that those
unplayed solver choices are unique.

The selected line must reach the stated mate length. This keeps “Mate in 3”
and the length filters consistent with what the player actually plays. If
only a shorter line has unique decisions, the result remains ambiguous with
reason `no-unique-full-length-line`. A second winning opening move is always
rejected as `ambiguous-opening`. Limits remain unproven.

## Validation and extra yield

The [comparison](../experiments/puzzles/results/pegasus-line-policy-001.md)
reused the same 204 owner-bound questions as the strict reference audit:

| Strict-reference group | New result |
| --- | --- |
| 57 proved mates | All 57 retained |
| 119 root-ambiguity, too-short and no-forced-mate controls | All 119 retained |
| 28 cases ambiguous later in the tree | 16 accepted; 12 still ambiguous |

There were no proof limits or mismatches. Every accepted certificate and
selected line replayed successfully. The extra cases comprise five mate-in-two
and eleven mate-in-three proofs. These are **main mate proofs**, not sixteen
export-ready puzzles: relevance, participation tags and human review still
matter, and related positions can represent the same tactical idea.

An [independent audit](../experiments/puzzles/results/pegasus-line-uniqueness-001.md)
also passed all 43 displayed solver turns in those sixteen cases: sixteen
openings from the strict reference and 27 fresh strict-verifier checks of the
later positions. It established the same unique move and remaining bound,
without requiring other defensive branches to have unique solver continuations.

The full certificates for those extra cases contain 2–119 mating leaves,
with up to 27 defending replies at one solver position. The comparison records
solver positions, defensive reply counts, maximum fan-out and mating leaves.
Those are proof-tree features, not counts of equally difficult independent
human calculations. Checks, forced replies, recurring patterns, sacrifices
and variant familiarity also affect difficulty. Keep first-attempt practice
logs before assigning ratings.

## Mine and play

Use `puzzles:mine-line` and `puzzles:study-line` for this policy; the
[expanded study guide](puzzle-expanded-study.md) contains the complete commands.
Both use the faster bounded mate search. Material proof and material relevance
are unchanged. Original and strict-fast v2 mining baselines can supply cached
screens to a line study with their exact original engine and source receipts.

Every line run binds the policy adapter, prover and display-line validator in
its own identity. Resume it using the same line command. `puzzles:mine-fast`
and `puzzles:study-fast` retain the stricter all-defense uniqueness policy;
original commands retain their original implementation. Each rejects another
policy's owned outputs rather than silently changing semantics mid-run.

Pull the updated viewer before importing these packs. The player uses the
recorded `displayLine` for defender replies, hints, retry and reveal. It checks
that the metadata follows the full certificate, and a bad import preserves
the current game and puzzle. Legacy packs keep their old longest-defense
selection. Practice exports record the method, policy, chosen line and actual
moves, so attempts with the same puzzle ID remain distinguishable.

The player currently chooses the defending side. A future defense explorer
must support alternative winning answers on unplayed branches; it must not
present that branch's single certificate move as the only correct answer.
