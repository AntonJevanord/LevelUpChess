# Completed mate-proof benchmark comparisons

Four uploaded Markdown reports compare the same five diagnostic cases at
5-second, 15-second, 100,000-visit node-only and 5,000,000-visit node-only
limits. The last run completed every case in both verifiers.

| Case | Result in both | Original seconds | Prototype seconds | Original / prototype |
| --- | --- | ---: | ---: | ---: |
| `251b84461527` | ambiguous | 12.056 | 5.962 | 2.02 |
| `c43bb095bf0b` | ambiguous | 78.182 | 73.240 | 1.07 |
| `9f45b3385b33` | ambiguous | 258.646 | 130.025 | 1.99 |
| `2ff0b975f87a` | proved | 13.114 | 13.430 | 0.98 |
| `654aa505765b` | ambiguous | 992.752 | 197.389 | 5.03 |
| Total | all five agree | 1,354.750 | 420.046 | 3.23 |

That is **22m 35s versus 7m 00s**, saving about **15m 35s / 69%** on this
selected set. The proved mate is essentially tied; most savings arise from
establishing ambiguity. The middle ambiguity varied in its relative wall
time across runs, so its small apparent advantage is inconclusive.

## Why the shorter reports need different interpretation

| Limits per verifier | Original completed | Prototype completed |
| --- | ---: | ---: |
| 20,000 visits / 5 seconds | 0/5 | 1/5 |
| 50,000 visits / 15 seconds | 2/5 | 2/5 |
| 100,000 visits / no time cap | 3/5 | 4/5 |
| 5,000,000 visits / no time cap | 5/5 | 5/5 |

The 100k run took longer in the prototype overall, but it completed one more
case. Summing those times does not compare equal completed work. Likewise,
two time-limited results do not establish equivalent progress. Work visits
are implementation-specific checks rather than identical position expansions.

Whenever a case completed, its status, work visits, board count, public
legal-move count and cache hits reproduced across the reports. Wall time
varied. All paired conclusive classifications agree.

## What improved

In the fully completed run, board construction fell from **61,568 to
20,004**, and public legal-move calls fell from **33,784 to 16,255**. Only
nine cache hits occurred. The evidence therefore points mainly to avoiding
unnecessary existence/uniqueness work, rather than substantial transposition
reuse.

The previously 500k-limited case now ends as ambiguous: the original needed
584,376 work checks, while the prototype needed 113,326. Neither consumed
the full five-million allowance. The original mining run's unknown decision
is preserved; this separate diagnostic supplies the later conclusion.

## Decision and evidence limits

These results support a broader opt-in trial. They do not establish a
whole-miner speedup or general correctness across variants: the five cases
were deliberately selected for cost and outcome, and four reject ambiguity.
Compare additional known positions and ordinary-movement relevance proofs
before switching a miner. Reuse archived conclusive original outcomes where
possible rather than repeating every slow original proof.

The [source manifest](pegasus-proof-comparison-002.sources.json) pins all four
exact uploaded reports. [Review data](pegasus-proof-comparison-002.review.json)
retains parsed rows, limits, totals and checks. No benchmark JSON files were
supplied, so implementation/input fingerprints, full candidate identities,
ambiguity witnesses and certificates were not independently verified or
replayed in this review. No additional searches were run.
