#!/usr/bin/env node
'use strict';

const report = require('./balance/level9-roster-study-report');
const command = require('./balance/gated-study-runner').createGatedStudy({
  format: 'levelup-level9-roster-followup-001',
  overlay: { name: 'level9-roster-followup-v19-001', entryFile: 'scripts/level9-roster-followup.js', definitionFile: 'src/balance-designs-roster-revision.js' },
  buildPlan: () => require('./balance/level9-roster-followup-plan').buildPlan(),
  makeRules: options => require('./balance/board-study-rules').createBoardStudyRules(options),
  summarizeReport: report.summarize,
  renderReport: value => report.renderReport(value).replace('# Level-nine board-upgrade screen', '# Revised level-nine board-upgrade screen'),
  openings: true, title: 'Revised level-nine board-upgrade screen', sideLabel: 'upgrade army', reportEveryGames: 10,
  checkSuccessMessage: 'All revised level-nine board profiles passed. No games played.',
  help: `Revised level-nine board-upgrade screen

  npm.cmd run balance:level9:followup -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:level9:followup -- --resume DIRECTORY
  npm.cmd run balance:level9:followup -- --report DIRECTORY
  npm.cmd run balance:level9:followup -- --check

5 changed L9 replacements × 5 fixed three-L3 packages × 16 matching cases × 2 colors = 800 games.
40,000 nodes, Skill 20, one thread and 32 MiB per worker.
Ordinary royal kings remain; these are board replacements with no reserves.
New movements and their frozen search priors retain new identities; older games stay separate.
Every game is durable; reports refresh every ten records and on stop/finalization.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
--engine PATH or FAIRY_STOCKFISH_PATH selects a compatible native executable.
`,
});
if (require.main === module) command.main().catch(error => { console.error(`Revised level-nine board screen: ${error.message}`); process.exitCode = 1; });
module.exports = command;
