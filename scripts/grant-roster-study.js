#!/usr/bin/env node
'use strict';

const report = require('./balance/grant-design-screen-report');
const command = require('./balance/gated-study-runner').createGatedStudy({
  format: 'levelup-grant-roster-study-001',
  overlay: { name: 'grant-roster-study-v19-001', entryFile: 'scripts/grant-roster-study.js', definitionFile: 'src/balance-designs-roster-study.js' },
  buildPlan: () => require('./balance/grant-roster-study-plan').buildPlan(),
  summarizeReport: report.summarize,
  renderReport: value => report.renderReport(value).replace('# Seirawan grant-design screen', '# Grant roster study'),
  openings: true, title: 'Grant roster study', reportEveryGames: 10,
  help: `Grant roster study: seventeen corrected INI grant hypotheses

  npm.cmd run balance:grants:roster -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:grants:roster -- --resume DIRECTORY
  npm.cmd run balance:grants:roster -- --report DIRECTORY
  npm.cmd run balance:grants:roster -- --check

17 designs × 5 equal-cost board opponents × 16 new shared cases × 2 colors = 2,720 games.
40,000 nodes, Skill 20, one thread and 32 MiB per worker; default three workers.
Every game is saved durably; report files refresh every ten games and on exit.
Costs one through nine remain hypotheses. The ordinary royal king remains;
one finite grant enters through optional original back-rank development gates.
Old studies and journals retain their own identities and are not appended here.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
--engine PATH or FAIRY_STOCKFISH_PATH selects a compatible native executable.
`,
});
if (require.main === module) command.main().catch(error => { console.error(`Grant roster study: ${error.message}`); process.exitCode = 1; });
module.exports = command;
