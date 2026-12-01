# Mining yield review and coverage correction

The two completed uploads used the supported LevelUp engine. Their receipts
are valid, and their analysis code matches commit `00408a6` after accounting
for Windows CRLF line endings. Original uploads, checksums and replay receipts
are retained in [the evidence archive](../experiments/puzzles/results/mining-yield-001.review.json).

| Run | Requested solver moves | Proof allowance | Candidates | Custom piece present | Verified bank |
| --- | --- | --- | ---: | ---: | --- |
| Mate | 3–4 | 1,000,000 nodes / 20 seconds | 1,200 | 545 | One ordinary mate |
| Material | 2–3 | 500,000 nodes / 15 seconds | 1,200 | 543 | None |

Both packs were empty. The ordinary mate remains in its candidate journal;
one ordinary puzzle cannot meet the requested rounded 90% exclusive mixture.
At its starting position all upgraded pieces had already disappeared, so its
ordinary classification was correct.

## Coverage and eligibility

Each source declared eight historical-profile contexts and eight new expanded
contexts. Every examined candidate in both runs came from the historical
profile. The old miner selected 400 games, grouped them by profile and then
stopped at 1,200 positions. With twelve positions per game, that cap could
exhaust the budget after roughly 100 games and leave later profiles untouched.

More than half the examined positions had no custom pieces left: 655 in the
mate run and 657 in the material run. Such positions cannot provide a tactic
that requires upgraded movement.

The corrected miner allocates candidate quotas across the selected games
before profile grouping. It excludes positions with no custom piece on the
board or in reserve before sampling or native analysis. An ordinary tactic
can still enter the 10% ordinary share when custom pieces remain present.
Presence alone never establishes that upgraded movement is necessary.

Coverage reports distinguish selected games from games actually examined and
show excluded positions and examined profiles. A game with too few eligible
positions can leave part of its quota unused; the global cap is a maximum.

## Proof limits

The old reports collapsed several causes into `unproven`. Four selected
failures were reproduced using their original histories, profiles and bounds:

| Goal / source position | Replay result | Nodes | Elapsed |
| --- | --- | ---: | ---: |
| Mate, Unicorn–Crusader, ply 117 | Time limit | 31,886 | 20.003 seconds |
| Mate, Unicorn–Amazon, ply 130 | Time limit | 34,340 | 20.005 seconds |
| Material, Herald–Wraith, ply 29 | Time limit | 1,585 | 15.004 seconds |
| Material, Herald–Wraith, ply 48 | Unresolved settling/core branch | 693 | 5.936 seconds |

These are bounded Cloud replays, not measurements of the laptop's speed.
Recorded PVs supplied ordering hints; the original separate native best move
was not retained. The results demonstrate two causes without assigning either
cause to every old rejection. Raising node limits alone does not address them.

New decisions retain source/position provenance and proof status, reason,
nodes and elapsed time, including rejected candidates. The exact mate,
material, uniqueness and upgraded-movement relevance checks remain in place.
Material certificates retain their declared counting and settling assumptions.

## Small follow-up

Use a fresh output directory after pulling the correction. Existing mining
folders retain their original code identity; their rejected decisions are not
silently reused by the changed sampler. Existing owned balance campaigns keep
their own snapshots and can continue under their original rules.

For a small diagnostic batch, substitute the actual inactive source folder:

```powershell
npm.cmd run puzzles:mine -- --run balance-results/v19-level3-expanded --out puzzle-results/coverage-check --goals mate --min-moves 2 --max-moves 3 --max-games 24 --max-positions 96 --positions-per-game 4
```

Check game/profile coverage and proof failure reasons before scaling. This
batch tests the corrected pipeline; it does not promise a full puzzle pack.
Longer-mate proof speed and a separate varied-skill puzzle collector remain
follow-up work. No new balance games or engine-value changes were needed for
this review.
