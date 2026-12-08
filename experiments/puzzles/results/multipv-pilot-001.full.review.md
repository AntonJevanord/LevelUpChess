# MultiPV pilot: full records and a defensive candidate

The uploaded owner and JSON report confirm **24 positions, MultiPV 1/3,
80,000 native nodes per arm, Skill 20, one thread and 32 MiB hash**. All
saved code receipts match the unchanged pilot implementation, and the
declared executable digest matches the bundled Windows engine.

All 48 embedded result hashes, owner/position bindings, raw-line depth and
gap calculations reproduce. JSON and the earlier Markdown reproduce exactly.
The retained earlier source-game journal also matches the owner's whole-file
receipt. All 24 source prefixes (906 plies) and complete native variations
(903 plies) replay legally in the trusted source profile. The complete
captured collector runtime and original result journal were not supplied;
no native searches or deeper mate/material proofs were rerun.

## What the two nominations mean

Scores below use the original side-to-move perspective and the last complete
three-line depth, not fitted material values.

| Root | Best move / score | Second move / score | Interpretation |
| --- | --- | --- | --- |
| White, `equal-16_open-e_w`, ply 18 | Pegasus Fh6 / +228 | Fh4 / +61 | Missed improvement; no demonstrated winning punishment for Black |
| Black, `equal-12_e-d_w`, ply 77 | Kxg8 / −415 | Pegasus Fc6 / −1261 | Black is already worse, but the inferior move creates a useful defensive challenge |

The first gap is not stable enough to be a theorem: an incomplete later
depth reports +130 and +30. The saved 167-cp value correctly uses depth ten,
where all three lines completed; it should not be treated as an exact lasting
advantage. The second gap likewise comes from depth ten; its later partial
scores change while Black remains worse in both lines.

Neither inferior move was played at that point in the original game: the
source chose Fh6 and Kxg8. The nominations therefore create new branches
from existing games, rather than merely rediscovering recorded positions.

## Save the rook after ...Fc6

The 846-cp case is more interesting than the original recapture-only warning
suggested. After Black declines Kxg8 and moves Pegasus from e5 to c6, White
must move the rook on g8. The Pegasus controls a8/b8/c8/d8/e8, the king covers
g8/h8, and the g7 pawn blocks the rook's downward path.

All **28 legal White moves** and their legal immediate capture replies were
enumerated. **Rf8 is the only move preventing an immediate rook capture.**
The other 27 moves have explicit legal capture witnesses. This is a bounded
one-move defensive result, not a proof of long-term rook survival or best
play throughout the game.

With the enemy Pegasus given ordinary knight movement at the same position,
**Ra8, Rc8, Re8 and Rf8** all prevent immediate capture. Thus the enemy's
added, stationary controls make the answer unique even though saving the
rook remains possible after demotion. This distinguishes:

- A goal that requires upgraded movement.
- A unique answer that requires upgraded movement.
- An upgraded piece making an extra move on the displayed line.

The present miner's exclusivity criterion only answers the first question;
an observed special-move tag alone would miss these stationary controls.
This is precisely why already-losing source positions should not be rejected
without considering the kind of puzzle they may create.

Defensive participation tags must inspect the failed alternatives as well as
the displayed solution. The Pegasus never moves after White's correct answer,
but its legal capture replies eliminate other White choices. The retained
capture witnesses make that contribution inspectable.

The [analysis-position PGN](multipv-pilot-001.rook-rescue.pgn) imports into the
existing game and leaves White to move without the answer played. It is
**not a puzzle-pack export**: the viewer/miner currently supports mate and
material-gain goals, not this defensive objective. Try it manually through
the game's PGN import; the machine review retains the full move audit.

## Next experiment

Keep the initial pilot immutable. A broader cheap sample is now more useful
than automatically spending more nodes on every position: the existing
command can sample all 104 source games at the same 80k budget in a fresh
output, for 208 native analyses. Classify nominations by missed opportunity,
punishment, material gain and defensive rescue. Confirm selected positions
more deeply rather than using a gap alone to define their objective.

Prototype a defensive-goal verifier and viewer metadata separately, beginning
with this immediate rook rescue. Longer survival and avoiding mate need their
own explicit horizons and verification. Preserve existing mate/material
acceptance rules and current study identities.

The user supports including these as a minority of the pack. An initial
10–20% defensive share is a working target for playtesting, independent of
the variant-relevance mixture. State goals precisely, such as avoiding mate
in three or preventing a bounded material loss. Require a real threat and a
unique adequate response; check recaptures and compensation before labeling
a sacrifice as failure. Capped or unresolved defensive proofs remain
withheld, just like current tactical proofs.

Exact uploads and the earlier source journal are retained in the
[full-source manifest](multipv-pilot-001.full.sources.json), with
[machine-readable audit and capture witnesses](multipv-pilot-001.full.review.json).
Reproduce all checks and the PGN without native searches:

```sh
node scripts/review-multipv-full-001.js --check
node --test tests-research/multipv-full-review.test.cjs
```
