#!/usr/bin/env node
'use strict';

// A separate entry point keeps every published miner/study fingerprint intact.
// New ownership receipts include this adapter and the selected mate verifier.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const miner = require('./puzzles/mining');
const miningCommand = require('./mine-puzzles');
const studyCommand = require('./study-puzzles');
const LEGACY_FILES = Object.freeze([...miner.ANALYSIS_FILES]);
const EXTRA_FILES = Object.freeze(['scripts/selected-puzzle-verifier.js', 'scripts/puzzles/mate-proof-optimized.js']);
const SELECTED_FILES = Object.freeze([...LEGACY_FILES, ...EXTRA_FILES]);
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
let running = false;

const HELP = `Mine or study puzzles with the selected bounded mate verifier

  npm.cmd run puzzles:mine-fast -- --run SOURCE --out NEW_DIRECTORY
  npm.cmd run puzzles:study-fast -- --run SOURCE --baseline FINISHED_MINING --out NEW_DIRECTORY --pv

These commands retain the original CLI options, but use the bounded AND/OR
existence/uniqueness verifier for mates and mate relevance checks. Material
proofs keep their original verifier and may dominate the running time.

The mine command requires a positive --proof-ms cap, just like puzzles:mine.
Node-only --proof-ms 0 is available in the study command. All node limits and
native-engine watchdogs still apply. Budget exhaustion stays unproven.

Use these same fast commands to resume their own outputs. Original commands
still resume original runs; they reject the extra verifier fingerprints.
Study accepts an inactive original or fast v2 mining baseline only when its
recorded source, engine and implementation receipts still match exactly.
`;

async function withAnalysisFiles(files, operation) {
  const previous = [...miner.ANALYSIS_FILES];
  miner.ANALYSIS_FILES.splice(0, miner.ANALYSIS_FILES.length, ...files);
  try { return await operation(); }
  finally { miner.ANALYSIS_FILES.splice(0, miner.ANALYSIS_FILES.length, ...previous); }
}
function baselineAnalysisFiles(owner) {
  const actual = owner?.identity?.analysis;
  if (owner?.identity?.format !== 'levelup-puzzle-mining-v2' || !Array.isArray(actual)
    || new Set(actual.map(row => row?.file)).size !== actual.length) throw new Error('Use an original or fast recorded-root v2 mining baseline.');
  const names = actual.map(row => row.file);
  for (const allowed of [LEGACY_FILES, SELECTED_FILES]) {
    if (names.length === allowed.length && allowed.every(file => names.includes(file))) return allowed;
  }
  throw new Error('The baseline has an unsupported verifier receipt; use its matching command and build.');
}
function readBaselineOwner(directory) {
  const root = path.resolve(directory), file = path.join(root, 'mining.json');
  for (const [selected, isDirectory] of [[root, true], [file, false]]) {
    const stat = fs.lstatSync(selected);
    if (stat.isSymbolicLink() || !(isDirectory ? stat.isDirectory() : stat.isFile())) throw new Error('Use an ordinary baseline directory and owner file.');
    if (!isDirectory && stat.size > 64 * 1024 * 1024) throw new Error('The baseline owner is too large.');
  }
  const owner = JSON.parse(fs.readFileSync(file, 'utf8')), { hash, ...body } = owner;
  if (owner.schemaVersion !== 1 || hash !== sha(body)) throw new Error('Baseline mining ownership changed.');
  return owner;
}
async function loadSelectedBaseline(request, dependencies = {}) {
  const owner = (dependencies.readOwner || readBaselineOwner)(request.directory);
  const files = baselineAnalysisFiles(owner);
  // The original loader validates every expected file hash, WASM receipt,
  // source, native engine, candidate and sampling record under this allowlist.
  return withAnalysisFiles(files, () => (dependencies.loadBaseline || require('./puzzles/study-inputs').loadBaseline)(request));
}
function selectedProofs(dependencies = {}) {
  const mateProof = dependencies.mateProof || require('./puzzles/mate-proof-optimized').proveMateOptimized;
  const materialProof = dependencies.materialProof || require('./puzzles/material-proof').proveMaterial;
  const classify = dependencies.classify || require('./puzzles/variant-relevance').classifyVariantRelevance;
  return { mateProof, materialProof,
    classify: options => classify(options.puzzle?.goal?.type === 'mate' ? { ...options, proveGoal: mateProof } : options) };
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const [mode, ...forwarded] = args, log = dependencies.log || console.log;
  if (args.length === 1 && ['--help', '-h'].includes(mode)) { log(HELP); return { help: true }; }
  if (!['mine', 'study'].includes(mode)) throw new Error('Choose mine or study; see --help.');
  const command = mode === 'mine' ? miningCommand : studyCommand;
  const options = command.parseArgs(forwarded);
  if (options.help) { log(`${HELP}\n${command.HELP}`); return { help: true }; }
  if (running) throw new Error('Run one selected-verifier command per process.');
  running = true;
  try {
    const proofs = selectedProofs(dependencies);
    if (!options.check) log('Selected mate verifier: bounded AND/OR existence and strict uniqueness; material verification is unchanged.');
    if (mode === 'mine') {
      return await command.main(forwarded, { ...dependencies, mine: request => withAnalysisFiles(SELECTED_FILES,
        () => (dependencies.mine || miner.mine)({ ...request, ...proofs })) });
    }
    return await command.main(forwarded, { ...dependencies, study: async request => {
      const baseline = await loadSelectedBaseline({ directory: request.baselineDirectory, sources: request.sources, enginePath: request.enginePath }, dependencies);
      return withAnalysisFiles(SELECTED_FILES, () => (dependencies.study || require('./puzzles/study').study)({
        ...request, ...proofs, baselineLoader: async () => { baseline.verify(); return baseline; },
      }));
    } });
  } finally { running = false; }
}
if (require.main === module) main().catch(error => { console.error(`Selected puzzle verifier: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, LEGACY_FILES, EXTRA_FILES, SELECTED_FILES, sha, withAnalysisFiles,
  baselineAnalysisFiles, readBaselineOwner, loadSelectedBaseline, selectedProofs, main };
