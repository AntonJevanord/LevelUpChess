# Corrected INI: grant roster and gold-piece studies

These two fixed studies use the corrected
[roster sandbox](../prototypes/roster-sandbox/variants.ini). Its full text,
design identities, sixteen fresh opening cases and native value-query results
are frozen in [roster-study-001.json](../experiments/designs/roster-study-001.json).
Editing the working INI does not change this declaration or an owned run.
Earlier studies keep their own histories, prices and settings.

## Grant roster: 2,720 games

Every one of the seventeen grants faces five equal-cost board packages, over
sixteen shared cases and both physical colors: **17 × 5 × 16 × 2 = 2,720**.

| Trial cost | Grant movements |
| ---: | --- |
| 1 | `FimfnD`, `fhNfW` |
| 2 | `FsW`, `fsNbNfD` |
| 3 | `C`, `WD` |
| 4 | `bhNfK2`, `FvWsN` |
| 5 | `ND`, `KD` |
| 6 | `NFA`, `K2` |
| 7 | `KN`, `KDA` |
| 8 | `BN`, `RN` |
| 9 | `Q` |

The ordinary royal king remains, with one finite nonroyal grant in hand.
Deployment uses optional Seirawan gates; passing the original development
opportunity spends that gate, checking gates are legal and captures disappear.
Names, levels and colors are hypotheses, not established material values.

Opponent board pieces retain the selected fifteen frozen release designs,
rather than the edited sandbox's other board variants. Costs 1–3 use each
single upgrade at that cost. Costs 4–6 use five cyclic L1+L3, L2+L3 or L3+L3
packages. Costs 7–9 use five cyclic L1+L3+L3, L2+L3+L3 or L3+L3+L3 packages.
Families cycle pawn → knight → bishop → rook → queen: members of a package
have distinct families, so no extra queen or third minor/rook is needed.
These are representative baskets, not every possible army.

```powershell
npm.cmd run balance:grants:roster -- --out balance-results/grant-roster-001 --jobs 3
```

## Five gold board upgrades: 800 games

The God pawn, gold knight, Blasphemy bishop, gold rook and The Sun queen each
replace one ordinary starting piece. Each faces the same five three-L3 board
packages at total upgrade cost nine. **5 × 5 × 16 × 2 = 800 games**.

| Family | Movement |
| --- | --- |
| Pawn | `mWmHmNmZceFceAceGceDceCifmnD` |
| Knight | `NHCZGA` |
| Bishop | `BWNZ` |
| Rook | `RNFA` |
| Queen | `QCZ` |

This is a board-only study with ordinary royal kings and no reserves. L9 is
the purchase cost of the upgrade; it does not mean every resulting piece is
worth nine material points. Candidate homes are c2/b1/c1/a1/d1 by family;
Black mirrors those homes. Custom pawns promote to normal Q/R/B/N pieces and
custom rooks retain ordinary castling rights.

```powershell
npm.cmd run balance:level9:roster -- --out balance-results/level9-roster-001 --jobs 3
```

## Shared protocol and progress

Both studies use **40,000 nodes, Skill 20, one thread and 32 MiB per worker**,
with a 400-ply limit. Three workers each use one engine and take complete
color pairs from a central queue. Run the two commands sequentially on the
8-GB laptop. Native/browser preflight runs automatically; either command also
accepts `--check` to validate without playing games.

All sixteen pawn-only prefixes are new positions. They move ordinary pawns,
leave back-rank development/castling rights intact and do not force upgraded
pieces, captures or checks. The previous untouched-start/four-case results
remain separate evidence; they are not rerun or pooled into these standings.
Related deliberate cases are not random independent opening samples.

Finished-game logs include current paired scores. Each game record is durable
before the next game, while derived report files refresh every ten records and
on clean stop, failure or completion. An active Markdown report can therefore
lag by up to nine records. Resume reconstructs from the journal after a crash.

Press `q`/Ctrl+C to stop now, `g` after active games or `p` after active pairs.
Resume and offline reporting retain the same complete owned folder:

```powershell
npm.cmd run balance:grants:roster -- --resume balance-results/grant-roster-001
npm.cmd run balance:level9:roster -- --resume balance-results/level9-roster-001
```

Use `--report DIRECTORY` for the matching offline report. Keep each directory's
owned runtime, profiles, manifest and journal. Do not append old records under
new design identities or edit a saved run's definitions.

## Interpreting the screen

Reports show complete-pair W/D/L, opponent and opening coverage, physical-color
scores and the first actual post-prefix engine evaluation. Grant reports also
show deployment timing. Errors, unfinished pairs and truncations are unscored;
draws count half. An observed 50% is not proof of balance.

Each movement's automatic native raw MG/EG values were queried once, archived
and then manually fixed across all capture/evaluation tables and both colors.
These are search priors, not fitted values or prices. In particular, the God
pawn's quiet-heavy pattern can be sensitive to the heuristic. The study tests
these declared engine policies; use a later controlled sensitivity check only
if a design decision depends on it.

Compare candidates within the same cost basket first. Costs 7–9 and the gold
pieces are exploratory. Keep the [previous follow-up evidence](grant-followup-results.md)
when deciding what to retain, change or test with humans; avoid automatically
queueing every discarded design again.

Validation passed **75 release tests** with no failures or skips, plus **6,253
grant-profile** and **1,786 gold-profile native/browser position checks**.
The corrected standalone INI also passed its 410-position role/movement check.
These checks collected no strength games.
