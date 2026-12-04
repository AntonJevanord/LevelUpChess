# Pegasus node-only proof pilot

The first three of fourteen original mate-in-three timeouts were rechecked
with the same saved 320k-node engine screens, a 500,000-visit proof cap and
**no wall-clock proof cap**. No new games or PV continuations were searched.

| Source game / ply | Original result | New result | Proof visits | Proof seconds |
| --- | --- | --- | ---: | ---: |
| `equal-4_open-e_w` / 47 | 15-second timeout | Ambiguous | 151,967 | 217.448 |
| `equal-4_quiet-e_w` / 65 | 15-second timeout | Verified ordinary mate in three | 54,038 | 100.418 |
| `equal-12_open-e_w` / 193 | 15-second timeout | Ambiguous | 10,307 | 13.623 |

All three proofs completed below the node cap: **216,312 visits and 331.489
seconds** in total, compared with 45.071 seconds of original proof work.
These times exclude source replay, screening and other overhead. The visit
counts also grew; this is not a machine-speed benchmark.

Ambiguity means multiple qualifying solver moves at the root **or a later
solver turn**. The saved decisions do not identify the ambiguous turn.
Resolving a timeout therefore need not produce another usable puzzle.

## Why the exported pack is empty

The verified bank contains one new ordinary tactic and no variant-exclusive
puzzle. With a one-puzzle pack, the rounded 90% exclusive target requires
one exclusive puzzle, so exporting zero is expected. The complete ordinary
puzzle remains in `candidates.jsonl`; it has not been lost.

Its two branches are:

- `Qxf3+ Rxf3 Re1+ Rf1 Rxf1#`
- `Qxf3+ Kg1 Qg2#`

The source contains a Pegasus, but this mating tree still works when its
movement is replaced by ordinary knight movement. The upgrade is not needed
for the tactic.

## Verification and retained evidence

The four exact uploads are retained with raw/archive SHA-256 checksums in
[the source manifest](pegasus-node-only-001.sources.json). The owner and
journal hashes, selected first-three root IDs, cached screens, full source
histories and engine identity match the archived baseline. The adapter
fingerprint matches its Windows CRLF spelling. The uploaded report
reproduces exactly, as does the rounded bank-to-pack selection.

The accepted puzzle's complete 65-ply source history, every recorded legal
defense and both mating leaves replay correctly. Participation tags match,
and the ordinary-demoted mating tree also replays. This audit started no
native searches and did not repeat exhaustive alternative-solver-move
searches. Complete original collector runtime files and the study's
nominations file were not supplied. Detailed results are in
[the review data](pegasus-node-only-001.review.json).

## Next step

Node-only verification is practical for a small mate-only batch. It recovered
one valid ordinary puzzle here, but no new variant-exclusive puzzle; the
other eleven original mate timeouts remain untested. The current focus CLI
selects a prefix, so a full fourteen-root run would repeat these three.

Keep broad material retries on hold. A short mate-only 1–2-move/PV pass is
the next useful comparison for learning patterns and testing continuation
yield. Review longer node-only mate batches separately; three selected
roots do not predict their yield or human difficulty. See the
[testing guide](../../../docs/pegasus-puzzle-testing.md) for commands.
