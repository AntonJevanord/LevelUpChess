# Level-six grant follow-up

The user selected **Chimera `KfBbR`** for the working cost-six
grant after its complete 160-game result at **52.81%**. The overall run was
interrupted; the selected candidate's coverage is complete. See the
[result review](../experiments/balance/results/grant-six-followup-001.review.md)
and [selection receipt](../experiments/designs/grant-six-selection-001.json).
The archived study calls this movement “Directional slider”; the current
[grant names](piece-names.md#king-grants) use Chimera.
The commands below retain the original study for historical run/report use.

Compare five cost-six hypotheses on the sixteen confirmation cases already
used for Rank 1. The study schedules **800 new games**: five grants × five
two-L3 opponent packages × sixteen cases × both colors. Each grant gets 160
games, or 80 complete same-opening color pairs.

| Grant | Movement | Design question |
| --- | --- | --- |
| Knight/step/long jump | `NHW` | Does compact knight movement with one- and three-square orthogonal moves work at cost six? |
| Directional slider | `KfBbR` | Do king steps, forward bishop rays and straight-backward rook rays give useful counterplay? |
| Tall rank | `FsWvNvC` | Does rotating Rank 1's footprint toward tall knight/camel jumps improve its matchups? |
| Rank with sideways jump | `FvWsNsCsH` | Does a three-square sideways jump help Rank 1 reposition on its current rank? |
| Rank 2 | `FvW2sNsC` | Does extra clear vertical reach hold up on the confirmation cases? |

All components move and capture. Sliding paths can be blocked. In Rank 2,
`W2` means one or two clear-path squares; it is not a two-square `D` jump.
Destination counts and automatic engine values do not establish an upgrade
price. The four new designs receive separate immutable identities; Rank 2
retains its existing movement identity and search prior.

## Start, resume and report

```powershell
git pull --ff-only
npm.cmd run balance:grants:six -- --out balance-results/grant-six-followup-001 --jobs 3
```

Resume or regenerate the report using the saved run:

```powershell
npm.cmd run balance:grants:six -- --resume balance-results/grant-six-followup-001
npm.cmd run balance:grants:six -- --report balance-results/grant-six-followup-001
```

Validate the declared rules and openings without collecting games:

```powershell
npm.cmd run balance:grants:six -- --check
```

Use the compatible native engine selected by `FAIRY_STOCKFISH_PATH` or
`--engine PATH`. The search remains at **40,000 nodes, Skill 20, one thread
and 32 MiB per worker**. Three workers are the default; run this separately
from another large study on the 8-GB laptop. Workers take complete color
pairs from the shared queue.

Every game is saved durably. Console scores update after each game; report
files refresh every ten records and on exit. `q`/Ctrl+C stops now, `g` finishes
active games, and `p` finishes active pairs. Keep the complete run directory,
including its owned runtime, for resume and reporting.

## Common opponents and opening cases

Each grant faces the same five board packages:

- Ranger + Pegasus
- Pegasus + Crusader
- Crusader + Vanguard
- Vanguard + Amazon
- Amazon + Ranger

The sixteen prefixes are the frozen `confirmationOpenings` in
[roster-revision-001.json](../experiments/designs/roster-revision-001.json).
They move two or three ordinary pawns per side, with mirrored moves for both
colors. No back-rank piece is developed or grant deployed during the forced
prefix. Reserves and all original gate rights remain available.

The ordinary royal king remains on the board. One finite nonroyal grant can
enter through optional Seirawan development gating. Board homes, reference
movements and reference search priors match the earlier confirmation.
First-search opening evaluations remain diagnostics; they do not select
openings or adjudicate results.

## Reuse and interpretation

The report compares new results with the **160 completed Rank 1 confirmation
games**, whose score was **38.75%**. Those archived paired outcomes are reused
as context; they are not new games, a fresh control run or a replay audit.
Live comparison rows use only the same completed opponent/opening/color pairs
for the candidate and Rank 1. During collection those subsets can differ
between designs. The full 160-game baseline remains identified separately.
Changed movements use their declared, frozen movement-based MG/EG search
priors, so score differences measure the whole policy rather than movement
alone. If the native executable's recorded checksum differs from the old
run, descriptive baseline scores remain visible and gain columns are withheld.
The earlier Rank 1 focus scored 45.00% on a different casebook. Rank 2's
earlier focus also used that other casebook, so its 160 confirmation games
are new coverage.

Read the opponent and physical-color rows before selecting a design. Rank 1
struggled against Amazon + Ranger while scoring around 50–56% against the
two packages containing neither. Keep those favorable matchups as controls
when assessing whether a candidate addresses the weak matchups without
becoming too strong elsewhere. A near-50% overall average can hide both.

Only complete same-opening color pairs score. Draws count half; errors,
aborted games, unpaired completions and 400-ply truncations remain unscored.
Incomplete available scores are provisional. The deliberately related pawn
prefixes do not provide sixteen independent random opening samples.

The [Rank evidence review](../experiments/balance/results/rank-confirmation-001.review.md)
records the missing Manticore journal record in the earlier upload. All Rank
1 games were present, so its reused comparison is unaffected. The new study
does not change earlier collections, the playable roster or release choices;
there is no automatic winner or material-value estimate.

Validation passed 107 release tests without failures or skips, 1,835 complete
native/browser profile checks and 244 focused movement/gating positions.
An owned-run smoke check verifies stop, resume without the live checkout and
offline reporting with its pinned historical baseline. Verification collected
no strength games.
