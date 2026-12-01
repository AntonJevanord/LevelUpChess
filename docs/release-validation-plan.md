# Release roster validation

Work in this order: filter the existing evidence, test Seirawan grants, test
six-point armies, then expand puzzle collection. The fifteen board choices
are recorded in [the roster proposal](first-release-roster.md). Research
definitions, priors and earlier games keep their original identities.

## 1. Filter existing cross-level games

Pause the source run cleanly with `p` before copying its journals. Use a new
output folder for each snapshot:

```powershell
git pull --ff-only
npm.cmd run balance:v19:release -- --run balance-results/v19-cross-level-002 --out balance-results/starting-roster-001
```

This copies the selected full records, including retries, plus original
profiles, letter mappings, search priors, schedules and preflight receipts.
It neither edits the parent nor collects games. Resume the original campaign
with its original command after the copy. The filtered folder is an independent
analysis archive, not a resumable balance campaign.

The selection has **24 L1+L2 teams × five L3 opponents = 120 cells**.
Duchess+Matriarch is unavailable because a standard army has one queen.
Reports count only complete physical-color pairs, with draws worth half.
Individual component rows describe whole teams, not isolated piece values.

The output contains `release-report.md`, `release-matrix.md`,
`release-cells.csv` and structured JSON. Recalculate later without the parent:

```powershell
npm.cmd run balance:v19:release -- --report balance-results/starting-roster-001
```

For a CSV-only preview, without pausing or copying game histories:

```powershell
npm.cmd run balance:v19:release -- --cells cross-cells.csv --out balance-results/starting-roster-preview
```

The [uploaded preview](../experiments/balance/results/release-roster-001.report.md)
contains **7,590 paired games**, with **49.97%** equal-cell L1+L2 score.
Its original uploads and checksums are [archived separately](../experiments/balance/results/release-roster-001.audit.json).
CSV aggregates cannot reconstruct exact shared-opening confidence ranges.
The Cavalier/Scout appendix uses the same partner/opponent basket, without
claiming identical opening coverage.

The same restricted basket gives these pairwise alternatives. Scores describe
whole teams containing each design; partner/opponent cells receive equal
weight and draws count half:

| Choice | First design | Second design | Confirmed follow-up choice |
| --- | ---: | ---: | --- |
| Strider / Squire | 47.10% | 56.19% | Strider |
| Abbot / Acolyte | 53.26% | 49.66% | Acolyte |
| Duchess / Huntress | 48.03% | 52.30% | Duchess |
| Prelate / Templar | 51.84% | 56.20% | Prelate |
| Matriarch / Enchantress | 49.85% | 56.05% | Matriarch |

Both bishops remain plausible, with Acolyte closer to even and Abbot retaining
its square color. The L1 queen choice is less settled: Huntress has a smaller
White/Black split, and Duchess+Wayfarer has less opening coverage in this
snapshot. Do not interpret the small distance-to-50 difference as conclusive.
The user nevertheless confirmed all five choices for the follow-up after the
grants are selected; these comparisons do not reopen that study selection.

Keep Herald, knight alternatives and full/restricted Horseman, Cataphract and
Arbalest comparisons as separate suspect tests. Do not replace the selected
roster silently or alter their existing game records.

## 2. Test king grants with Seirawan gating

The first pilot uses six current movement candidates under the newly selected
deployment policy. These are candidate purchase costs, not approved release
packages or fitted material values:

| Cost | Candidate movement | Board comparison basket | Comparisons |
| ---: | --- | --- | ---: |
| 1 | `fWmfF` | Single L1 | 5 |
| 2 | `F` | Single L2 or two L1 | 19 |
| 3 | `WD` | Single L3 or L1+L2 | 29 |
| 4 | `K` | Two L2 or L1+L3 | 38 |
| 5 | `KmN` | L2+L3 | 24 |
| 6 | `K2` | Two L3 | 14 |

Invalid double-queen packages are excluded. Each of the 129 comparisons uses
both physical colors, for **258 games**. Each grant group owns fifteen board
types plus one grant: sixteen custom types. Higher-tier purchases use the first
home when a board package contains two pieces of one family; this placement
is retained in the declaration rather than treated as another random sample.

```powershell
npm.cmd run balance:grants -- --check
npm.cmd run balance:grants -- --out balance-results/seirawan-grants-001 --jobs 3
```

Search uses 40k nodes, Skill 20, one thread and 32 MiB per worker. Workers take
pairs from a central queue and use one engine each. No forced opening consumes
gate rights. `q`/Ctrl+C stops now, `g` finishes active games, and `p` finishes
active pairs. Resume and offline reporting use the same owned directory:

