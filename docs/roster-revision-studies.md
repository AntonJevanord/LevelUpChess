# Rank focus, selected grants and revised gold pieces

Work in this order: test the three new L6 grants, choose one after reviewing
its results and design, then run the selected-roster and gold-piece follow-ups.
All studies retain 40,000 nodes, Skill 20, one thread and 32 MiB per worker,
with three workers by default. Each worker takes whole physical-color pairs
from a shared queue and uses one engine. Run the commands sequentially on the
8-GB laptop.

The [working sandbox](../prototypes/roster-sandbox/variants.ini) reflects the
new designs. An immutable copy, identifiers, native value queries and both
casebooks live in [roster-revision-001.json](../experiments/designs/roster-revision-001.json).
Editing the working file changes no owned study or earlier result.

## 1. Focused L6 grants: 480 games

| Choice | Movement | Vertical range |
| ---: | --- | --- |
| 0 | `FvW0sNsC` | Unlimited clear vertical sliding. |
| 1 | `FvW1sNsC` | One vertical step. |
| 2 | `FvW2sNsC` | One or two clear vertical squares. |

**W0 is unlimited, not zero movement.** All three retain diagonal F steps,
four wide knight jumps and four wide camel jumps. Their central destination
counts are 19, 14 and 16. Blockers stop the vertical lines but not the jumps.
Adding the camel component also changes the old L4 Rank design; this is not
just a new price for that old movement.

Each new shape faces the same five two-L3 board packages, the earlier sixteen
shared pawn-only cases and both colors: **3 × 5 × 16 × 2 = 480 games**. No old
game is counted as one of these new movement tests.

```powershell
git pull --ff-only
npm.cmd run balance:grants:rank -- --out balance-results/rank-focus-001 --jobs 3
```

Read its `report.md` before choosing. Use opponent, color and opening rows,
entry timing and human play as well as overall score. Do not automatically
choose the smallest observed distance to 50%.

## 2. Selected grants: 1,440 games

| Cost | Fixed movement |
| ---: | --- |
| 1 | `FimfnD` |
| 2 | `fsNbNfD` |
| 3 | `WD` |
| 4 | `bhNfK2` |
| 5 | `KD` |
| 6 | The explicitly selected Rank 0, 1 or 2. |
| 7 | `KN` |
| 8 | `BN` |
| 9 | `Q` |

The confirmation uses **9 × 5 × 16 × 2 = 1,440 games**, with sixteen fresh
shared pawn-only positions. Fixed same-cost board baskets retain the selected
fifteen release designs. High costs use the existing distinct-family two- or
three-upgrade packages, without inventing another queen or a third minor/rook.

Supply the choice on a new run. For example, after choosing Rank 1:

```powershell
npm.cmd run balance:grants:confirm -- --rank 1 --out balance-results/grant-confirmation-001 --jobs 3
```

Use `0` or `2` instead when that is your choice. There is no automatic default.
The choice is frozen in a separate owned entry and plan, so resume/report do
not take another `--rank` argument:

```powershell
npm.cmd run balance:grants:confirm -- --resume balance-results/grant-confirmation-001
npm.cmd run balance:grants:confirm -- --report balance-results/grant-confirmation-001
```

Eight grants retain their recorded movement priors. The new L6 shapes use
1945/2140, 1466/1668 and 1539/1741 MG/EG respectively. These are controlled
search priors, not fitted material or approved prices. Earlier histories keep
their own identities, prices and casebooks; they are not relabeled or pooled.

## 3. Revised gold board pieces: 800 games

| Family | Revised movement |
| --- | --- |
| Pawn | `mWmHmNceFceAceDceCifmnD` |
| Knight | `NCZA` |
| Bishop | `BWAGNZ` |
| Rook | `RNAZ` |
| Queen | `QNCZ` |

The pawn's `ifmnD` spelling is equivalent to the requested `imfnD`, and keeps
the compiled initial-double-step metadata explicit. It retains standard
Q/R/B/N promotion and en passant. Custom rooks retain ordinary castling.

Each single L9 replacement faces the same five three-L3 packages and the
earlier sixteen cases: **5 × 5 × 16 × 2 = 800 games**. All movements have new
identities. These are ordinary board armies with royal kings and no reserves.
L9 is the upgrade cost, not a claim that every resulting piece is worth nine.

```powershell
npm.cmd run balance:level9:followup -- --out balance-results/level9-followup-001 --jobs 3
```

Some changes trade abilities rather than adding them. The new rook drops F/A
while adding zebra jumps; a strength increase is not guaranteed. Bishop A/G
landings overlap clear bishop rays and add jumps through blockers. Its native
prior also rises substantially. Score changes therefore measure the declared
movement and search policy, not an isolated material effect.

## Progress, stopping and old evidence

Every game record is durable. Console scores update each game; derived files
refresh every ten records and on clean stop, failure or completion. Full
scores require all declared pairs. Errors, unpaired completions and 400-ply
truncations stay unscored; draws count half.

`q`/Ctrl+C stops now, `g` finishes active games and `p` finishes active pairs.
The focus and gold commands also accept `--resume DIRECTORY`, `--report
DIRECTORY` and `--check`. Confirmation checking additionally requires the new
choice, for example `--check --rank 1`. Keep each complete owned directory.

The [pasted-report review](../experiments/balance/results/roster-study-001.report-only.json)
checks table arithmetic and coverage, not legal histories: no journals or
runtime manifests were uploaded this turn. The grant report contains four
truncated games, excluding their four completed partners from paired scores;
those eight exclusions are not engine errors. The gold report has all 800
games scored. New follow-ups do not overwrite or repair those source results.

Validation passed **91 release tests**, with no failures or skips, **6,938
native/browser profile checks** and **568 focused movement cases**. Native
coverage includes all three confirmation choices without repeating the eight
identical selected-grant profiles. These checks collected no strength games.
