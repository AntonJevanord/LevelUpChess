# Independent grant design screen

This is a separate research run under Seirawan development gating. It compares
eighteen independent nonroyal grants, three at each nominal cost from 1 to 6.
It changes no active playable library, selected board design, completed pilot
or existing run. The [first pilot review](seirawan-grant-review.md) motivates
the design and activation questions; the [release plan](release-validation-plan.md)
places grant selection before six-point army collection.

## Question and fixed budget

Can simple, independently designed grants provide useful choices across the
six purchase costs when deployed from original back-rank gates? The nominal
costs are hypotheses. They are not measured material values or settled release
prices, and a grant does not have to imitate an upgraded king.

Each grant faces the same five predeclared equal-cost board packages as the
other grants in its bracket. Every cell uses four common cases and both
physical colors:

**18 grants × 5 packages × 4 cases × 2 colors = 720 games.**

The board roster retains the fifteen selected designs, including confirmed
Strider, Acolyte, Duchess, Prelate and Matriarch. Exact package membership,
starting homes, semantic definitions, private letters and movement-based
MG/EG search priors belong to the frozen run declaration. Invalid duplicate
queen purchases are excluded. Home placements are part of each package,
rather than additional independent cases.

All grant moves can both move and capture. There are no quiet-only or
capture-only additions in this screen. The ordinary royal king remains;
grant captures never replace the checkmate objective. Short-range sliders
marked as nonjumping must have a clear path, even if their destinations look
similar to a leaper's.

## Movement hypotheses and opponent baskets

| Nominal cost | Three grant movements | Five board opponents |
| ---: | --- | --- |
| 1 | `fFfW`, `F`, `fsNbN` | Each selected single L1 upgrade. |
| 2 | `FsW`, `sWsnN`, `fhNbF` | Each selected single L2 upgrade. |
| 3 | `WD`, `K`, `C` | Each selected single L3 upgrade. |
| 4 | `FvWsN`, `fhNbK2`, `nNnD` | Five cyclic L1+L3 packages. |
| 5 | `ND`, `NA`, `KD` | Five cyclic L2+L3 packages. |
| 6 | `KN`, `KDA`, `NFA` | Five cyclic L3+L3 packages. |

The cycle is pawn → knight → bishop → rook → queen → pawn: the first
purchase's family is paired with the next family's purchase. Each family
appears twice in each five-package basket; there is no queen+queen army.
These higher-cost baskets sample packages rather than enumerate every legal
combination. Relative White homes are c2, b1, c1, a1 and d1 for pawn through
queen. The forced e/d/g pawn moves therefore use ordinary pawns, not upgraded
ones. Black mirrors the homes.

Notation is parsed by the bundled engine, not inferred from letter order.
`fsNbN` gives two wide forward and two tall backward knight jumps; it is not
the ignored `sfN` form. `K` and its compounds are nonroyal. Ordinary `N`, `D`,
`A` and `C` components jump. Native/browser geometry checks verify these
important exceptions:

- `snN` and `nsN` have the same blocked-knight behavior: d4→f5 is blocked
  by e4, the first sideways leg, but not by f4.
- `fhNbK2` has four forward knight jumps and six backward destinations,
  one or two clear squares along three rays. It has no sideways king steps.
- `nNnD` uses blocked knight and two-square orthogonal paths. Occupying all
  four adjacent orthogonal squares removes all twelve destinations; `ND`
  jumps over those blockers.

Directional moves mirror for Black. These distinctions are part of each
immutable rule identity.

## Run and resume

From the repository folder on Windows:

```powershell
npm.cmd run balance:grants:designs -- --check
npm.cmd run balance:grants:designs -- --out balance-results/seirawan-designs-001 --jobs 3
```

The check validates the frozen definitions, applied values, deployment rules,
actual army/opening positions and native/browser movement agreement without
playing games. Search uses **40,000 nodes, Skill 20, one thread and 32 MiB hash
per worker**, with a 400-ply limit. Three workers each use one native engine
and take complete color pairs from a central queue.

Press `q` or Ctrl+C to stop now, `g` to finish active games, or `p` to finish
active pairs. Continue and report with the same owned directory:

