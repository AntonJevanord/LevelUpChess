#!/usr/bin/env node
'use strict';

const report = require('./balance/level9-roster-study-report');
const command = require('./balance/gated-study-runner').createGatedStudy({
  format: 'levelup-level9-roster-study-001',
  overlay: { name: 'level9-roster-study-v19-001', entryFile: 'scripts/level9-roster-study.js', definitionFile: 'src/balance-designs-roster-study.js' },
  buildPlan: () => require('./balance/level9-roster-study-plan').buildPlan(),
  makeRules: options => require('./balance/board-study-rules').createBoardStudyRules(options),
  summarizeReport: report.summarize, renderReport: report.renderReport, openings: true,
  title: 'Level-nine board-upgrade screen', sideLabel: 'upgrade army', reportEveryGames: 10,
  checkSuccessMessage: 'All level-nine board profiles passed. No games played.',
  help: `Level-nine board-upgrade screen from the corrected roster sandbox

  npm.cmd run balance:level9:roster -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:level9:roster -- --resume DIRECTORY
  npm.cmd run balance:level9:roster -- --report DIRECTORY
  npm.cmd run balance:level9:roster -- --check

5 single L9 upgrades × 5 three-L3 packages × 16 new cases × 2 colors = 800 games.
40,000 nodes, Skill 20, one thread and 32 MiB per worker.
These are board replacements: ordinary royal kings, no reserves or drops.
L9 is the purchase cost of the upgrade, not the resulting piece's total value.
The source INI, movements, priors, opponents and fresh pawn-only cases are frozen.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
--engine PATH or FAIRY_STOCKFISH_PATH selects a compatible native executable.
`,
});
if (require.main === module) command.main().catch(error => { console.error(`Level-nine board screen: ${error.message}`); process.exitCode = 1; });
module.exports = command;
