# Displayed-line policy selection

Select the user's requested **unique displayed line** policy for new puzzle
runs. Multiple legal defenses remain supported and fully checked. The change
allows alternative winning solver moves after defenses the player is not
shown; it does not permit a second winning opening move or a defense that
escapes mate.

The [full comparison](pegasus-line-policy-001.md) and
[compressed record](pegasus-line-policy-001.json.gz) retain all 204 exact
questions, source-owner hashes, strict-reference receipt, implementation/WASM
hashes, outcomes, complete certificates, displayed lines and branching counts.

| Strict group | Cases | Displayed-line result |
| --- | ---: | --- |
| Proved mates | 57 | All 57 retained |
| Root ambiguity, too short, ordinary no-forced-mate | 119 | All 119 retained |
| Ambiguity after the opening | 28 | 16 accepted, 12 still ambiguous |

No proof cap or mismatch occurred. All 73 returned full certificates and
their selected lines replayed successfully. The additional proofs comprise
five mates in two and eleven mates in three. The selected line reaches the
advertised length; all solver decisions on that line are unique within the
remaining root bound. Unplayed branches retain one valid winning strategy,
which is not necessarily the only winning strategy there.

## Independent uniqueness check

The [second audit](pegasus-line-uniqueness-001.md) calls the **unchanged strict
verifier**, never the new policy prover, on the new displayed solver positions.
Its [record](pegasus-line-uniqueness-001.json.gz) binds the full comparison,
strict reference, source questions, profiles and code/WASM receipts.

All **16 cases and 43 solver turns passed**: sixteen openings reuse the strict
reference's established unique root; 27 later positions receive fresh strict
proofs with the complete original plus displayed history. Twenty-three local
proofs were fully strict; four found ambiguity only on later unplayed branches,
after proving that their own root had the same unique move and minimal bound.
There were no unknowns or mismatches. All sixteen full certificates and lines
replayed again. The fresh checks took about 19 seconds in total.

## Difficulty and runtime scope

The extra certificates have 2–119 mating leaves and up to 27 defending replies
at one solver position. These count verified defensive paths, including weak
replies; they are not counts of equally hard independent human calculations.
Retain branching, forcing moves, variant involvement and first-attempt human
logs alongside solution length instead of assigning a rating from length alone.

The main comparison used three isolated proof workers, one million work visits
per question and no proof clock. Summed per-question wall time was about
32 minutes. Its concurrency and additional accepted certificate work differ
from the strict serial audit, so those totals are not a speed benchmark.
No native screens, new games or puzzle packs were generated. Main proofs still
need relevance, tags and human review before export.

## Implementation and use

`puzzles:mine-line` and `puzzles:study-line` use separate policy/prover/validator
receipts. Original and strict-fast commands remain unchanged and retain their
own resumes. The player validates and follows `displayLine` for defense,
retry, hints and reveal; malformed imports preserve the current game. Practice
exports retain the verifier method, policy and selected line.

The [expanded study guide](../../../docs/puzzle-expanded-study.md) uses these
commands and keeps the material pilot separate. A future branch explorer must
support the alternative valid answers on unplayed branches before offering
them as interactive puzzle paths.
