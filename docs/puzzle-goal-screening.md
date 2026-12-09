# Goal-specific puzzle screening

Use `puzzles:multipv:route` to analyse each saved nomination **after the
proposed mistake**, then choose which goal to prove. The previous verifier
and its resume receipts remain unchanged.

The [25k progress snapshot](../experiments/puzzles/results/goal-screen-budget-001.review.md)
showed the need for this separation: all 24 mate and 24 material attempts hit
their visit limit. Those questions remain unresolved, not refuted.

## First test

Stop the original probe and verifier with Ctrl+C before reading their files.
Keep their directories. The optional baseline imports its full verified bank,
including puzzles omitted from its quota-limited public pack.

Check the inputs without starting an engine or writing output:

```powershell
npm.cmd run puzzles:multipv:route -- --probe puzzle-results/pegasus-multipv-five-001 --baseline puzzle-results/pegasus-multipv-five-verified-001 --check
```

Save all fresh screens in a separate output, without running proofs yet:

```powershell
npm.cmd run puzzles:multipv:route -- --probe puzzle-results/pegasus-multipv-five-001 --baseline puzzle-results/pegasus-multipv-five-verified-001 --out puzzle-results/pegasus-multipv-routed-001 --screen-only
```

Then process the first twelve new nominations' proof decisions:

```powershell
npm.cmd run puzzles:multipv:route -- --probe puzzle-results/pegasus-multipv-five-001 --baseline puzzle-results/pegasus-multipv-five-verified-001 --resume puzzle-results/pegasus-multipv-routed-001 --stop-after 12
```

Repeat the last command for another twelve; omit `--stop-after` to continue
the remaining schedule. Repeat `--baseline` on resume. Settings belong to the
new output and cannot change during resume. Omit `--baseline` in all commands
if no earlier verified bank needs preserving.

## What gets checked

Each fresh search uses MultiPV 2 at **160,000 total native nodes**, Skill 20,
one thread, 32 MiB hash and cleared hash. It starts from the full original
history plus the nominated mistake. Native legal moves and frozen piece-value
priors must match the archived rules. Identical full histories can reuse a
screen; merely having the same board position is insufficient.

| Fresh evidence | Goal selected |
| --- | --- |
| Exact positive mate score within the requested length | Forced mate |
| A legal continuation gains material after a defender reply and the predicted tactical recaptures | Settled material gain |
| A currently threatened piece may have one immediate saving response | Piece rescue, independently of the engine score |
| A cp improvement without a concrete tactical outcome | No attacking proof initially |
| Two native alternatives appear to achieve the same goal | Deprioritize; retain for audit |
| Incomplete, bounded, inconsistent or illegal screening evidence | Unknown; retain for audit |

Material screening uses a change from the root's declared material count,
not its absolute engine evaluation. A losing side can still have a material
tactic. This is a single-PV heuristic: another defense, quiet threat or
truncated continuation can overturn the prediction. Engine scores never
replace legal-defense proofs or become fitted material values.

The unchanged verifiers still establish bounded forcedness, uniqueness,
settling and ordinary-movement relevance. Immediate rescue retains its narrow
goal; it does not promise permanent safety or preserve net material.

## Proof budgets and audits

Routed main proofs use visit stages **25k, 100k, 250k**. Only a node-limit
result advances to the next stage. Ambiguity, completed bounded negatives,
time limits and fixed material-settling-horizon unknowns do not retry.
Stages restart their search: using all three can spend **375k visits**, not
250k. Ordinary-goal comparison has a separate maximum-stage budget; inspect
its recorded cost as well. Native search nodes and proof visits are different
units. `--proof-ms 0` disables the per-attempt watchdog, not the visit limits.

Approximately **5% of nomination roots with an unrouted requested attack
goal** are selected by a fixed hash. At most one skipped attack goal per root
gets a 25k audit, without escalation. This is root-based sampling, not a
uniform 5% sample of goal cells. Audit discoveries can expose missed puzzles;
unresolved audits cannot establish a false-negative rate or prove that the
screen skipped nothing useful.

## Results and next decision

`route.json` owns the inputs and settings. `screens.jsonl` retains complete
fresh transcripts and routing decisions before proofs start. `proofs.jsonl`
saves completed proof stages; `attempts.jsonl` saves finished nominations.
Ctrl+C preserves these records. An interrupted in-flight stage restarts, but
completed screens and stages are reused.

`report.md` and `report.json` separate native search cost, routed proofs,
audits, node limits and available relevance costs. `puzzles.json` contains the
mixed pack, capped at 20% defensive puzzles; `defensive-puzzles.json` contains
the separate defensive review bank. Imported valid goals stay available,
while unresolved old goals remain eligible for screening.

Review the first twelve decisions for routed versus skipped goals, audit
unknowns, proof-stage costs and verified yield. Expand only after that review.
The implementation reduces unnecessary proof requests; actual laptop speed
and puzzle yield still need measurement.

The [first returned batch](../experiments/puzzles/results/goal-screen-001.review.md)
has now been audited. Screening is inexpensive, but the two material proofs
used over three reported hours without a new certificate. Keep that run paused
and use the [focused material follow-up](material-proof-followup.md) before
continuing the schedule above.
