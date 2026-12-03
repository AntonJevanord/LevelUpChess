# Roster sandbox

Load [variants.ini](variants.ini) through the engine's `VariantPath` option,
then select `LevelupChess`, `Expanded`, `Experimental` or `Grants`. This is an
editable standalone file, separate from the site's generated libraries and
archived experiment rules. Names, colors and costs are comments, not engine
restrictions or settled balance.

The three board libraries start with ordinary armies. Replace standard pieces
in their FEN with the desired custom letters. Each section assigns its own
meanings; a letter cannot be carried between libraries without checking it.

`Grants` starts with one blue Vizier per side, `[Aa]`. Change the pocket
letters to select another grant from the current working roster:

| Cost | Name | Movement | Pocket | Color |
| --- | --- | --- | --- | --- |
| 1 | Vizier | `FimfnD` | `[Aa]` | Blue |
| 2 | Harrier | `fsNbNfD` | `[Ee]` | Green |
| 3 | Warden | `WD` | `[Gg]` | Yellow |
| 4 | Manticore | `bhNfK2` | `[Hh]` | Orange |
| 5 | Bastion | `KD` | `[Mm]` | Red |
| 6 | Chimera | `KfBbR` | `[Cc]` | Purple |
| 7 | Centaur | `KN` | `[Uu]` | Bronze |
| 8 | Archbishop | `BN` | `[Vv]` | Silver |
| 9 | Queen | `Q` | `[Xx]` | Gold |

The [name manifest](../../experiments/designs/grant-names-001.json) maps these
labels to exact selected identities. `[Ww]`, `[Oo]` and `[Tt]` retain the three
experimental L6 Rank alternatives.
Keep the additional `KQBCDFGkqbcdfg` development-gate
rights. A grant enters as its original back-rank piece develops; passing that
opportunity loses the gate. Checking gates are allowed and captures disappear.

## Corrections to the supplied file

- Declare custom pawn/promotion/en-passant roles and upgraded castling rooks.
- Set both home ranks explicitly for positional `i` abilities.
- Give Experimental ten independent, unique definitions; inherited sparse slot
  changes previously duplicated letters and retained unwanted old pieces.
- Keep Grants independent, with standard pawn/rook roles and an actual reserve.
- Restore Wayfarer's missing adjacent quiet diagonal component, `mF`.
- Use consistent spellings for equivalent expressions and remove a redundant
  capture modifier from the God pawn. Its capture components explicitly use `e`.
- Preserve `NvZ` as your new Jouster test; it differs from the tested `NfhZ`.

Squire and the Returning Herald can move quietly onto diagonal en-passant
targets. The engine leaves the bypassed pawn there; adding `e` does not turn
that quiet visit into a capture. Other tested capture-only pawn patterns can
capture en passant. All declared pawns promote to ordinary Q/R/B/N pieces.

Known board designs retain their frozen roster-005 MG/EG search priors,
especially important for the quiet-heavy rooks. These are not measured material
values. The two new Expanded tests use `0` to clear inherited overrides and
request automatic estimates. Experimental uses native automatic estimates.
Grants retains automatic values except for the selected L6 `c`, whose
controlled MG/EG prior is **1722/1816**, matching its follow-up study. Revisit
an override whenever you change the associated movement.

## Design choices retained

The lower grant choices and their numbered costs remain provisional. The
working selection has one grant per cost; the L6 Chimera was chosen
after its complete 160-game follow-up scored **52.81%**. It takes ordinary
nonroyal king steps, slides forward on bishop diagonals and slides straight
backward like a rook. All sliding paths can be blocked.

| Opposing upgrades | Chimera score |
| --- | ---: |
| Ranger + Pegasus | 50.00% |
| Pegasus + Crusader | 60.94% |
| Crusader + Vanguard | 65.63% |
| Vanguard + Amazon | 56.25% |
| Amazon + Ranger | 31.25% |

Each matchup contains 32 games. This is a design selection on that declared
basket, not universal balance: the Amazon + Ranger weakness remains visible.
The retained experimental Rank alternatives add wide camel jumps and vary
vertical range: W0 is unlimited, W1 is one step and W2 is one/two clear squares.
Centaur, Archbishop and Queen occupy trial costs 7, 8 and 9. Reports keep their
original research labels, including Directional slider for Chimera.
The gold pawn, knight, bishop, rook and queen contain the user's revised forms.
These costs remain hypotheses. `K` in a custom definition is nonroyal, so the
ordinary king remains the checkmate target. See the
[staged follow-ups](../../docs/roster-revision-studies.md) for the frozen studies.

## Check edits

```powershell
npm.cmd run test:roster-sandbox
```

The focused tests load all sections and check native/browser movement,
promotion, en passant, castling, finite gates and nonroyal grants without
playing strength games. Windows uses the bundled LevelUp executable;
`FAIRY_STOCKFISH_PATH` can select another compatible build.

The [grant follow-up review](../../docs/grant-followup-results.md) separates the
current evidence from the next data needed for design selection.
