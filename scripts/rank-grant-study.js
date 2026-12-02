#!/usr/bin/env node
'use strict';

const report = require('./balance/grant-design-screen-report');
const command = require('./balance/gated-study-runner').createGatedStudy({
  format: 'levelup-rank-grant-study-001',
  overlay: { name: 'rank-grant-study-v19-001', entryFile: 'scripts/rank-grant-study.js', definitionFile: 'src/balance-designs-roster-revision.js' },
  buildPlan: () => require('./balance/rank-grant-study-plan').buildPlan(),
  summarizeReport: report.summarize,
  renderReport: value => report.renderReport(value).replace('# Seirawan grant-design screen', '# Level-six rank-grant focus'),
  openings: true, title: 'Level-six rank-grant focus', reportEveryGames: 10,
  help: `Level-six rank-grant focus: FvW0sNsC, FvW1sNsC and FvW2sNsC

  npm.cmd run balance:grants:rank -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:grants:rank -- --resume DIRECTORY
  npm.cmd run balance:grants:rank -- --report DIRECTORY
  npm.cmd run balance:grants:rank -- --check

3 designs × 5 two-L3 opponents × 16 shared cases × 2 colors = 480 games.
W0 means an unlimited clear vertical ray; W1/W2 have ranges one/two.
The ordinary royal king remains and one finite nonroyal grant gates in.
40,000 nodes, Skill 20, one thread and 32 MiB per worker.
Every game is saved durably; report files refresh every ten records and on exit.
Review the focus before selecting --rank for the broader confirmation.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
--engine PATH or FAIRY_STOCKFISH_PATH selects the compatible native executable.
`,
});
if (require.main === module) command.main().catch(error => { console.error(`Rank-grant focus: ${error.message}`); process.exitCode = 1; });
module.exports = command;
