#!/usr/bin/env node
'use strict';

const { loadPuzzleSources } = require('./puzzles/sources');
const { resolveEngine } = require('./generate-puzzles');
const probe = require('./puzzles/multipv-probe');
const HELP = `Bounded MultiPV screening experiment (no puzzle proofs)

  npm.cmd run puzzles:multipv -- --run puzzle-results/pegasus-source --check
  npm.cmd run puzzles:multipv -- --run puzzle-results/pegasus-source --out puzzle-results/pegasus-multipv
  npm.cmd run puzzles:multipv -- --run puzzle-results/pegasus-source --resume puzzle-results/pegasus-multipv

Repeat --run for intact inactive owned sources. Sources are read only.
Default: 24 broadly sampled variant-present positions, one per selected game,
cohort round-robin; MultiPV 1 versus 3 at 80,000 TOTAL nodes per search.
MultiPV 3 spreads that budget over several lines, not 80k nodes per line.
Skill 20, one thread, 32 MiB hash. Each arm starts with a cleared hash and
arm order is counterbalanced. No Stockfish games or puzzle proofs are run.

New-output options:
  --max-games N       At most 1–128 completed source games (default 24)
  --max-positions N   At most 1–max-games positions (default min(24,max-games))
  --nodes N           1,000–1,000,000 total native nodes per arm (default 80,000)
  --stop-after N      Stop after at most N NEW searches in this invocation
  --engine PATH      Compatible executable; or FAIRY_STOCKFISH_PATH

--check replays the selected source games and declares the sample without an
engine or output. Resume keeps settings, selected histories, engine, source
and code identities; repeat --run and omit sampling/node options.
Ctrl+C aborts the current search; every completed search is durably saved.
Output: probe.json, positions.jsonl, report.json and report.md.
Reported cp gaps require two exact scores at one coherent completed depth.
Mate/bounded/incomplete scores never become cp gaps. A proposed second-choice
mistake is an UNVERIFIED nomination, not an accepted puzzle.
`;

function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { runs: [], settings: { ...probe.DEFAULTS } }, seen = new Set();
  const numbers = { 'max-games': 'maxGames', 'max-positions': 'maxPositions', nodes: 'nodes', 'stop-after': 'stopAfter' };
  let changed = false;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index], key = typeof flag === 'string' && flag.startsWith('--') ? flag.slice(2) : '';
    if (!['run', 'out', 'resume', 'check', 'engine', ...Object.keys(numbers)].includes(key)
      || seen.has(key) && key !== 'run') throw new Error('Unknown or repeated probe option; see --help.');
    seen.add(key);
    if (key === 'check') { options.check = true; continue; }
    const value = args[++index]; if (!value || value.startsWith('--')) throw new Error(`--${key} requires a value.`);
    if (key === 'run') options.runs.push(value);
    else if (numbers[key]) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Invalid --${key}.`);
      if (key === 'stop-after') options.stopAfter = Number(value);
      else { options.settings[numbers[key]] = Number(value); changed = true; }
    } else options[key] = value;
  }
  if (!seen.has('max-positions')) options.settings.maxPositions = Math.min(24, options.settings.maxGames);
  probe.validateSettings(options.settings);
  if (!options.runs.length || [options.out, options.resume, options.check].filter(Boolean).length !== 1) throw new Error('Choose --run and exactly one of --out, --resume or --check.');
  if (options.resume && changed) throw new Error('Resume retains its original sample and node budget.');
  if (options.check && (options.engine || options.stopAfter !== undefined)) throw new Error('--check starts no engine or output; omit --engine and --stop-after.');
  if (options.stopAfter !== undefined && (options.stopAfter < 1 || options.stopAfter > 256)) throw new Error('--stop-after must be 1–256 new searches.');
  return options;
}

async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), abort = () => controller.abort();
  process.on('SIGINT', abort);
  try {
    const sources = options.runs.map(directory => (dependencies.load || loadPuzzleSources)(directory));
    if (options.check) {
      const prepared = await probe.prepare(sources, options.settings, controller.signal);
      const cohorts = {};
      for (const p of prepared.declaration.positions) cohorts[p.cohort] = (cohorts[p.cohort] || 0) + 1;
      log(`MultiPV declaration: ${prepared.declaration.positions.length} positions / ${prepared.declaration.positions.length * 2} native searches; cohort coverage ${JSON.stringify(cohorts)}. No output or engine started.`);
      return prepared.declaration;
    }
    return await (dependencies.run || probe.run)({ sources, out: options.out || options.resume, resume: Boolean(options.resume),
      settings: options.settings, stopAfter: options.stopAfter, enginePath: dependencies.enginePath || resolveEngine(options.engine),
      signal: controller.signal }, dependencies);
  } finally { process.removeListener('SIGINT', abort); }
}

if (require.main === module) main().catch(error => { console.error(`MultiPV probe: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
