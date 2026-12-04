# Selected mate verifier: reference validation

Use the bounded existence/uniqueness verifier for **new mate runs**, through
`puzzles:mine-fast` and `puzzles:study-fast`. Keep the original commands for
their existing runs. Material verification is unchanged.

The [complete result](pegasus-proof-validation-001.md) and
[compressed JSON](pegasus-proof-validation-001.json.gz) retain all questions,
source-owner/file hashes, implementation/WASM receipts, outcomes, certificates,
ambiguity witnesses and rule-call counters. The reusable command is
`puzzles:proof-validate`.

## Correctness evidence

All saved mate proofs from the [short/PV study](pegasus-short-pv-001.review.md)
and [node-only mate-three study](pegasus-mate-three-node-only-001.review.md)
were included, plus their ordinary-movement proof comparisons. These are
**204 distinct questions: 172 main proofs and 32 counterfactuals**. Different
histories or bounds remain different questions; none were discarded for cost.

| Question/result | Count | Historical comparison |
| --- | ---: | --- |
| Main: unique mate | 57 | All match; every returned certificate independently replayed |
| Main: ambiguous | 84 | 83 match; one previously capped question now settled |
| Main: too short | 31 | All match |
| Ordinary movement: no forced mate within the bound | 32 | All match |

**203 conclusive historical answers matched, with no disagreement or new
limit hit.** The remaining historical cap is informational rather than a
conclusive reference. It now resolves as ambiguous after **113,326** work
visits, reproducing the experimental count in the user's larger benchmark.
Its witness occurs two plies after the root: Black has both `g5g3` and
`h2h1` as bounded winning continuations. The old capped decision is preserved.

Of the 84 ambiguity witnesses, **56 occur at the root and 28 later**. The
strict remaining-root-bound uniqueness policy is unchanged, including weak
defenses with multiple finishing mates. No additional answer policy is enabled.

Main questions retain their full source history. Counterfactual questions
start at the unchanged puzzle root, following the original relevance policy.
The main rules use the same canonical gated-FEN adapter as the actual miner:
an initial standalone audit omitted it and stopped on native serialization of
empty castling rights. The complete archived run was restarted with the proper
adapter; neither mate algorithm nor the frozen rules bundle was changed.

## Runtime and limits

Each question allowed one million implementation-specific work visits, no
proof time cap and at most 2,048 memo entries. Summed current proof-call wall
time was **25m 56s**. Public calls recorded 135,162 board creations and 124,233
legal-move requests, with 227 cache hits. This reuses old conclusions instead
of rerunning the old verifier, so it is **not a matched-machine speed test**.

The earlier [five-case benchmark](pegasus-proof-comparison-002.review.md)
remains the matched timing evidence: about **3.2×** across those selected
cases, mostly from faster ambiguity decisions; its accepted mate was tied.
Do not apply that factor to native screening, all possible variants or the
unchanged material proof. The corpus here focuses on Pegasus. Separate rule
fixtures cover quiet keys, promotion, en passant, castling, native custom
movement, draws, history, all defenses, deeper ambiguity and bounds through
five solver moves.

## Integration and follow-up

The new adapters bind their own code and selected prover into run identities.
Tests exercise new-run resume, original-baseline cached-screen reuse and
original-run resume after a fast study. Original commands reject the added
fingerprints rather than silently changing a verifier mid-run. All **24**
published legacy analysis/runtime files remain byte-for-byte unchanged.

The separate [one-move material pilot](pegasus-material-one-001.md) found ten
unique bounded wins and two ambiguous positions among twelve old too-short
roots. Those certificates still need relevance, tags and human review before
export. The [expanded study plan](../../../docs/puzzle-expanded-study.md)
keeps material separate and corrects the per-game, PV and command limits.
