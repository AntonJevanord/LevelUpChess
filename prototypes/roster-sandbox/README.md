# Roster sandbox

Load [variants.ini](variants.ini) through the engine's `VariantPath` option,
then select `LevelupChess`, `Expanded`, `Experimental` or `Grants`. This is an
editable standalone file, separate from the site's generated libraries and
archived experiment rules. Names, colors and costs are comments, not engine
restrictions or settled balance.

The three board libraries start with ordinary armies. Replace standard pieces
in their FEN with the desired custom letters. Each section assigns its own
meanings; a letter cannot be carried between libraries without checking it.

`Grants` starts with one blue Ferz grant per side, `[Aa]`. Change the pocket
letters to try another design: `[Ee]` selects Starfish, `[Hh]` Manticore, and
`[Tt]` the KN grant. Keep the additional `KQBCDFGkqbcdfg` development-gate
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
request automatic estimates. Experimental and Grants use native automatic
estimates. Revisit an override whenever you change the associated movement.

## Design choices retained

Starfish is labeled L2, and `fhNfW` is your new L1 forward-knight hypothesis.
Neither price has been tested. Retaining four forward knight jumps after
`fhNfF` scored 82.5% at L2 does not establish that the new form fits L1.

The F placeholders now contain simple full-movement candidates: NFA/K2 at L6,
KN/KDA at L7, BN/RN at L8 and Q at L9. These are exploratory suggestions;
their costs are not frozen. `K` in a custom definition is nonroyal, so the
ordinary king remains the checkmate target.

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
