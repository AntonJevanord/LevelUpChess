#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { verifyProbe, DEFAULTS } = require('./puzzles/multipv-verify');
const HELP = `Verify the saved MultiPV nominations without collecting games or repeating screening.

  npm.cmd run puzzles:multipv:verify -- --probe puzzle-results/pegasus-multipv-broad-001 --check
  npm.cmd run puzzles:multipv:verify -- --probe puzzle-results/pegasus-multipv-broad-001 --out puzzle-results/pegasus-multipv-verified-001
  npm.cmd run puzzles:multipv:verify -- --probe puzzle-results/pegasus-multipv-broad-001 --resume puzzle-results/pegasus-multipv-verified-001

Use an inactive directory containing probe.json (or wide.json) and report.json. The
embedded source histories and native transcripts are checked before proof.
No new native searches are run. Existing collectors and miners are unchanged.

New-run options:
  --goals LIST         mate,material,rescue (default all three)
  --max-moves N        1–3 solver moves for attacking goals (default 2)
  --proof-nodes N      1–1,000,000 visits PER goal proof (default 25,000)
  --proof-ms N         Watchdog in ms; 0 disables it (default 0)
  --minimum-gain N     Puzzle material-count units (default 200 = 2 points)
  --rescue-share N     Maximum defensive share in mixed pack, 0–50 (default 20)
  --stop-after N       Finish at most N new nominations this invocation

Ctrl+C stops the current proof; completed nominations are durable. Resume
keeps original inputs, implementation and settings. Unproved/ambiguous cases
are withheld. Rescue means preventing the immediate capture of one specified
piece, not permanent safety or net material preservation. A separate defensive
review pack is exported even when there are too few attacking puzzles to mix.
`;

function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { settings: { ...DEFAULTS, goals: [...DEFAULTS.goals] } }, seen = new Set();
  const numbers = { 'max-moves': 'maxMoves', 'proof-nodes': 'proofNodes', 'proof-ms': 'proofMs',
    'minimum-gain': 'minimumGain', 'rescue-share': 'rescueShare', 'stop-after': 'stopAfter' };
  let changed = false;
  for (let i = 0; i < args.length; i++) {
    const key = args[i]?.startsWith('--') ? args[i].slice(2) : '';
    if (!['probe', 'out', 'resume', 'check', 'goals', ...Object.keys(numbers)].includes(key) || seen.has(key)) throw new Error('Unknown or repeated option; see --help.');
    seen.add(key);
    if (key === 'check') { options.check = true; continue; }
    const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error(`--${key} needs a value.`);
    if (numbers[key]) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Invalid --${key}.`);
      if (key === 'stop-after') options.stopAfter = Number(value);
      else { options.settings[numbers[key]] = Number(value); changed = true; }
    } else if (key === 'goals') { options.settings.goals = value.split(','); changed = true; }
    else options[key] = path.resolve(value);
  }
  require('./puzzles/multipv-verify').validateSettings(options.settings);
  if (!options.probe || [options.out, options.resume, options.check].filter(Boolean).length !== 1) throw new Error('Choose --probe and exactly one of --out, --resume or --check.');
  if (options.resume && changed) throw new Error('Resume keeps its saved settings; omit proof and goal options.');
  if (options.stopAfter !== undefined && (options.stopAfter < 1 || options.stopAfter > 512 || options.check)) throw new Error('--stop-after must be 1–512 and requires output.');
  return options;
}

async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), abort = () => controller.abort();
  process.on('SIGINT', abort);
  try { return await (dependencies.verifyProbe || verifyProbe)({ ...options, out: options.out || options.resume,
    resume: Boolean(options.resume), signal: controller.signal, log }); }
  finally { process.removeListener('SIGINT', abort); }
}
if (require.main === module) main().catch(error => { console.error('MultiPV verification:', error.message); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
