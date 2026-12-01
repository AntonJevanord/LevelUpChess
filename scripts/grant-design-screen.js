#!/usr/bin/env node
'use strict';

const { createGatedStudy } = require('./balance/gated-study-runner');
const report = require('./balance/grant-design-screen-report');
const command = createGatedStudy({
  format: 'levelup-grant-design-screen-001',
  overlay: { name: 'grant-design-screen-v19-001', entryFile: 'scripts/grant-design-screen.js', definitionFile: 'src/balance-designs-grant-screen.js' },
  buildPlan: () => require('./balance/grant-design-screen-plan').buildPlan(),
  summarizeReport: report.summarize, renderReport: report.renderReport, openings: true,
  title: 'Seirawan grant-design screen',
  help: `Seirawan grant-design screen: independent movement alternatives at costs 1–6

  npm.cmd run balance:grants:designs -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:grants:designs -- --resume DIRECTORY
  npm.cmd run balance:grants:designs -- --report DIRECTORY
  npm.cmd run balance:grants:designs -- --check

18 designs × 5 equal-cost board opponents × 4 opening cases × 2 colors = 720 games.
The pawn-only prefixes preserve all original back-rank gates and reserves.
One central queue assigns whole color pairs to available workers.
The first actual post-prefix search provides a diagnostic; no extra search runs.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
Interrupted games restart under a new attempt. Keep the whole owned directory.
--engine PATH or FAIRY_STOCKFISH_PATH selects a compatible native executable.
Existing grant-pilot and ordinary-drop studies keep their own saved runtimes.
`,
});
if (require.main === module) command.main().catch(error => { console.error(`Seirawan grant-design screen: ${error.message}`); process.exitCode = 1; });
module.exports = command;
