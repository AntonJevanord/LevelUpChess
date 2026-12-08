# Expanded Pegasus: latest supplied pack

The 8 December 2026 snapshot reports all **4,468 recorded roots and 224 PV
nominations examined**. It reports a bank of **73** (27 recorded, 46 PV) and
exports **53 puzzles**: 25 mates in two, 26 in three and two in four. The
export contains 37 exclusive and sixteen ordinary tactics, matching the
rounded 70% target. The full bank and process-terminal state are not
independently reproduced without its owner and candidate journal.

The [source manifest](pegasus-expanded-progress-002.sources.json) retains
exact uploaded bytes and references the earlier 33-puzzle pack without
duplicating it. Earlier practice timings belong to that earlier pack, not
to these 53 exports.

All 33 earlier exports remain unchanged as puzzle objects,
with twenty new IDs added. The latest pack contains 27 recorded roots and
26 PV continuations from 25 source games. All 53 exported histories,
certificates, displayed lines and participation tags replay correctly,
covering 682 solver positions and 520 mating leaves.

## Opponent upgrades and exclusivity

The current counterfactual changes upgraded movement for **both colors** to
ordinary family movement, preserving positions and colors. It compares the
same bounded goal, not whether the same solution or unique move survives.
An alternative ordinary solution still makes the puzzle ordinary. Unknown
comparisons remain withheld.

Consequently, an opponent's Pegasus is included, but an interesting extra
defensive move does not automatically make a puzzle exclusive. Removing that
defense can leave a forced mate intact.

| Observed enemy Pegasus contribution | Exclusive | Ordinary |
| --- | ---: | ---: |
| Present at the root | 12 | 13 |
| Added A/D jump somewhere in the certificate | 2 | 3 |
| Added A/D jump on the displayed line | 0 | 3 |

Twelve roots contain an enemy Pegasus but none belonging to the solver; all
twelve are ordinary. Three displayed solutions include an enemy's added
Pegasus jump while the ordinary-movement goal still survives. This is
consistent with the present goal-based classification, not a proof that the
enemy upgrade is irrelevant to learning the tactic.

The observational counts come from actual legal certificate moves and NAD
geometry. They are not separate solver-only/defender-only proofs and do not
measure stationary enemy controls. A future `defender uses upgraded movement`
tag can complement exclusivity without changing the current proof or export
quota. More precise side attribution would require separate controlled
comparisons. Keep these changes outside active miner identities.

## Verification scope

The offline reviewer replays source histories, every certificate defense,
displayed lines and participation tags. It does not rerun exhaustive
uniqueness or ordinary-movement searches. Bank counts, 96 node-limit
decisions and 218,149.52 reported main-proof seconds remain report-level
telemetry. More continuations do not by themselves establish more independent
tactical ideas or higher human quality.

```sh
node scripts/review-pegasus-expanded-progress-001.js --prefix experiments/puzzles/results/pegasus-expanded-progress-002 --check
```

The [machine review](pegasus-expanded-progress-002.review.json) also compares
exact exports with the earlier snapshot. Absent exports may remain in the
bank after the parent cap or mixture is recalculated.
