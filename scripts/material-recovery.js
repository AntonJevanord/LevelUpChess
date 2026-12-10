#!/usr/bin/env node
'use strict';
const path = require('node:path');
const campaign = require('./puzzles/material-recovery-run');
const HELP = `Material recovery experiment: seven saved positions

  npm.cmd run puzzles:material:recover -- --check
  npm.cmd run puzzles:material:recover -- --out puzzle-results/material-recovery-controls
  npm.cmd run puzzles:material:recover -- --resume puzzle-results/material-recovery-controls

Reuses the seven audited native screens; no new games or engine analysis.
The separate verifier permits non-capturing solver recoveries and checks
opposing captures, promotions, checks and immediate terminal defenses.
Positive strategy certificates are independently replayed. Existing miners,
archived runs and browser puzzle formats remain unchanged.

  --proof-nodes N   Visits per question (default 10000; maximum 1000000)
  --proof-ms N      Optional watchdog ms (default 0: no proof clock)
  --only IDS        Comma-separated case IDs; fixed on resume
  --stop-after N    Pause after N new saved stage decisions, including skips

Cases: archived-positive, authored-01 through authored-06.
The last four ask for two solver moves. Minimum length is not audited.
New certificates are research evidence, not a browser puzzle pack.
Ctrl+C preserves completed stages. Resume never retries completed caps;
use a new --out directory when changing the budget or case selection.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = {}, seen = new Set();
  const numbers = { 'proof-nodes': 'proofNodes', 'proof-ms': 'proofMs', 'stop-after': 'stopAfter' };
  for (let i = 0; i < args.length; i++) {
    const key = args[i]?.startsWith('--') ? args[i].slice(2) : '';
    if (!['out', 'resume', 'check', 'only', ...Object.keys(numbers)].includes(key) || seen.has(key)) throw new Error('Unknown or repeated recovery option; see --help.');
    seen.add(key);
    if (key === 'check') { options.check = true; continue; }
    const value = args[++i]; if (!value || value.startsWith('--')) throw new Error(`--${key} needs a value.`);
    if (numbers[key]) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Invalid --${key}.`);
      options[numbers[key]] = Number(value);
    } else if (key === 'only') {
      const ids = value.split(',');
      if (!ids.length || ids.some(id => !/^[a-z0-9-]+$/.test(id)) || new Set(ids).size !== ids.length) throw new Error('Use distinct comma-separated case IDs.');
      options.only = ids;
    } else options[key] = path.resolve(value);
  }
  if ([options.out, options.resume, options.check].filter(Boolean).length !== 1) throw new Error('Choose exactly one of --out, --resume or --check.');
  if (options.resume && ['proofNodes', 'proofMs', 'only'].some(key => Object.hasOwn(options, key))) throw new Error('Resume retains the original limits and case selection.');
  if (options.check && ['proofNodes', 'proofMs', 'stopAfter', 'only'].some(key => Object.hasOwn(options, key))) throw new Error('--check validates the complete source set only.');
  if (options.proofNodes !== undefined && (options.proofNodes < 1 || options.proofNodes > 1000000)
    || options.proofMs !== undefined && (options.proofMs < 0 || options.proofMs > 3600000)
    || options.stopAfter !== undefined && options.stopAfter < 1) throw new Error('Choose valid recovery budgets; see --help.');
  return options;
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), stop = () => controller.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try { return await (dependencies.run || campaign.run)({ ...options, signal: controller.signal, log }, dependencies); }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
if (require.main === module) main().catch(error => { console.error('Material recovery:', error.message); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
