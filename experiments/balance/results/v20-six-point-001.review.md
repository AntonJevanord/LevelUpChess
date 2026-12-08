# Six-point army panel: initial-case review

Reviewed 7 December 2026. The exact uploaded cells, JSON report and selected standings are
retained with byte counts and SHA-256 receipts in
[the source manifest](v20-six-point-001.sources.json). The derived tables use
the frozen roster to describe purchases; they do not replace an owned run.

## Coverage and accounting

- 192 armies, 18,336 unique unordered opponent cells, one shared case.
- 18,280 complete physical-color pairs: **36,560 scored games**.
- 56 cells have no scored pair. The JSON resolves the latest outcomes as
  **36,616 completed, 56 truncated, zero aborted and zero errors**. Each
  unscored pair therefore contains one truncated game and one completed
  partner, leaving 112 games outside paired scores. There is one historical
  error record; it is not an unresolved failure or 112 errors.
- Coverage is 187–191 of 191 opponents per army. All cell arithmetic and all
  forty supplied Markdown standings reproduce from the CSV.
- White: **15,749 wins / 8,066 draws / 12,745 losses**, a **54.11% score**.
  Scores count draws as half. The weighted all-army score is exactly 50% by
  construction and does not demonstrate balance.

Each individual cell contains only two scored games. This is broad opponent
coverage from one starting case, not thousands of independent opening tests.
The aggregate uploads match the frozen composition labels and order. The
JSON declares **40,000 nodes, Skill 20, one thread, 32 MiB hash and a 400-ply
cap**. Its outer plan hash matches the full reconstructed frozen plan, and
its engine digest matches the bundled LevelUp executable (`848ad74c3fbc…`).
This verifies matching declared identities, not a replay of the games. Exact
per-game outcomes, legal histories and truncation reasons still require the
owned `army-panel.json` and game journals.

## Pieces within armies

These scores pool armies containing each purchase. Rows overlap; legal partner
pools differ, especially for queens and grants. They are not isolated material
values, individual Elo or estimates of how much an upgrade adds.

| Level | Purchase | Team score |
| --- | --- | ---: |
| 1 | Strider | 51.63% |
| 1 | Cavalier | 51.49% |
| 1 | Vizier | 51.04% |
| 1 | Halberdier | 50.68% |
| 1 | Acolyte | 49.24% |
| 1 | Duchess | 44.47% |
| 2 | Nightrider | 53.69% |
| 2 | Matriarch | 52.84% |
| 2 | Wayfarer | 49.80% |
| 2 | Flanker | 49.48% |
| 2 | Prelate | 48.70% |
| 2 | Harrier | 43.77% |
| 3 | Ranger | 55.08% |
| 3 | Warden | 54.11% |
| 3 | Amazon | 49.55% |
| 3 | Vanguard | 48.36% |
| 3 | Crusader | 46.42% |
| 3 | Pegasus | 46.36% |

The clearest follow-up subjects are Duchess and Harrier on the weak side, and
Ranger on the strong side. Nightrider and Matriarch lead level two; their
difference is much smaller than either one's difference from Harrier.

Higher-grant recipes score **51.84%** for Manticore + L2, **54.72%** for
Bastion + L1, and **49.08%** for Chimera alone. Harrier's weakness is not
evidence that gated grants as a group are ineffective.

## Partners change the result

The leader is **Cavalier + Nightrider + Ranger: 68.16%**, from 380 games.
The lowest army is **Duchess + Wayfarer + Crusader: 35.34%**, from 382 games.
These are selected extremes among 192 armies, not precise future expectations.

For a closer comparison, swap one purchase while retaining the same partners
and compare only common scored opponents. Give each partner context equal
weight. These descriptive contrasts are measured in score percentage points:

| Swap | Contexts | Mean score difference |
| --- | ---: | ---: |
| Cavalier minus Strider | 34 | +0.06 pp |
| Cavalier minus Duchess | 24 | +6.74 pp |
| Nightrider minus Matriarch | 24 | +1.13 pp |
| Nightrider minus Harrier | 23 | +9.89 pp |
| Ranger minus Amazon | 24 | +6.20 pp |
| Ranger minus Vanguard | 33 | +6.72 pp |
| Ranger minus Pegasus | 33 | +8.20 pp |

For example, Cavalier beats Strider by **14.95 pp** with Nightrider + Ranger
against common opponents, but trails by **8.38 pp** with Nightrider + Amazon.
Neither comparison changes the two higher-level partners' starting squares.
That reversal is a reason to inspect compositions before changing Cavalier.

For L2/L3 swaps, changing the purchased family can also relocate an unchanged
lower-level partner: higher-cost purchases take the first family home. These
are practical army/deployment comparisons, not controlled movement-only
effects. Opponent cells and games are reused across contrasts, so naive
independent-game confidence intervals would overstate their support.

Restricting the compared armies to L1+L2+L3 recipes and keeping every unchanged
partner on the same starting square preserves the main signals: Cavalier
minus Duchess is **+6.66 pp** across 23 contexts, Nightrider minus Harrier is
**+9.55 pp** across 19, and Ranger minus Amazon is **+9.09 pp** across 15.
Those comparisons still use common opponents from the full panel. Partner
relocation therefore does not explain away these three results; the fixed
family homes and single shared starting case remain limitations.

## Next step

The user's decision after review on 7 December is to accept this first pass:
all piece-in-team scores are within 40–60%. Duchess and Ranger are close
enough to the narrower 45–55% range to leave unchanged without another
automatic investigation. Keep Harrier under observation. Evaluate Matriarch
and Nemesis through puzzles and human games for threat readability and
counterplay before deciding whether their designs need changes. These
numerical scores do not measure that play experience.

If later evidence warrants confirmation, prefer a declared smaller basket
with matched partners and shared fresh cases. A 16–24-army panel on eight
cases needs 1,920–4,416 games; extending all 192 armies from one to eight
cases adds **256,704 games**. No follow-up games have been scheduled by this
review, and the current command has no subset flag.

The JSON report resolves the missing-score accounting and declared settings.
Keep the owned `army-panel.json` and all game journals for deeper checks:
aggregate reports cannot support material fitting, legal-history replay or
puzzle extraction. Ordinary-army and unequal-budget anchors remain separate
work. The 56 unscored cells should not be converted to draws.

Reproduce the derived review without engines or new games:

```sh
python3 scripts/analysis/review-v20-six-point-001.py --check
```

Generated tables retain [all army standings](v20-six-point-001.armies.csv),
[piece summaries](v20-six-point-001.pieces.csv) and
[matched swaps](v20-six-point-001.swaps.csv).
The [review JSON](v20-six-point-001.review.json) retains accounting and
descriptive comparison details.
