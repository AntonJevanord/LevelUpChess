#!/usr/bin/env node
'use strict';

// A new owned policy. Keep v1/v2 commands and their source fingerprints intact.
const fs = require('node:fs');
const path = require('node:path');
const base = require('./screen-puzzles');
const previous = require('./screen-puzzles-v2');
const ROOT = path.resolve(__dirname, '..');
const POLICY = 'mate-displayed-defense-v3-material-settling-v3';
const HELP = `Practical puzzle screening with a bounded displayed-defense fallback

  npm.cmd run puzzles:screen:v3 -- --input puzzle-results/lichess-600/lichess-600.json --goal mate --out puzzle-results/defender-fallback-mate --limit 25
  npm.cmd run puzzles:screen:v3 -- --resume puzzle-results/defender-fallback-mate

When a selected defensive continuation spoils an otherwise supported mate
line, inspect up to two ranked defenses from one fresh MultiPV search. A
replacement must retain the same mate distance and have a valid displayed
continuation. This is a sampled training line, not an all-defense mate
certificate.

Use a NEW output folder. Older runs need their original command and pinned
source bytes to resume.
The source, engine binary, input and budgets remain pinned to the run.
The original --nodes, --depth, --limit, --engine and --check options apply.
`;

function implementations() {
  const original = previous.implementations();
  const files = ['scripts/screen-puzzles-v3.js', 'scripts/puzzles/practical/mate-screen-v3.js'];
  return { ...original, policy: POLICY, files: [...original.files, ...files.map(file => ({
    file, sha256LF: base.sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')),
  }))] };
}

function dependencies(extra) {
  return {
    traceMate: require('./puzzles/practical/mate-screen-v3').traceMate,
    verifyMaterial: require('./puzzles/practical/material-screen-v3').verifyPracticalMaterial,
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
  console.error('Displayed-defense practical screening:', error.message);
  process.exitCode = 1;
});

module.exports = { POLICY, HELP, implementations, run, main };
