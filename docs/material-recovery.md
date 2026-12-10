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

## Run the controlled follow-up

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