```powershell
npm.cmd run balance:grants -- --resume balance-results/seirawan-grants-001
npm.cmd run balance:grants -- --report balance-results/seirawan-grants-001
```

The ordinary royal king remains. One finite nonroyal guard may enter an
eligible original back-rank square as its original piece develops. Declining
the gate spends that right; checking gates are legal. Castling retains both
native gate forms. The report includes deployment frequency and entry timing.
The [policy and functional checks](grant-deployment-options.md) explain the
rules and the separate research-only profile.

L1–L3 retain tested MG/EG search priors. L4–L6 use explicitly provisional
cost-scaled Warden priors: 751/847, 938/1058 and 1126/1270. Their search settings
must not be interpreted as measured piece strengths. The pilot identifies
deployment problems and gross mismatches; one initial-position pair per
opponent is insufficient to freeze a grant. Review results and human play,
then settle costs 1–6 and integrate a separate playable gated release library.
Existing ordinary-drop studies and playable libraries remain intact.

The [first pilot review](seirawan-grant-review.md) replays all 258 uploaded
games and records the next cost-bracket, opening and independent-design work.
Its six current movements are not frozen as the final six release grants.

The next [independent grant design screen](grant-design-screen.md) declares
three full-move/full-capture designs at each nominal cost from 1 to 6. Each
faces five shared equal-cost board packages over four common cases and both
physical colors: **720 games**. Native movement priors are frozen per design
before collection. Keep the untouched-start and pawn-developed cohorts
separate; the nominal costs remain hypotheses. Its
`balance:grants:designs` command owns a new directory and changes neither the
completed pilot nor the active playable roster. Confirm useful survivors
before settling release costs; grant-aware material fitting remains future
adapter work.

The [five-design follow-up](grant-design-followup.md) adds two home-rank quiet
boosts to F, a forward jump to the half-knight, forward diagonal steps to
`fhNfF`, and the reversed `bhNfK2` pattern. It collects **200 new games** under
the same baskets and opening cases. An offline comparison archive reuses the
completed 720-game screen with its original histories and runtimes. Keep KN
as a possible level-7 candidate for later; do not reprice old games or repeat
unchanged designs to fill the new batch.

## 3. First six-point army experiment

The requested recipe gives **192 compositions**:

- 181 valid L1+L2+L3 choices.
- Five K4+L2 choices and five K5+L1 choices, excluding a second king purchase.
- One K6 army.

K4+K2 and K5+K1 account for the difference from 194. These are composition
counts; alternate home placements are not additional armies. Other six-point
partitions, such as two L3 or three L2 upgrades, are outside this first recipe.

One two-color match per unordered opponent pair gives **36,672 competitive
games**. The reverse table cell reuses the same results. An optional single
self-control per army adds 192 games for White/draw diagnostics. Multiplying
the full ordered matrix by two would duplicate color orientations.

```powershell
npm.cmd run balance:armies:count
```

The counter is ready; the collection declaration waits for settled grant
packages. Begin with one case containing no forced moves. Retain it when
extending to eight, sixteen, 32 or 64 total cases. Later openings must preserve
meaningful gate choices and record remaining rights; ordinary prefixes can
silently remove those choices. Keep global cases and report opening diagnostics
instead of selecting different near-equal positions for individual matchups.

Fifteen board types plus six grants exceed the twenty-custom-type limit.
Use private per-group mappings and retain their semantic IDs. Equal-budget
army outcomes measure package performance, not universal individual Elo or
material values. Benchmark the gated pilot before estimating the large run.

## 4. Puzzle-only collection

Add a separate targeted source in which both sides upgrade every starting
piece of the chosen family: four Pegasus knights, four bishops, four rooks,
two queens, or sixteen pawns. Full-family pawn setups exceed normal purchase
budgets and must remain explicitly puzzle-only games. King targets use finite
gated grants while retaining ordinary royal kings.

Start with a small Pegasus batch. Compare strong equal-skill self-play with
some weaker or mismatched playing skills; keep screening and verification
strong. Record puzzle yield per analysis minute before scaling. More variant
pieces alone do not guarantee unique or interesting tactics.

Combine candidates from these targeted games and existing balance games,
without entering puzzle-only games into balance standings or material fits.
Keep exact profiles, gate rights, histories and engine settings. Reject roots
without remaining variant pieces before analysis. Preserve the requested
variant-exclusive/ordinary mixture and existing proof requirements.

The current miner still needs explicit adapters for the filtered, gated and
targeted source formats before accepting them. The earlier
[mining yield review](puzzle-mining-review.md) records why coverage, presence
filtering and proof-time diagnostics come before a larger collection.
