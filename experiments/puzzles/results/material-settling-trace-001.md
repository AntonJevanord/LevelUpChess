# Material settling trace

The restricted Qf7+ question reproduces the saved unresolved result at 601 visits: six core queries, 228 settling queries and 367 edge visits. Instrumentation only logs trusted in-memory source; the frozen verifier is unchanged. This is not a new uniqueness proof.

The first unresolved branch is **Qf7+ Kd4 Qxa2 Fb4**. White has gained five declared material points and is not in check. Four settling plies remain, but there are no capture/promotion moves among White's 26 legal moves. The static turn-pass audit lets Black play Fxa2 and changes the gain to −4. With no permitted tactical recovery, the verifier deliberately returns unknown. It has not exhausted its settling depth.

**Qf2+** is a legal non-capturing recovery in that exact branch; it gives check. All six legal king replies preserve the five-point gain; each resulting static opponent-turn audit has no captures or promotions. This witness explains why the captures-only recovery policy is inconclusive here. It does not certify the whole puzzle or every defense to Qf7+.

Source, instrumented-source, tracer and archived-question hashes are retained in JSON, along with fourteen unknown-propagation events and every local witness response. The original result's non-timing fields and all work metrics match exactly. Logging-run elapsed time is not a performance comparison.

Use node scripts/trace-material-settling-001.js --check to replay the retained legal paths and non-capturing witness without another proof search. --run creates the diagnostic once and refuses to overwrite it.
