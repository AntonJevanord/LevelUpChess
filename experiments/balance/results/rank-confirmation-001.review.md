# Rank focus and selected-grant confirmation

Reviewed 3 December 2026. Source: the two uploaded journals and reports, using
the matching declarations from commit `531bc8da476ecf255ecd02f3a24434bd01c1be5d`.
No new strength games or searches were run. Earlier histories, movement
identities, search priors and the playable roster remain unchanged.

## Rank 1 across the two casebooks

The user's early selection is recorded as provisional, made when approximately
60 of 80 opening/color pairs had finished and the available score was near 49%.
The final focus score was 45.00%; the fresh confirmation score was 38.75%.
Both books contain every Rank 1 pair. Combining their descriptive counts gives
95 wins, 78 draws and 147 losses: **41.875% over 320 games**. A draw counts half.
This combination describes these two declared casebooks, not a universal
win probability or material value. The deliberately related pawn prefixes
are not 320 independent random positions.

| Board opponent | Focus (32 games) | Confirmation (32 games) | Combined (64 games) | Combined W / D / L |
| --- | ---: | ---: | ---: | :--- |
| Ranger + Pegasus | 40.63% | 40.63% | 40.63% | 13 / 26 / 25 |
| Pegasus + Crusader | 56.25% | 53.13% | 54.69% | 29 / 12 / 23 |
| Crusader + Vanguard | 56.25% | 50.00% | 53.13% | 23 / 22 / 19 |
| Vanguard + Amazon | 43.75% | 34.38% | 39.06% | 20 / 10 / 34 |
| Amazon + Ranger | 28.13% | 15.63% | 21.88% | 10 / 8 / 46 |

The Amazon + Ranger weakness appears in both colors: 26.56% as White and
17.19% as Black over the two books. The grant entered in all 64 of those games,
at mean ply 22.97. Failure to deploy therefore does not explain those losses;
entry timing and the positions reached may still matter.

These results support a repeatable weakness against those **packages**.
They do not isolate a causal matchup against an individual Amazon or Ranger:
every opponent contains two upgrades, and partner coordination, placement and
ordinary material also contribute. The two packages containing neither score
53.91% together, while the two Amazon packages score 30.47%. The overall
41.88% masks that variation.

## What to do with the selection

Keep Rank 1 provisional at cost six. Its central fourteen destinations give it
many wide jumps but little short vertical reach; difficulty approaching mobile
long-range pieces is a plausible design hypothesis, not an observed cause.
There is enough evidence to avoid freezing it purely from the early average.

Rank 2 is a useful existing comparison, but its available 50.63% focus score
does not settle the issue. It scored 75.00% against Crusader + Vanguard and
39.06% against Vanguard + Amazon; Amazon + Ranger has one incomplete pair and
an available 36.67%. Rank 0's complete 78.13% is much too high for this basket.
A blanket buff chosen to fix the worst package could overstrengthen the
already favorable matchups. Any further confirmation should retain common
opponents and cases, with favorable matchups serving as controls.

## Source coverage

The focus has 483 physical records, including three aborted attempts. Its
480 latest scheduled records include one 400-ply truncation, leaving 478 games
in complete scored color pairs, as reported.

The confirmation upload has 1,439 complete journal records, while its report
states 1,440 finalized. No partial final line can recover the missing record.
The uploaded journal supports 1,428 paired games rather than the report's
1,430. Both original uploads are retained unchanged; a later copied report
could explain the mismatch, but its cause is unverified. All 160 Rank 1 games
are present and their results exactly match the uploaded report, so the Rank
comparison above is unaffected. Do not synthesize the missing record or
merge the uploaded report's additional result into the journal.

The missing record is Manticore as White against Halberdier + Amazon on
`confirmation-case-13`. Its surviving Black partner is excluded. The supplied
journal gives Manticore 56.41% over 78 pairs; the uploaded report gives 55.70%
over 79. Those are different evidence snapshots, not different scoring rules.

Original runtime manifests were not supplied. Replaying against the matching
declared profiles validates the supplied histories under those rules; it does
not attest the actual executable or source runtime used by the user's process.
The separate revised-gold follow-up remains awaiting its results.

All 1,922 supplied records and 285,386 plies replay legally, including SAN,
start/final positions, gates, reserves, rights, prefixes, first-search metadata
derivation and terminal outcomes. The focus report reproduces exactly after
newline normalization; the confirmation mismatch remains explicit in the
[compact audit](rank-confirmation-001.audit.json).

The four original files are retained as lossless gzip archives. With the
matching source and installed dependencies, reproduce the offline audit with:

```powershell
node experiments/balance/results/rank-confirmation-001.audit.cjs balance-results/rank-confirmation-audit
```

This writes reconstructed reports and audit evidence to the separate output.
It runs no engine searches and does not repair or resume a source collection.
