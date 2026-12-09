# Focused material diagnostic review

The four separately searched defender continuations completed in 3.523 reported seconds. All twelve bounded probes stopped at their two-second watchdog; none proved or refuted the goal. No puzzle was accepted or exported.

| Source game | Fixed first move | Defender score | PV predicts +200 within 3 | Gain after third defender reply |
| --- | --- | ---: | --- | ---: |
| equal-8_open-c_w | Bxf6 | -700 cp | no | 100 cp |
| equal-8_open-c_w | Fxf6+ | -624 cp | no | 100 cp |
| mixed-4-20_d-e_b | Fb5+ | -1176 cp | yes | 300 cp |
| mixed-4-20_d-e_b | Qxg6 | -1081 cp | yes | 400 cp |

For equal-8, neither new continuation reaches the requested gain within three solver moves. Bxf6 reaches a settled +300 only after the fourth solver move in the saved line. This revises earlier screening hints; it does not prove that another defense or solver strategy fails.

For mixed-4, both Fb5+ and Qxg6 retain a qualifying gain in their saved continuations. This is an ambiguity warning, not an all-defense certificate or completed root-uniqueness audit. Native centipawn scores use the defender's perspective after the fixed first move; they are not the material-gain target.

| Probe mode | Probes | Visits | Reported seconds | Public SAN calls | Cache hits |
| --- | ---: | ---: | ---: | ---: | ---: |
| legacy-up-to-bound | 4 | 647 | 8.031 | 8732 | not recorded |
| exact-lexical | 4 | 666 | 8.025 | 8865 | 0 |
| exact-pv-cache | 4 | 619 | 8.036 | 9223 | 0 |

All eight exact-bound probes entered the requested three-move bound, reached core depth two (root is depth zero), and stopped in tactical settling at depth four. Zero cache hits supply no measured cache-reuse benefit. Legacy and exact modes ask different bound-policy questions; lexical versus PV/cache changes two mechanisms together. Watchdog-limited wall times cannot establish a speedup. Wrapper counters show a large SAN-call volume, but are not CPU profiling.

All four raw upload archives, owner/source/code/rules/native-binary receipts, sixteen journal checksums, query bindings and report fields were checked. Replayed 160 history plies, 114 selected-frame PV plies and 112 native raw lines. Positive-certificate replay is not applicable: every probe is unproven.

Recommendation: keep the larger run paused and defer both selected roots. Profile bounded settling with a known positive material control and negative/ambiguous controls before scaling exhaustive verification. Extend incomplete alternatives before expensive proofs on other roots. Preserve unknown outcomes and verify any future positive certificate independently. No new native search or proof was run for this review.
