#!/usr/bin/env node
'use strict';

const report = require('./balance/grant-design-screen-report');
const command = require('./balance/gated-study-runner').createGatedStudy({
  format: 'levelup-grant-design-followup-001',
  overlay: { name: 'grant-design-followup-v19-001', entryFile: 'scripts/grant-design-followup.js', definitionFile: 'src/balance-designs-grant-followup.js' },
  buildPlan: () => require('./balance/grant-design-followup-plan').buildPlan(),
  summarizeReport: report.summarize,
  renderReport: value => report.renderReport(value).replace('# Seirawan grant-design screen', '# Seirawan grant-design follow-up'),
  openings: true,
  title: 'Seirawan grant-design follow-up',
  help: `Seirawan grant-design follow-up: five additional movement ideas

  npm.cmd run balance:grants:followup -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:grants:followup -- --resume DIRECTORY
  npm.cmd run balance:grants:followup -- --report DIRECTORY
  npm.cmd run balance:grants:followup -- --check

5 new designs × 5 unchanged board opponents × 4 cases × 2 colors = 200 games.
40,000 nodes, Skill 20, one thread and 32 MiB per worker.
The original 720 games stay in their own owned directory and are not rerun.
Use balance:grants:compare afterwards to copy and compare both sources offline.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
--engine PATH or FAIRY_STOCKFISH_PATH selects the compatible native executable.
`,
});
if (require.main === module) command.main().catch(error => { console.error(`Seirawan grant follow-up: ${error.message}`); process.exitCode = 1; });
module.exports = command;
