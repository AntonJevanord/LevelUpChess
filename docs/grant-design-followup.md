# Grant design follow-up

Collect **200 new games** for five requested alternatives, then compare them
with the completed 720-game [design screen](grant-design-screen.md). Each new
design faces the same five board opponents, four opening cases and both
physical colors as its baseline. Keep the original run and its saved runtime;
none of its games needs replaying as a new strength game.
All 720 uploaded histories and diagnostics replay correctly, and the
[archived report](../experiments/balance/results/seirawan-designs-001.report.md)
reproduces exactly after newline normalization. The
[audit](../experiments/balance/results/seirawan-designs-001.audit.json) records
that the original owned runtime manifests were not included in the uploads.

## Five new hypotheses

| Trial cost | Movement | Baseline | Change |
| ---: | --- | --- | --- |
| 1 | `FimfnD` | `F` | Diagonal steps, plus a quiet forward two-square move with a clear intermediate square on either home rank. |
| 1 | `FimfW2` | `F` | Diagonal steps, plus quiet forward moves of one or two clear squares on either home rank. |
| 1 | `fsNbNfD` | `fsNbN` | Add a forward two-square jump to the four-jump half-knight. |
| 2 | `fhNfF` | `fhNbF` | Keep four forward knight jumps; turn the two backward diagonal steps forward. |
| 4 | `bhNfK2` | `fhNbK2` | Flip both directions: four backward knight jumps and six forward king-line destinations, one or two clear squares away. |

The `i` condition is positional: White ranks 1–2 and Black ranks 7–8 under
these profiles. It is **not a once-per-piece first-move flag**. The extra
forward moves can be available again after returning home. Neither F grant's
added forward moves can capture or cross an occupied intermediate square.
`FimfnD` preserves square color; `FimfW2` can change color with its one-square
step. Both retain ordinary diagonal F moves and captures everywhere.

The starfish-like `fsNbNfD` has five central jumps. Its forward D jump can move
or capture across a blocker, so it may help activation differently from the
two nonjumping F boosts. All components of the other alternatives can move
and capture. All grants are nonroyal; the ordinary king remains.

The uploaded screen reports F at 48.75%, `fsNbN` at 41.25%, `fhNbF` at 61.25%
and `fhNbK2` at 48.75%, from forty games each. These are descriptive scores
against their own declared baskets, with draws worth half. They justify
testing the alternatives, not a guarantee that a particular change is a buff
or nerf. Moving the diagonal steps forward trades retreat options for threats.

`WD`, `K`, `C` and `FvWsN` remain useful existing candidates. Park `KN` as a
possible level-7 grant for a later study; its 61.25% level-6 score does not
settle that price. This follow-up schedules no level-7 games or repricing of
recorded results.

## Collect only the additions

From the project folder on Windows:

```powershell
git pull --ff-only
npm.cmd run balance:grants:followup -- --check
npm.cmd run balance:grants:followup -- --out balance-results/seirawan-followup-001 --jobs 3
```

The fixed budget is **5 designs × 5 opponents × 4 cases × 2 colors = 200 games**.
Search uses 40,000 nodes, Skill 20, one thread and 32 MiB per worker, with a
400-ply limit. Three workers each use one engine and take complete color
pairs from a central queue. The cases are the untouched start and the same
ordinary-pawn prefixes: `e2e4 e7e5`, `d2d4 d7d5`, `g2g3 g7g6`.

Use a new output folder. Preflight checks the actual profiles, applied values,
army/opening positions, home-rank abilities, blockers and surviving gate
rights. Entry timing and the first normal post-prefix search evaluation remain
diagnostics; they do not adjudicate games or trigger an extra search.

Press `q` or Ctrl+C to stop now, `g` to finish active games, or `p` to finish
active color pairs. Resume or refresh the follow-up report with:

```powershell
npm.cmd run balance:grants:followup -- --resume balance-results/seirawan-followup-001
npm.cmd run balance:grants:followup -- --report balance-results/seirawan-followup-001
```

Scores use complete same-opening color pairs. Errors, interruptions,
truncations and unpaired completions remain unscored. Check White/Black,
opponent and opening coverage before interpreting a small score difference.

## Reuse the completed games

After both sources finish or stop cleanly, create a separate comparison archive:

```powershell
npm.cmd run balance:grants:compare -- --parent balance-results/seirawan-designs-001 --followup balance-results/seirawan-followup-001 --out balance-results/seirawan-comparison-001
```

This copies the saved contexts and histories into an independent archive,
validates them under their original runtimes and writes combined and matched
baseline reports. It plays no games and leaves source journals unchanged.
Keep full source folders, including their runtimes, until the copy succeeds.
Use an output separate from both source trees; active sources are rejected.
An incomplete source can provide provisional coverage, not a complete score.

Recalculate the copied archive without the original source paths:

```powershell
npm.cmd run balance:grants:compare -- --report balance-results/seirawan-comparison-001
```

The comparison matches settings, board definitions and values, opponent armies,
opening cases and engine identity. Grant movement and its declared search
prior may differ by design; show both rather than treating this as an isolated
movement-only causal estimate. Do not paste old records into the new journal
or rewrite their run identities.

## Frozen search priors

The [native query receipt](../experiments/designs/grant-followup-values-001.json)
records override-free automatic MG/EG estimates. Collection freezes and
manually verifies them for both colors and all evaluation/capture tables:

| Movements | MG / EG |
| --- | ---: |
| `FimfnD`, `FimfW2` | 373 / 416 |
| `fsNbNfD` | 470 / 525 |
| `fhNfF` | 569 / 637 |
| `bhNfK2` | 717 / 772 |

These are controlled engine search settings, not fitted material values or
approved grant prices. The board priors and existing baseline contexts retain
their recorded values. Costs remain hypotheses; confirm useful survivors more
broadly before selecting release grants. Grant-aware material fitting and the
playable gated release library remain separate work.

Validation passed 57 release tests, 1,265 full-profile native/browser position
checks and 282 focused movement cases. The comparison archive also regenerates
after its original source folders move; no strength games were collected here.
