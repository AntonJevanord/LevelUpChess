# First MultiPV screening report

Reviewed 8 December 2026. The [exact uploaded report](multipv-pilot-001.report.md)
and [source receipt](multipv-pilot-001.sources.json) are retained. Only Markdown
was supplied at this stage: the actual node budget, owner/profile identities, absolute
scores, second-ranked moves and raw native lines are not authenticated here.
Do not infer the default 80k budget solely from the count of positions.

The later [full-record audit](multipv-pilot-001.full.review.md) confirms 80k
and the saved lines. It also finds a unique defensive rook rescue after the
846-cp nomination, beyond the initial missed-recapture warning below.

## Observed costs and depth

All 48 searches completed, covering 24 positions and all nine skill cohorts.
The cohort counts are three positions each for equal 4/8/12/16/20 and mixed
12/20, and two each for mixed 4/20, 8/20 and 16/20.

| Measure | MultiPV 1 | MultiPV 3 |
| --- | ---: | ---: |
| Searches | 24 | 24 |
| Reported native search seconds | 4.998 | 4.924 |
| Mean complete depth | 13.000 | 10.375 |
| Median complete depth | 12 | 10 |
| Complete-depth range | 11–16 | 8–14 |
| Unverified nominations | 0 | 2 |

The 0.074-second difference is only 1.48%; it is not evidence of a meaningful
speed advantage. At equal declared node budgets, similar total time and
shallower MultiPV-3 lines are expected. Setup, replay and other overhead are
outside the reported search times.

Every MultiPV-3 completed depth is lower by 1–5 plies (mean 2.625). The native
best move agrees in 14/24 cases and differs in ten. This measures a search
tradeoff, not which answer is correct: several positions have tiny or zero
estimated gaps between alternatives.

## Gaps and candidates

Twenty MultiPV-3 positions have numeric gaps, with a median of 25 engine cp;
five are zero. Four gaps are withheld because the final native best move
differs from rank one at the completed common depth. That is the intended
guard against using incompatible intermediate scores.

Two positions reach the current 100-cp nomination threshold:

| Position | Gap | Reported context |
| --- | ---: | --- |
| `equal-16_open-e_w`, ply 18 | 167 | Ordinary root |
| `equal-12_e-d_w`, ply 77 | 846 | After capture, recapture available |

The retained Pegasus source game with the latter ID has White playing Rxg8,
followed by the reported best move Kxg8. This makes it a plausible
missed-recapture case, but the report does not reveal the actual second move.
The other retained game has Pegasus Fh6 as the reported best move, with
added controls near the h8 rook. Neither observation proves a puzzle, and
the uploaded probe owner is still needed to bind the roots to that source.

A positive gap may indicate a missed opportunity while both alternatives
remain winning. It need not identify a move that the opponent can punish
with forced material gain or mate. Inspect absolute scores, the second move
and its line before choosing a verification goal. Do not automatically
discard every position after a capture; a recapture can itself require
calculation.

## Next step

Inspect `probe.json` and `report.json` next. Together they contain the exact
declared settings/histories and the saved lines/nomination details. Keep the
original experiment unchanged.

After confirming the initial budget and reviewing the two nominees, a small
larger-budget comparison on the same selected positions is appropriate. If
the original used 80k, 240k is a sensible follow-up in a fresh output. Retain
the original sampling settings and executable, then compare candidate moves,
absolute scores and gap stability. Stability is useful screening evidence,
not a replacement for forcedness, uniqueness and relevance verification.

This first report supports MultiPV as an inexpensive diagnostic worth
continuing. It supplies no measured verified-puzzle yield, human-quality
result or reason to start a large proof batch yet.

Reproduce the Markdown arithmetic without engines or new searches:

```sh
python3 scripts/analysis/review-multipv-pilot-001.py --check
```

The [machine review](multipv-pilot-001.review.json) retains all reported rows
and derived counts. No probe source, native results or runtime was changed.
