#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const runner = require('./balance/v20-army-run');
const { LEGACY_ENGINE_SHA256 } = require('./puzzles/native-parity');
const TARGETS = [1, 8, 16, 32, 64];
const HELP = `Version 20 six-point army panel

  npm.cmd run balance:v20:armies -- --out NEW_DIRECTORY [--jobs 3] [--openings 1]
  npm.cmd run balance:v20:armies -- --resume DIRECTORY [--openings 8|16|32|64]
  npm.cmd run balance:v20:armies -- --report DIRECTORY
  npm.cmd run balance:v20:armies -- --check

192 legal purchase recipes; 18,336 unordered opponents; 36,672 games per case.
The initial case has no forced moves. Larger targets are cumulative and retain
that case. Every opponent receives both physical colors; reciprocal matrix
cells reuse the same games. Grants use finite Seirawan development gating.
40,000 nodes, Skill 20, one thread and 32 MiB per worker; default three workers.
Workers take complete color pairs from one shared queue and use one engine each.
--stop-after-pairs N ends this invocation after at most N claimed pairs; resume
continues the same full declaration without duplicating finalized games.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
Every game is saved durably. Progress refreshes every ten records, full reports
every thousand records and on exit. Keep the entire owned output directory.
--engine PATH or FAIRY_STOCKFISH_PATH selects the compatible native executable.
Windows defaults to stockfish/fairy-stockfish-levelup_x86-64.exe.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = {};
  const names = { '--out': 'out', '--resume': 'resume', '--report': 'report', '--check': 'check',
    '--openings': 'openings', '--jobs': 'jobs', '--engine': 'engine', '--stop-after-pairs': 'stopAfterPairs' };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index], key = names[flag];
    if (!key || Object.hasOwn(options, key)) throw new Error(`Unknown or repeated option: ${flag}. Use --help.`);
    if (key === 'check') { options.check = true; continue; }
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value.`);
    options[key] = value;
  }
  if (['out', 'resume', 'report', 'check'].filter(key => options[key]).length !== 1) throw new Error('Choose one of --out, --resume, --report or --check.');
  if (options.jobs !== undefined && !options.out) throw new Error('--jobs belongs to a new run; resume retains its worker count.');
  if (options.openings !== undefined && !options.out && !options.resume) throw new Error('Set a total opening target on a new run or resume.');
  if (options.stopAfterPairs !== undefined && !options.out && !options.resume) throw new Error('--stop-after-pairs applies to collecting games.');
  if (options.report && options.engine) throw new Error('Offline reporting does not select an engine.');
  if (options.jobs !== undefined && !/^(?:[1-9]|1[0-6])$/.test(options.jobs)) throw new Error('--jobs must be 1 through 16.');
  if (options.openings !== undefined && !TARGETS.map(String).includes(options.openings)) throw new Error('Choose 1, 8, 16, 32 or 64 total cases.');
  if (options.stopAfterPairs !== undefined && (!/^[1-9]\d*$/.test(options.stopAfterPairs)
    || !Number.isSafeInteger(Number(options.stopAfterPairs)))) throw new Error('--stop-after-pairs must be a positive whole number.');
  if (options.out) { options.jobs = Number(options.jobs || 3); options.openings = Number(options.openings || 1); }
  else if (options.openings !== undefined) options.openings = Number(options.openings);
  if (options.stopAfterPairs !== undefined) options.stopAfterPairs = Number(options.stopAfterPairs);
  return options;
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const sourceRoot = dependencies.sourceRoot || path.resolve(__dirname, '..');
  const environment = dependencies.environment || process.env;
  const enginePath = options.report ? undefined : options.engine ? path.resolve(options.engine)
    : dependencies.enginePath || (environment.FAIRY_STOCKFISH_PATH ? path.resolve(environment.FAIRY_STOCKFISH_PATH)
      : process.platform === 'win32' ? path.join(sourceRoot, 'stockfish/fairy-stockfish-levelup_x86-64.exe') : undefined);
  if (!options.report && !enginePath) throw new Error('Set FAIRY_STOCKFISH_PATH or use --engine on Linux/macOS.');
  if (enginePath && createHash('sha256').update(fs.readFileSync(enginePath)).digest('hex') === LEGACY_ENGINE_SHA256) {
    throw new Error('The legacy largeboard executable is incompatible; use the supported LevelUp engine.');
  }
  return await (dependencies.execute || runner.execute)(options, { ...dependencies, sourceRoot, enginePath, log });
}
if (require.main === module) main().catch(error => { console.error(`Six-point army panel: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, TARGETS, parseArgs, main };
