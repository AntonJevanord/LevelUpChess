#!/usr/bin/env node
'use strict';

const report = require('./balance/grant-six-followup-report');
const command = require('./balance/gated-study-runner').createGatedStudy({
  format: 'levelup-grant-six-followup-001',
  overlay: { name: 'grant-six-followup-v19-001', entryFile: 'scripts/grant-six-followup.js', definitionFile: 'src/balance-designs-grant-six-followup.js' },
  buildPlan: () => require('./balance/grant-six-followup-plan').buildPlan(),
  summarizeReport: report.summarize,
  renderReport: report.renderReport,
  openings: true, title: 'Level-six grant follow-up', reportEveryGames: 10,
  help: `Level-six grant follow-up: NHW, KfBbR, FsWvNvC, FvWsNsCsH and Rank 2

  npm.cmd run balance:grants:six -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:grants:six -- --resume DIRECTORY
  npm.cmd run balance:grants:six -- --report DIRECTORY
  npm.cmd run balance:grants:six -- --check

5 designs × 5 fixed two-L3 opponents × 16 confirmation cases × 2 colors = 800 new games.
The completed Rank 1 confirmation is reused as separate comparison evidence.
The ordinary royal king remains and one finite nonroyal grant gates in.
40,000 nodes, Skill 20, one thread and 32 MiB per worker; default three workers.
Every game is durable; console scores update each game and reports every ten.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
--engine PATH or FAIRY_STOCKFISH_PATH selects the compatible native executable.
`,
});
if (require.main === module) command.main().catch(error => { console.error(`Level-six grant follow-up: ${error.message}`); process.exitCode = 1; });
module.exports = command;
