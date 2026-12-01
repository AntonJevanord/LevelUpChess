# Seirawan grants: first pilot and independent designs

The five disputed board choices are confirmed for the follow-up after grant
selection: **Strider, Acolyte, Duchess, Prelate and Matriarch**. Together with
the other ten choices, they retain the selected fifteen-design board roster.

The [258-game pilot report](../experiments/balance/results/seirawan-grants-001.report.md)
reproduces from the uploaded journal. Every game passes legal-history, SAN,
outcome and gate-event replay checks under the reconstructed declarations.
Original owned run/runtime manifests were not uploaded, so this is a consistency
audit, not independent attestation of the original execution settings.
The [source archive and audit](../experiments/balance/results/seirawan-grants-001.audit.json)
retain that distinction. No new games were played for this review.

## What the current method tells us

| Movement | Trial cost | Score | Games | Median entry ply | Working interpretation |
| --- | ---: | ---: | ---: | ---: | --- |
| `fWmfF` | 1 | 35.00% | 10 | 56 | Too little evidence to settle the cheapest slot. |
| `F` | 2 | 17.11% | 38 | 45 | Test as a cheaper grant. |
| `WD` | 3 | 51.72% | 58 | 27 | Useful current three-point anchor. |
| `K` | 4 | 24.34% | 76 | 34 | Test a lower cost, especially three. |
| `KmN` | 5 | 30.21% | 48 | 16.5 | Try four before changing its moves. |
| `K2` | 6 | 62.50% | 28 | 14 | Keep six for confirmation; strength is not settled. |

Draws count half. Rows face different opponent baskets and therefore cannot
rank grants directly. The pilot is effective at finding gross price/deployment
mismatches; one initial-position pair per opponent is not a final calibration.
For example, F scored 15% against single L2 upgrades and 17.86% against two L1s.
K scored 21.43% against two L2s and 26.04% against L1+L3. Those weak signals
occur in both basket kinds. WD was close to even in both of its baskets.

**255 of 258 grants deployed.** The problem is not simply that Stockfish never
uses them. F and the pawn-like grant enter much later, often through queen or
rook development. Neither used a knight-home gate in this pilot. A short
nonjumper behind the starting pawns may have no useful exit, whereas WD or a
tall forward knight leap can jump to the third rank. Stationary defense and
sacrificial use can still matter; deployment timing alone does not prove why
a game was lost. Intermediate engine evaluations were not recorded.

## Add opening variety without spending gate rights

Keep the unforced starting position as a separate control. Add a small common
set of short pawn-only prefixes, such as `e2e4 e7e5`, `d2d4 d7d5` and
`g2g3 g7g6`. Validate every prefix for every army, including surviving custom
pawns, unchanged back-rank gate rights, legal moves and terminal/check status.

These cases vary exits and pawn structures while leaving deployment decisions
to the engine. They are not a correction that guarantees equally favorable
positions. Report untouched-start and pawn-developed cohorts separately.
Do not choose openings per matchup to manufacture near-zero evaluations.
Ordinary forced knight/bishop/queen/rook/king moves would consume gate rights
and can remove the deployment being tested.
The proposed four cases are retained in the research catalogue and checked
against all 258 original pilot army/color contexts for legal moves, full
starting material, unchanged pockets and unchanged back-rank gate rights.

## Test price brackets with fixed search values

An independent grant can be a reduced ordinary piece or a new compound. It
does not have to resemble a stronger king. A weaker knight may be an attractive
low-cost extra body even though it would be unsuitable as a knight upgrade.

For each movement, keep **one fixed MG/EG search prior across its trial costs**.
Changing the price label must not also change how Stockfish values captures
and exchanges. The existing L4–L6 priors were provisional; check sensitivity
on finalists rather than treating them as measured material values.

A bounded follow-up is:

1. Assign two plausible neighboring cost brackets per candidate. Use the five
   selected single-upgrade references at costs 1–3 and five predeclared mixed
   board packages at higher costs. Give every candidate in a bracket the same
   basket and opening cases.
2. Screen both colors on four common cases, including the untouched start.
   Eighteen designs at two brackets, five opponents and four cases would be
   **1,440 games**, before any extra controls. Do not rerun the old 258 merely
   to reproduce unchanged cells.
3. Confirm only useful design/cost survivors with 8–16 new holdout cases and
   broader opponent baskets. Keep human readability, enjoyment and counterplay
   in the selection; do not tune every piece to an exact observed 50%.

Provisional brackets are hypotheses: F/W/D/forward steps near 1–2; partial
knights, C and small compounds near 2–3; N/B/K/WD near 3; R/KmN around 4–5;
K2/KN near 5–6 or higher. Full Q belongs in the later higher-cost exploration
rather than being forced into the initial six slots. These are not approved
prices or material estimates. Changed price contexts need declared identities.

## Mobility is a prior, not a level rule

For a full symmetric short-range leaper, the supplied heuristic
`V = 33N + 0.7N²` gives approximately 1.43, 2.23, 3.09, 4.00, 4.97 and 7.07
pawn units for 4, 6, 8, 10, 12 and 16 destinations. It does not directly set
grant purchase costs and is not a formula for sliders.

Shape, forward/backward usefulness, quiet/capture restrictions, edge losses,
color restrictions and gate exits matter. N, K and C all have eight central
destinations but average 5.25, 6.56 and 4.38 on an empty 8×8 board. D reaches
only one of four file/rank parity classes; F, B and C preserve square color.
Even equally sized partial-knight patterns can have very different back-rank
exits. See the [measured geometry](../experiments/balance/results/seirawan-grants-001.geometry.json).

Material fits could help estimate a grant's exchange value after development.
They need to distinguish board presence, an accessible pocket and a stranded
pocket, plus phase and deployment context. A nonroyal K-shaped grant is a
separate feature from the ordinary royal king. The existing panel material
command excludes grants and must not be presented as already supporting this.
If a fitted value already reflects the advantage of an extra body, do not add
another automatic extra-piece bonus. Package outcomes remain the primary
price test.

## Verified candidate catalogue

The research-only catalogue in `scripts/balance/grant-designs.js` contains
eighteen accepted movement forms with no assigned levels, priors or release
registrations: F, W, D, N, B, R, Q, K, C, fFfW, fhN, bNfsN, FsW, KN,
vWFsN and three backward-bishop compounds. K is nonroyal in these prototypes.
Movement tests cover native and browser engines; they collect no games.

The bundled parser has important directional conventions:

- `bNfsN` and `fsNbN` really do give four jumps: two tall backward and two
  wide forward. `fhN` gives four forward jumps.
- `sfN` is ignored, so literal `sfNbB` becomes a backward-only bishop. It
  would have no move from its own back rank.
- `fsNbB` gives two wide forward knight jumps plus backward bishop rays.
  `fhNbB` gives four forward knight jumps plus those rays, while `sNbB`
  gives four wide knight jumps plus those rays. The latter two implement
  clear half-knight/half-bishop ideas with different activation patterns.

This catalogue prepares the next experiment; it does not start a new strength
run or change the completed pilot, active game libraries or selected roster.
