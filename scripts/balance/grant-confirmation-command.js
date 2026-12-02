'use strict';

const common = require('./grant-design-screen-report');
function createConfirmationStudy(rank) {
  if (![0, 1, 2].includes(rank)) throw new Error('Choose rank range 0, 1 or 2.');
  return require('./gated-study-runner').createGatedStudy({
    format: `levelup-grant-confirmation-rank${rank}-001`,
    overlay: { name: `grant-confirmation-rank${rank}-v19-001`, entryFile: `scripts/grant-confirmation-rank${rank}.js`, definitionFile: 'src/balance-designs-roster-revision.js' },
    buildPlan: () => require('./grant-confirmation-plan').buildPlan(rank),
    summarizeReport: (manifest, records) => ({ ...common.summarize(manifest, records), selection: manifest.plan.selection }),
    renderReport: value => common.renderReport(value).replace('# Seirawan grant-design screen',
      `# Selected grant-roster confirmation\n\nSelected level-six movement: \`${value.selection.movement}\`.`),
    openings: true, title: `Selected grant confirmation (rank ${rank})`, reportEveryGames: 10,
    help: `Selected grant-roster confirmation: rank range ${rank}

  npm.cmd run balance:grants:confirm -- --out NEW_DIRECTORY --rank ${rank} [--jobs 3]
  npm.cmd run balance:grants:confirm -- --resume DIRECTORY
  npm.cmd run balance:grants:confirm -- --report DIRECTORY
  npm.cmd run balance:grants:confirm -- --check --rank ${rank}

9 grants × 5 same-cost board opponents × 16 fresh cases × 2 colors = 1,440 games.
Rank zero means unlimited clear vertical range; one/two limit that range.
The choice is frozen in this owned runtime. Resume/report reuse it unchanged.
40,000 nodes, Skill 20, one thread and 32 MiB per worker; default three workers.
Every game is durable; report files refresh every ten records and on exit.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
`,
  });
}
module.exports = { createConfirmationStudy };
