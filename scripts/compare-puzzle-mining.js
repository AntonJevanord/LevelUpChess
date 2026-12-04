#!/usr/bin/env node
'use strict';

const compare = require('./puzzles/compare-mining');
const HELP = `Compare saved puzzle mining runs without engines or source changes

  npm.cmd run puzzles:compare -- --run puzzle-results/baseline --run puzzle-results/wide --out puzzle-results/comparison.md

Repeat --run for two or more completed or paused mining outputs. Stop their
miners first; active/stale locks are never removed by this command. The
comparison includes rejected candidates, verified banks and exported packs.
--out is optional and must be outside every input run; otherwise print Markdown.
Matches use exact profile/FEN/solver and goal rather than candidate IDs.
Reports describe yield, overlap and proof limits; human puzzle quality still
needs playtesting. Input journals are never repaired or modified.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { runs: [] };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (!['--run', '--out'].includes(flag) || flag === '--out' && options.out) throw new Error('Choose repeated --run DIRECTORY and optional --out FILE; see --help.');
    const value = args[++index]; if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`);
    if (flag === '--run') options.runs.push(value); else options.out = value;
  }
  if (options.runs.length < 2) throw new Error('Choose at least two mining runs.');
  return options;
}
function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), print = dependencies.print || (value => process.stdout.write(value));
  if (options.help) { print(HELP); return { help: true }; }
  const runs = options.runs.map(root => compare.loadRun(root)), result = compare.compareRuns(runs), content = compare.render(result);
  if (options.out) return { report: result, out: compare.writeOutsideRuns(runs, options.out, content) };
  print(content); return { report: result };
}
if (require.main === module) {
  try { main(); } catch (error) { console.error(`Puzzle comparison: ${error.message}`); process.exitCode = 1; }
}
module.exports = { HELP, parseArgs, main };
