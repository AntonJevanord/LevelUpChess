#!/usr/bin/env node
'use strict';

// Keep the published strict verifiers untouched. This policy has its own
// adapter, proof, display-metadata validation and immutable run receipts.
const miner = require('./puzzles/mining');
const selected = require('./selected-puzzle-verifier');
const miningCommand = require('./mine-puzzles');
const studyCommand = require('./study-puzzles');
const LEGACY_FILES = selected.LEGACY_FILES;
const STRICT_FILES = selected.SELECTED_FILES;
const EXTRA_FILES = Object.freeze(['scripts/line-puzzle-verifier.js', 'scripts/puzzles/mate-proof-line.js', 'src/puzzle-played-line.js']);
const LINE_FILES = Object.freeze([...STRICT_FILES, ...EXTRA_FILES]);
let running = false;
const HELP = `Mine or study puzzles with uniqueness along the displayed solution

  npm.cmd run puzzles:mine-line -- --run SOURCE --out NEW_DIRECTORY
  npm.cmd run puzzles:study-line -- --run SOURCE --baseline FINISHED_MINING --out NEW_DIRECTORY --pv

The selected displayed line has one winning solver move at each solver turn.
Every legal defensive reply is still proved losing within the mate bound;
alternative winning solver moves may exist after defenses outside that line.
Material proofs and material relevance checks keep their original verifier.

All original CLI options apply. Mining needs a positive --proof-ms cap;
studies accept --proof-ms 0 for node-only mode. Caps remain unproven.

Use fresh outputs for this policy. Resume only with these same line commands;
original and strict-fast commands reject the new implementation fingerprints.
Studies accept inactive original, strict-fast or line v2 mining baselines
only with matching source, engine, implementation and WASM receipts.
`;
function baselineAnalysisFiles(owner) {
  const files = owner?.identity?.analysis;
  if (owner?.identity?.format !== 'levelup-puzzle-mining-v2' || !Array.isArray(files)
    || new Set(files.map(row => row?.file)).size !== files.length) throw new Error('Use an original, strict-fast or line recorded-root v2 mining baseline.');
  const names = files.map(row => row.file);
  for (const allowed of [LEGACY_FILES, STRICT_FILES, LINE_FILES]) {
    if (names.length === allowed.length && allowed.every(file => names.includes(file))) return allowed;
  }
  throw new Error('The baseline has an unsupported mate-policy receipt; use its matching command and build.');
}
async function loadLineBaseline(request, dependencies = {}) {
  const owner = (dependencies.readOwner || selected.readBaselineOwner)(request.directory);
  return selected.withAnalysisFiles(baselineAnalysisFiles(owner),
    () => (dependencies.loadBaseline || require('./puzzles/study-inputs').loadBaseline)(request));
}
function lineProofs(dependencies = {}) {
  const mateProof = dependencies.mateProof || require('./puzzles/mate-proof-line').proveMateLine;
  const materialProof = dependencies.materialProof || require('./puzzles/material-proof').proveMaterial;
  const classify = dependencies.classify || require('./puzzles/variant-relevance').classifyVariantRelevance;
  const validate = dependencies.validate || require('../src/puzzle-data').validatePuzzlePack;
  const validatePlayedLine = dependencies.validatePlayedLine || require('../src/puzzle-played-line').validatePlayedLine;
  return { mateProof, materialProof,
    classify: options => classify(options.puzzle?.goal?.type === 'mate' ? { ...options, proveGoal: mateProof } : options),
    validate: value => {
      const pack = validate(value);
      for (const puzzle of pack.puzzles) validatePlayedLine(puzzle);
      return pack;
    } };
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const [mode, ...forwarded] = args, log = dependencies.log || console.log;
  if (args.length === 1 && ['--help', '-h'].includes(mode)) { log(HELP); return { help: true }; }
  if (!['mine', 'study'].includes(mode)) throw new Error('Choose mine or study; see --help.');
  const command = mode === 'mine' ? miningCommand : studyCommand, options = command.parseArgs(forwarded);
  if (options.help) { log(`${HELP}\n${command.HELP}`); return { help: true }; }
  if (running) throw new Error('Run one line-policy command per process.');
  running = true;
  try {
    const proofs = lineProofs(dependencies);
    if (!options.check) log('Mate policy: unique moves along the displayed solution; all legal defenses remain verified. Material verification is unchanged.');
    if (mode === 'mine') return await command.main(forwarded, { ...dependencies,
      mine: request => selected.withAnalysisFiles(LINE_FILES, () => (dependencies.mine || miner.mine)({ ...request, ...proofs })) });
    return await command.main(forwarded, { ...dependencies, study: async request => {
      const baseline = await loadLineBaseline({ directory: request.baselineDirectory, sources: request.sources, enginePath: request.enginePath }, dependencies);
      return selected.withAnalysisFiles(LINE_FILES, () => (dependencies.study || require('./puzzles/study').study)({
        ...request, ...proofs, baselineLoader: async () => { baseline.verify(); return baseline; },
      }));
    } });
  } finally { running = false; }
}
if (require.main === module) main().catch(error => { console.error(`Displayed-line puzzle verifier: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, LEGACY_FILES, STRICT_FILES, EXTRA_FILES, LINE_FILES, baselineAnalysisFiles, loadLineBaseline, lineProofs, main };
