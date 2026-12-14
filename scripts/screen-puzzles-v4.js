#!/usr/bin/env node
'use strict';

// New material score-order policy. Older benchmark runs retain their original
// implementation inventories and resume through their original entrypoints.
const fs = require('node:fs');
const path = require('node:path');
const base = require('./screen-puzzles');
const previous = require('./screen-puzzles-v3');
const ROOT = path.resolve(__dirname, '..');
const POLICY = 'mate-displayed-defense-v3-material-mixed-score-v4';
const HELP = `Practical material-puzzle screening with mixed score ordering

  npm.cmd run puzzles:screen:v4 -- --input puzzle-results/lichess-600/lichess-600.json --goal material --out puzzle-results/mixed-score-material --limit 25
  npm.cmd run puzzles:screen:v4 -- --resume puzzle-results/mixed-score-material

When the top solver line has a centipawn score and the runner-up loses by
mate, the top move can pass the sampled move-choice screen without assigning
an invented centipawn gap. The usual material-gain and bounded tactical audit
must still pass before the candidate is engine-supported. The bounded audit
also checks exact mate in one before treating a recapture as safe. Other mixed mate
scores remain withheld. Mate-puzzle screening retains the v3 policy.

Use a NEW output folder. Existing runs resume with their original command.
The input, engine binary, code identity and budgets remain pinned. This is
practical engine evidence, not an all-defense proof or a playable pack.
The original --nodes, --depth, --limit, --engine and --check options apply.
`;

function implementations() {
  const original = previous.implementations();
  const files = ['scripts/screen-puzzles-v4.js', 'scripts/puzzles/practical/material-screen-v4.js'];
  return { ...original, policy: POLICY, files: [...original.files, ...files.map(file => ({
    file, sha256LF: base.sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')),
  }))] };
}

function dependencies(extra) {
  return {
    traceMate: require('./puzzles/practical/mate-screen-v3').traceMate,
    verifyMaterial: require('./puzzles/practical/material-screen-v4').verifyPracticalMaterial,
    implementations,
    ...extra,
  };
}

function run(options, extra = {}) { return base.run(options, dependencies(extra)); }
function main(args = process.argv.slice(2), extra = {}) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    (extra.log || console.log)(HELP);
    return Promise.resolve({ help: true });
  }
  return base.main(args, dependencies(extra));
}

if (require.main === module) main().catch(error => {
  console.error('Mixed-score practical screening:', error.message);
  process.exitCode = 1;
});

module.exports = { POLICY, HELP, implementations, run, main };
