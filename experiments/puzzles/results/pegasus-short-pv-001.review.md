# Pegasus short-mate continuation study

The run reused the same 1,200 sampled roots from the 104-game Pegasus
collection, with 1–2-move mate goals, a 500,000-visit / 15-second proof cap,
and a separate bounded PV-continuation phase. All 69 nominated continuations
were examined. No new source games were collected and material proofs were
disabled.

| Phase | Examined | Verified bank | Variant-exclusive | Ordinary | Main-proof seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recorded positions | 1,200 | 9 | 6 | 3 | 42.458 |
| PV continuations | 69 | 37 | 22 | 15 | 86.134 |
| Total | 1,269 | 46 | 28 | 18 | 128.592 |

The bank contains **30 mates in one and 16 mates in two**. None of the
100 main proofs hit its time or node limit. Forty-nine were ambiguous;
five further proved positions were withheld because variant relevance was
unknown. Screening and source replay are excluded from the table. Recorded
ordinary-movement proof telemetry adds 16.936 seconds across both phases; the supplied artifacts do
not establish total wall time.

The continuation phase found substantially more verified positions without
another collection. Its 37 successes are not 37 independent tactical ideas,
and the recorded/PV cohorts are not a randomized strategy comparison.
All four original accepted bank puzzles reappear, including all three
original exclusive exports in the new pack.

## Export and related positions

The one-per-parent cap reduces the 46-entry bank to 35 entries. The rounded
90/10 relevance target exports **23 puzzles: 21 exclusive and two ordinary**.
The exported pack has twelve mates in one and eleven mates in two, from
thirteen source games. All verified alternatives remain in the journal.

No two exported roots have the same board/side/legal-rights identity, but
several are direct continuations or nearby variations of the same tactic.
A parent-root cap alone cannot remove these relationships because different
sampled roots can lead to related positions within one game.

The following numbers are **indices in the uploaded pack**, not inferred
matches to the user's manually numbered timing notes:

| Relationship | Uploaded pack indices |
| --- | --- |
| Mate-two solution reaches the mate-one root | 4 → 18 |
| Earlier mate-two version of the mate-one root | 6 → 2 |
| Mate-two solution reaches the mate-one root | 9 → 19 |
| Same source game and first move; changed position | 3 / 17 |
| Same source game and first move; changed position | 11 / 23 |
| Same source game and first move; changed position | 13 / 20 |

Broader source-game groups also include 2/6/8, 3/12/17, 5/21 and 14/22.
These are useful review labels, not claims that every position within a game
is the same tactic. Keep alternatives in the research bank; group them for
review before choosing which length or variation to publish. Neither the
shorter nor longer version is automatically better for human learning.

## Self-reported solving notes

The user supplied **23 attempt notes, 17 successes and six failures**, taking
1,410 seconds in total with a median of 20 seconds. Five explicitly familiar
or related attempts were all reported as ten-second successes. Skipped,
revisited and reordered puzzles prevent reliable assignment to puzzle IDs.
The raw note labels and outcomes are retained in
[the review data](pegasus-short-pv-001.review.json), with no asserted ID map.

This is useful feedback on navigation, recognition and variety, but it is
not an independent fresh-position difficulty sample or a calibrated human
rating. Familiar continuations should be separated from first encounters in
future timing records.

## Verification and retained evidence

The five exact uploads are retained with raw/archive SHA-256 checksums in
[the source manifest](pegasus-short-pv-001.sources.json). The owner and
journal hashes, source/engine identities, analysis fingerprints, selected
root IDs and cached recorded screens match their frozen baseline. All
69 PV nominations reproduce exactly from pinned source prefixes and saved
screens; the original report and parent/quota export selection also
reproduce exactly.

All **46 accepted histories (3,338 plies), 68 recorded solver nodes and
52 mating leaves** replay correctly in the validated profile. Every recorded
legal defense is covered and freshly derived participation tags match. This
audit started no native searches and did not rerun exhaustive uniqueness or
ordinary-movement searches. Complete original terminal collector runtime
files were not supplied; nomination reconstruction uses the pinned source
prefixes required by each candidate.

The [raw exported pack](pegasus-short-pv-001.puzzles.json) remains unchanged.
The next improvement is navigation and family-aware review/export, followed
by a fresh human sample with stable puzzle IDs and familiarity recorded.
There is no timeout evidence in this short-goal run motivating a higher
proof cap.
