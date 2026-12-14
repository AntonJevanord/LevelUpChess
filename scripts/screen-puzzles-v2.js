#!/usr/bin/env node
'use strict';

// Reuse the durable benchmark container, with a separately pinned policy.
// Existing v1 outputs continue to use their original entrypoint and hashes.
const fs = require('node:fs'), path = require('node:path');
const base = require('./screen-puzzles');
const ROOT = path.resolve(__dirname, '..');
const POLICY = 'mate-finishers-v2-material-settling-v3';
const HELP = `Practical puzzle screening, revised policy

  npm.cmd run puzzles:screen:v2 -- --input puzzle-results/lichess-600/lichess-600.json --goal mate --out puzzle-results/finishers-mate
  npm.cmd run puzzles:screen:v2 -- --input puzzle-results/lichess-600/lichess-600.json --goal material --out puzzle-results/settling-material --limit 25
  npm.cmd run puzzles:screen:v2 -- --resume puzzle-results/settling-material

Accept every exact immediate mating finisher, including mate-in-one roots.
Earlier solver choices still need unique engine support. Material settling
extends forced check evasions within explicit bounds and stops at a settled
gain. These remain practical candidates, not exhaustive proofs.

Use NEW output folders. Resume old runs with puzzles:screen; resume these
runs with puzzles:screen:v2. Input, binary, source and policy are pinned.
The original --nodes, --depth, --limit, --engine and --check options apply.
`;
function implementations() {
  const original = base.implementations();
  const files = ['scripts/screen-puzzles-v2.js', 'scripts/puzzles/practical/mate-screen-v2.js',
    'scripts/puzzles/practical/material-screen-v3.js'];
  return { ...original, policy: POLICY, files: [...original.files, ...files.map(file => ({ file,
    sha256LF: base.sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) }))] };
}
function dependencies(extra) {
  return { traceMate: require('./puzzles/practical/mate-screen-v2').traceMate,
    verifyMaterial: require('./puzzles/practical/material-screen-v3').verifyPracticalMaterial,
    implementations, ...extra };
}
function run(options, extra = {}) { return base.run(options, dependencies(extra)); }
function main(args = process.argv.slice(2), extra = {}) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    (extra.log || console.log)(HELP); return Promise.resolve({ help: true });
  }
  return base.main(args, dependencies(extra));
}
if (require.main === module) main().catch(error => { console.error('Revised practical screening:', error.message); process.exitCode = 1; });
module.exports = { POLICY, HELP, implementations, run, main };
