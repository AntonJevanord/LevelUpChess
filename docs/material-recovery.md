# Non-capturing material continuations

Version **0.20.13** adds a separate verifier and resumable seven-position
experiment. It reuses the saved native analyses from the node-only control
test; it needs no new games or Stockfish searches.

The earlier verifier could see a recapture threat but could not try a quiet
save. In the authored queen puzzle, `Qf7+ Kd4 Qxa2 Fb4` left the queen
attacked. The new verifier can try `Qf2+`, a retreat, a block or any other
legal solver move. Every actual continuation uses one of the four settling
plies. A virtual static threat probe does not count as a move.

During settlement the defender gets every capture, promotion and checking
move, and every legal evasion when in check. Immediate terminal defenses,
including quiet moves that force a draw, also prevent acceptance. Other
nonchecking strategic quiet defenses are outside this bounded policy; the
result describes a short tactical material gain, not permanent safety.

The material target remains a net gain of two points under the declared
base-piece-plus-upgrade-level table. These are not Stockfish evaluation
centipawns or fitted material estimates.

## Validation and current results

Every accepted strategy is replayed by an independent validator. It checks
the exact source history, legal moves, material counts, required defenses,
castling/gating/en-passant rights, clocks and repetition context. Tests also
cover recaptures, multiple winning answers, quiet mate threats, immediate
draws, promotions, altered goals and cancellation/resume.

The seven-position integration run at **2,000 visits per question**, with
no proof clock, proved and replayed both simple authored queen captures.
One requires Pegasus movement; the other works with ordinary knight
movement too. The archived capture and all four two-move questions reached
the visit cap. These remain unresolved, rather than rejected puzzles.

A separate two-move strategy beginning `Qf7+` passed independent replay,
including twenty quiet recovery nodes across its defensive branches.
That proof restricts the first move. It establishes a working strategy,
not uniqueness over the other legal first moves. The full-root check at
10,000 visits still capped. Extra defensive obligations also make this a
different policy from the old verifier, so elapsed times do not measure an
isolated speed improvement.

The [archived local review](../experiments/puzzles/results/material-recovery-001.review.md)
retains the complete campaign and separate strategy witness. Recheck it
without starting any new proof search using
`node scripts/review-material-recovery-001.js --check`.

## Completed 80,000-visit follow-up

The [laptop follow-up](../experiments/puzzles/results/material-recovery-002.review.md)
finished all fourteen decisions on the five unresolved controls. It reused
the saved native searches, kept the four-ply settling bound and used no
proof time limit.

| Question | Result | Visits | Proof time |
| --- | --- | ---: | ---: |
| Archived one-move Pegasus capture | Full-root proof; upgrade-exclusive | 41,356 | 8m 06s |
| `Qf7+` two-move strategy | Restricted first move proved | 6,391 | 1m 30s |
| Same puzzle, including other first moves | Visit-limited | 80,001 | 15m 33s |
| Other three two-move questions | Each visit-limited inside its first strategy | 80,001 each | 15–17m each |

Both positive strategies independently replay. The first confirms an
already known puzzle under the stronger policy. The second confirms that
quiet recoveries work, but does not establish a unique puzzle answer.
No new two-move puzzle passed the complete test.

Total reported proof work, including the ordinary-movement comparison,
was **73m 40.552s**. Recorded stage wall time was **73m 47.347s**, including
**6.082s** of independent replay. The cost is overwhelmingly in searching,
rather than replaying successful certificates.

The four capped questions all stopped in settlement or an associated move
edge. Three had not completed even their first candidate strategy.
The `Qf7+` full-root check entered 23 of 25 first moves, but entering a move
does not mean it was refuted: horizon-unknown branches remain unresolved.
More visits do not change that four-ply horizon.

Every main search filled the 2,048-entry cache and recorded zero hits.
The next work is to trace unresolved branches and profile move generation,
board creation and ordering before another budget increase. The saved
metrics do not identify how much time each API operation took. Keep this
completed run as the benchmark for those changes.

## Overnight 320,000-visit run

The [overnight result](../experiments/puzzles/results/material-recovery-003.review.md)
adds a complete proof for the `Qf7+` puzzle at **137,516 visits / 24m 50s**,
covering every legal first move. Its ordinary-movement comparison also
proves the goal, so this is an ordinary tactic with variant pieces present,
rather than an upgrade-exclusive win. It remains a research certificate
until the viewer supports the new recovery nodes.

The other three two-move questions each exhaust **320,000 visits** while
still examining their first strategy. All proof stages together report
**3h 52m 06.775s**. The known one-move positive is retained, but increasing
the cap again is a poor next experiment for those three positions.

The next step is [bounded profiling](material-recovery-profile.md): trace
settling branches and measure rule/API costs before changing search order
or replacing the verifier. Keep the saved runs and their code identities
intact. The original Markdown report was not supplied for this batch;
the archive distinguishes a reconstructed report from the four raw uploads.

## Reproduce or resume the controlled experiment

Pull the update, then check the bundled evidence:

```powershell
git pull
npm.cmd run puzzles:material:recover -- --check
```

To run all seven controls at the default 10,000 visits:

```powershell
npm.cmd run puzzles:material:recover -- --out puzzle-results/material-recovery-10k
```

The focused larger experiment covers only the five positions still capped
in the integration run. It uses **80,000 verifier visits per question** and
**no time limit**:

```powershell
npm.cmd run puzzles:material:recover -- --out puzzle-results/material-recovery-80k --proof-nodes 80000 --only archived-positive,authored-03,authored-04,authored-05,authored-06
```

Progress prints after each stage and updates `report.md` and `report.json`.
Ctrl+C preserves completed decisions; resume with:

```powershell
npm.cmd run puzzles:material:recover -- --resume puzzle-results/material-recovery-80k
```

Resume retains the limits, selection, rules and implementation. It does
not retry a completed cap. Changing those inputs requires a new output
directory. The runner avoids repeating a restricted first-move probe when
the full search already used its entire budget on that same strategy.

Outputs include copied inputs, the implementation receipt and a durable
`proofs.jsonl` journal. Restricted strategies are labeled separately from
full-root proofs. Recovery choices need not be unique; the core puzzle
answer still must pass the full-root uniqueness search. Minimum solution
length is not audited.

These are research certificates. The existing miners and browser pack
format retain their earlier verifier. Review the controlled results before
adding the new certificate type to the viewer or running a broad material
mining campaign. For the larger run, send `report.md`, `report.json` and
`proofs.jsonl`.
