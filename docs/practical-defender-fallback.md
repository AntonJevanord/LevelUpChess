# Displayed-defense fallback pilot

The completed revised standard-chess benchmark accepted 299/300 mate
positions and 274/300 material positions. [The archived review](../experiments/puzzles/results/practical-revised-001.review.md)
breaks down the remaining cases. This new command changes only mate training
line selection; `puzzles:screen:v2` and its completed runs remain unchanged.

When an earlier mate continuation fails after a uniquely supported solver
prefix, `puzzles:screen:v3` checks up to two fresh defender MultiPV moves.
Both must be legal, from a complete same-depth search, and lose by mate in
the **same number of remaining solver moves**. Each alternative is then
screened again from its own position. A shorter or unverified mate, an
incomplete receipt, or an ambiguous solver continuation cannot be promoted
to an accepted candidate. Every attempted search and reason is recorded.

```powershell
git pull
npm.cmd run puzzles:screen:v3 -- --input puzzle-results/lichess-600/lichess-600.json --goal mate --out puzzle-results/defender-fallback-mate --limit 25
npm.cmd run puzzles:screen:v3 -- --resume puzzle-results/defender-fallback-mate
```

Use a new output directory. The source, inputs, engine binary and v3 policy
are fingerprinted for resume. The displayed line is still a sampled candidate,
not a proof against every legal defense. Lichess's supplied answer is used
only after screening to compare lines, never to choose one.

`gwssC` is the key control: after `g5g6`, `...Rf7` allows three mating solver
moves at the next step, whereas `...Rf5` and `...Rf6` each leave one. A valid
alternative can make the displayed training line clearer while retaining the
same mate length. The broader question of accepting every earlier solver
branch belongs in a separate puzzle-tree policy.

Second-ranked **solver** moves are a different diagnostic. In the two
remaining delayed material cases, `37WF7` and `NRp9g`, the saved runner-up
solver moves are much worse and do not recover the three-move payoff. Their
selected **defensive** continuations delay the material gain. Future mining
can inspect runner-up solver PVs as nominations, but a failed preferred line
alone cannot establish that the runner-up is the unique adequate solution.
