#!/usr/bin/env node
'use strict';

const { resolveEngine } = require('./generate-puzzles');
const collection = require('./puzzles/collection-run');
const HELP = `Collect a bounded full-family puzzle source

  npm.cmd run puzzles:collect -- --out puzzle-results/pegasus-source --jobs 3
  npm.cmd run puzzles:collect -- --piece Pegasus --check
  npm.cmd run puzzles:collect -- --resume puzzle-results/pegasus-source
  npm.cmd run puzzles:collect -- --report puzzle-results/pegasus-source

Both sides upgrade every starting piece of the selected board family.
Pegasus is the default; --piece accepts a launch-roster name or exact design ID.
The pilot has 104 games: five equal Skill 4/8/12/16/20 cohorts and four
weak-versus-20 cohorts in both colors over eight shared opening cases.
Collection uses 20,000 nodes, one thread and 32 MiB per native engine.
Three workers are the default; mixed games use two engines per worker.

This is puzzle-only data, not a balance or material estimate. Strong mining
and independent proof remain separate. q / Ctrl+C stops now; g finishes
active games; p finishes active cohort/color units. Every game is durable.
Keep the complete owned directory for resume and offline mining.
--engine PATH or FAIRY_STOCKFISH_PATH selects the compatible executable.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { piece: 'Pegasus', jobs: 3 }, seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const key = args[index]?.slice(2);
    if (!args[index]?.startsWith('--') || !['piece', 'jobs', 'out', 'resume', 'report', 'check', 'engine'].includes(key) || seen.has(key)) throw new Error('Invalid or repeated collection option; see --help.');
    seen.add(key);
    if (key === 'check') { options.check = true; continue; }
    const value = args[++index]; if (!value || value.startsWith('--')) throw new Error(`--${key} needs a value.`);
    if (key === 'jobs') {
      if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 8) throw new Error('--jobs must be 1–8.');
      options.jobs = Number(value);
    } else options[key] = value;
  }
  if ([options.out, options.resume, options.report, options.check].filter(Boolean).length !== 1) throw new Error('Choose exactly one of --out, --resume, --report or --check.');
  if ((options.resume || options.report) && (seen.has('piece') || seen.has('jobs'))) throw new Error('Resume/report retain the original target and worker count.');
  if (options.check && seen.has('jobs')) throw new Error('--check performs no match collection; omit --jobs.');
  if (options.report && options.engine) throw new Error('Offline reporting does not need an engine.');
  return options;
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return; }
  return (dependencies.execute || collection.execute)(options, { ...dependencies,
    enginePath: options.report ? undefined : dependencies.enginePath || resolveEngine(options.engine), log });
}
if (require.main === module) main().catch(error => { console.error(`Puzzle collection: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
