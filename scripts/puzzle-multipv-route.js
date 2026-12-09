#!/usr/bin/env node
'use strict';
const path = require('node:path');
const { resolveEngine } = require('./generate-puzzles');
const routed = require('./puzzles/goal-screen-run');
const HELP = `Goal-specific verification of saved MultiPV nominations

  npm.cmd run puzzles:multipv:route -- --probe puzzle-results/pegasus-multipv-five-001 --check
  npm.cmd run puzzles:multipv:route -- --probe puzzle-results/pegasus-multipv-five-001 --baseline puzzle-results/pegasus-multipv-five-verified-001 --out puzzle-results/pegasus-multipv-routed-001 --screen-only
  npm.cmd run puzzles:multipv:route -- --probe puzzle-results/pegasus-multipv-five-001 --baseline puzzle-results/pegasus-multipv-five-verified-001 --resume puzzle-results/pegasus-multipv-routed-001 --stop-after 12

Stop the original probe and baseline verifier first. Inputs stay read-only.
New fresh MultiPV 2 searches are made AFTER each nominated mistake, with full
history, cleared hash and 160k total native nodes. All screens are saved before
proofs. Only matching goals are proved; skipped means unexamined, not refuted.

  --baseline DIR        Optional inactive old verification bank to preserve
  --screen-only         Save fresh screens/decisions; leave proofs for resume
  --stop-after N        Finish at most N new nominations' proofs this invocation
  --engine PATH         Compatible native executable, or FAIRY_STOCKFISH_PATH

New-run settings (omit when resuming):
  --screen-nodes N      1,000–1,000,000 native nodes (default 160000)
  --proof-stages LIST   Increasing proof visits (default 25000,100000,250000)
  --proof-ms N          Per-attempt watchdog; 0 means disabled (default 0)
  --max-moves N         Maximum attacking goal length, 1–3 (default 3)
  --minimum-gain N      Material-count units, 100 = one point (default 200)
  --audit-percent N     Hash-sampled skipped nominations, 0–25 (default 5)
  --audit-nodes N       One skipped attack goal, no escalation (default 25000)
  --goals LIST          mate,material,rescue (default all three)
  --rescue-share N      Maximum defensive share in mixed pack, 0–50 (default 20)

Only node-limited routed proofs escalate. Stages restart search; their costs
add (25k+100k+250k may spend 375k). Fixed settling-horizon unknowns do not retry.
Audit unknowns cannot establish that screening missed nothing. Fresh screens,
completed proof stages and verified puzzles survive Ctrl+C. Existing miners,
probes and verification receipts are unchanged. Use a separate output folder.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { settings: { ...routed.DEFAULTS, goals: [...routed.DEFAULTS.goals], proofStages: [...routed.DEFAULTS.proofStages] } }, seen = new Set();
  const numbers = { 'screen-nodes': 'screenNodes', 'proof-ms': 'proofMs', 'max-moves': 'maxMoves',
    'minimum-gain': 'minimumGain', 'audit-percent': 'auditPercent', 'audit-nodes': 'auditNodes', 'rescue-share': 'rescueShare' };
  let changed = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]?.startsWith('--') ? args[i].slice(2) : '';
    if (!['probe','baseline','out','resume','engine','check','screen-only','stop-after','goals','proof-stages',...Object.keys(numbers)].includes(flag) || seen.has(flag)) throw new Error('Unknown or repeated routing option; see --help.');
    seen.add(flag);
    if (flag === 'check' || flag === 'screen-only') { options[flag === 'check' ? 'check' : 'screenOnly'] = true; continue; }
    const value = args[++i]; if (!value || value.startsWith('--')) throw new Error(`--${flag} needs a value.`);
    if (numbers[flag] || flag === 'stop-after') {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Invalid --${flag}.`);
      if (flag === 'stop-after') options.stopAfter = Number(value);
      else { options.settings[numbers[flag]] = Number(value); changed = true; }
    } else if (flag === 'goals') { options.settings.goals = value.split(','); changed = true; }
    else if (flag === 'proof-stages') {
      if (!/^\d+(?:,\d+)*$/.test(value)) throw new Error('Use comma-separated increasing proof visits.');
      options.settings.proofStages = value.split(',').map(Number); changed = true;
    } else options[flag] = path.resolve(value);
  }
  routed.validateSettings(options.settings);
  if (!options.probe || [options.out, options.resume, options.check].filter(Boolean).length !== 1) throw new Error('Choose --probe and exactly one of --out, --resume or --check.');
  if (options.resume && changed) throw new Error('Resume keeps its original routing settings.');
  if (options.stopAfter !== undefined && (options.stopAfter < 1 || options.stopAfter > 512)) throw new Error('--stop-after must be 1–512.');
  if (options.check && (options.engine || options.screenOnly || options.stopAfter !== undefined)) throw new Error('--check starts no engine, proofs or output.');
  return options;
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), abort = () => controller.abort(); process.on('SIGINT', abort);
  try { return await (dependencies.run || routed.run)({ ...options, out: options.out || options.resume,
    resume: Boolean(options.resume), signal: controller.signal,
    enginePath: options.check ? undefined : dependencies.enginePath || resolveEngine(options.engine), log }, dependencies); }
  finally { process.removeListener('SIGINT', abort); }
}
if (require.main === module) main().catch(error => { console.error('Goal-specific puzzle verification:', error.message); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
