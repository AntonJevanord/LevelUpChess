# Grant follow-up: results and next evidence

All 200 uploaded games completed, with 100 complete physical-color pairs and
no errors or truncations. Histories, SAN, results, gate events, pockets, rights
and saved opening diagnostics replay correctly. The
[report](../experiments/balance/results/seirawan-followup-001.report.md)
reproduces after newline normalization. The
[audit](../experiments/balance/results/seirawan-followup-001.audit.json)
retains exact uploads and matched cells against the earlier 720 games.
Original owned runtime manifests were not uploaded, so this establishes
consistency with reconstructed declarations, not independent attestation of
the original execution settings. No new strength games were played.

| Design | Baseline score | Follow-up score | Reading |
| --- | ---: | ---: | --- |
| `FimfnD` | F: 48.75% | 45.00% | Difference unresolved. |
| `FimfW2` | F: 48.75% | 57.50% | Higher in all four cases; confirm more broadly. |
| `fsNbNfD` | Half-knight: 41.25% | 66.25% | Strong L1 signal; L2 price remains untested. |
| `fhNfF` | `fhNbF`: 61.25% | 82.50% | Strong outlier at L2 in this screen. |
| `bhNfK2` | `fhNbK2`: 48.75% | 50.00% | Similar overall; color/context differences remain. |

Each row has forty games, but only four related opening contexts. Draws count
half. Repeating identical deterministic cases does not add varied evidence,
and an exact 50% observed score does not prove balance.

`fhNfF` scored 82.5% in both physical colors and 90/60/90/90% across the four
cases. More games are not the immediate priority for that L2 version. The
flipped L4 grant scored 62.5% as White and 37.5% as Black; its overall 50%
does not settle the choice between orientations.

The F boosts did not clearly solve late entry: median deployment was 41.5 ply
for `FimfnD`, 47.5 for `FimfW2`, versus 43.5 for ordinary F. Their value can
still lie in defense and support after entry. The W2 version can change square
color; the D version cannot. These are distinct design choices, not merely
different speeds.

The Starfish comparison also changed the declared search prior, 373/416 to
470/525. The other four comparisons retained their baseline priors. Those
settings influence engine exchanges and are not fitted material values.

## The requested larger confirmation

A focused confirmation could add twelve cases to the old four. The user has
instead requested the broader [INI-derived roster studies](roster-studies.md):
seventeen selected grant designs over 2,720 games, and five gold board upgrades
over 800 games, each using sixteen fresh shared pawn-only prefixes. Preserve
ordinary royal kings, meaningful development/castling rights and standard
starting material. Report opening, opponent and physical-color coverage.
The old four cases remain separate evidence and are not recollected.

Do not automatically rerun every discarded candidate. The user's new L2
Starfish and L1 `fhNfW` are price/movement hypotheses; neither inherits the old
L1 Starfish score or the L2 `fhNfF` score. Continue to consider readability and
human play. The old fixed four-case commands do not silently expand when new
files or costs are edited; the new studies own separate declarations.

The corrected [standalone roster sandbox](../prototypes/roster-sandbox/README.md)
supports those explorations. It changes no active browser library or archived
balance definition.