```powershell
npm.cmd run balance:grants:designs -- --resume balance-results/seirawan-designs-001
npm.cmd run balance:grants:designs -- --report balance-results/seirawan-designs-001
```

Use a new folder. The old `balance:grants` pilot and its resumes retain their
original declaration and runtime; this command does not extend its 258 games.
Do not combine journals across the two studies or retrofit new movement,
prices or search values into recorded games.

## Four common opening cases

| Case | Forced prefix | Purpose |
| --- | --- | --- |
| Untouched start | None | Preserve the original activation context. |
| Open e-pawns | `e2e4 e7e5` | Open central exits without spending a back-rank gate. |
| Open d-pawns | `d2d4 d7d5` | Change central structure and available exits. |
| Open g-pawns | `g2g3 g7g6` | Offer a flank development route. |

Preflight must verify each prefix under the actual upgraded army, unchanged
starting material, finite pocket and surviving gate rights. A legal pawn
prefix is not automatically an equally favorable position. These cases are
related deliberate contexts, not four random independent chess positions.
The new plan's `openingProtocol` and scheduled moves define these prefixes;
the shared deployment helper retains its original pilot's zero-prefix metadata.

Report the untouched start and pawn-developed cases separately as well as
the full declared basket. Do not choose prefixes per matchup to bring engine
evaluations closer to zero. Every candidate in a bracket receives the same
cases, opponents and search budget.

## Reading the results

A win scores 1, a draw half and a loss 0 from the grant army's perspective.
Score a cell only after both physical colors finish. Errors, interrupted
games, unpaired completions and 400-ply truncations do not become draws or
losses. Keep coverage and physical-color results beside each score.

Compare grants within their shared cost bracket first. Different costs face
different board baskets, so row scores do not rank all eighteen grants on one
unconditional strength scale. Four cases screen gross mismatches and useful
design differences; they do not establish a precise price or prove that a
small distance from 50% is meaningful.

Inspect whether the grant entered, its entry timing and remaining pocket or
gate rights. A color-bound grant may cover fewer routes after deployment;
short nonjumpers can remain trapped behind pawns. Conversely, a leaper can
activate immediately without necessarily having greater long-term value.
Late entry alone does not prove why a game was lost. Human readability,
enjoyment and counterplay remain selection criteria.

MG/EG values are **fixed movement-based search priors**, read from the native
engine for each movement and frozen before manual application and collection.
They are neither scaled from the nominal purchase cost nor fitted from these
results. The [query receipt](../experiments/designs/grant-screen-values-001.json)
archives their source:

| Movement | Frozen MG / EG |
| --- | ---: |
| `fFfW` | 277 / 309 |
| `F`, `fsNbN` | 373 / 416 |
| `FsW`, `sWsnN`, `fhNbF` | 569 / 637 |
| `WD`, `K`, `C` | 773 / 866 |
| `FvWsN` | 984 / 1105 |
| `fhNbK2` | 717 / 772 |
| `nNnD`, `ND`, `NA`, `KD` | 1203 / 1352 |
| `KN`, `KDA`, `NFA` | 1663 / 1877 |

Preflight proves manual application across all six evaluation/capture tables
for both colors. The native heuristic assigns identical priors to some very
different shapes and blocked-path behaviors; these are controlled search
settings, not precise strength predictions. In particular, WD changes from
the old pilot's 563/635 to 773/866 here, so its old games are not pooled into
this screen.

The priors influence Stockfish's capture and exchange choices; they do not
measure the grant's strength. This screen is conditional on that engine
policy. A future price-bracket test must retain the same movement prior when
changing only its purchase cost. Confirm useful survivors on a declared new casebook
and broader baskets before freezing release packages; another test is not
automatically queued.

Grant-aware material estimation remains separate work. An adapter must
distinguish a deployed nonroyal piece, an accessible pocket and a stranded
pocket, including phase and activation context. The existing board-only
estimator excludes grants. Do not label its output a grant value or add an
automatic extra-body bonus to a fit that already counts the deployed body.

Implementation validation passed 44 release tests and 4,410 full-profile
native/browser position checks. Two short native searches through the opening
and saved-history replay also passed; those truncated functional checks are
not entries in the 720-game strength dataset.
