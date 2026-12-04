#!/usr/bin/env node
'use strict';

// Add a filtered adapter rather than editing the mining/study implementations:
// existing runs keep their original analysis fingerprints and can resume.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { loadPuzzleSources } = require('./puzzles/sources');
const { loadBaseline } = require('./puzzles/study-inputs');
const { resolveEngine } = require('./generate-puzzles');
const POLICY = 'mate-only-focus-v1';
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const adapterSha256 = () => sha(fs.readFileSync(__filename));
const HELP = `Recheck selected puzzle positions using mate verification only

  npm.cmd run puzzles:focus -- --run SOURCE --baseline FINISHED_MINING --out NEW_DIRECTORY
  npm.cmd run puzzles:focus -- --run SOURCE --baseline FINISHED_MINING --out NEW_DIRECTORY --subset all --min-moves 1 --max-moves 5
  npm.cmd run puzzles:focus -- --run SOURCE --baseline FINISHED_MINING --resume STUDY_DIRECTORY

The default selects only recorded mate proofs that reached their time cap,
keeps the baseline's move bounds, and allows 60 seconds per proof. It excludes
material proofs. Saved native screening is reused with its original validated
engine, rules and source identities; no new games are collected.

New-run options:
  --subset mate-timeouts|all   Frozen root selection (default mate-timeouts)
  --min-moves N                Minimum solver moves, 1–5; inherit by default
  --max-moves N                Maximum solver moves, 1–5; inherit by default
  --proof-ms N                 Proof time cap, 0–600000; default 60000 for
                               mate-timeouts, baseline value for all
  --proof-nodes N              Inherit the baseline node cap unless supplied
  --limit-roots N              First N matching frozen roots
  --pv                        Also verify separately budgeted mating-PV roots
  --engine PATH               Or FAIRY_STOCKFISH_PATH; Windows uses bundled engine

Zero proof milliseconds enables node-only verification and may take hours on
one position. Native-engine watchdogs remain enabled. Run one verification
experiment at a time for more comparable time-cap results.

Source and baseline directories stay read only. Resume retains the exact
selected root IDs, mate-only goals, limits, adapter, engine and source receipts;
omit all new-run options. Ctrl+C pauses the study safely.
`;

function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { runs: [], subset: 'mate-timeouts', settings: { mode: 'roots' } };
  const seen = new Set(), changed = new Set();
  const numbers = { 'min-moves': ['minMoves', 1, 5], 'max-moves': ['maxMoves', 1, 5],
    'proof-ms': ['proofMs', 0, 600000], 'proof-nodes': ['proofNodes', 1, 10000000],
    'limit-roots': ['limitRoots', 1, 1000000] };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index], key = flag?.slice(2);
    if (!flag?.startsWith('--') || seen.has(key) && key !== 'run') throw new Error('Invalid or repeated focus option; see --help.');
    seen.add(key);
    if (key === 'pv') { options.settings.mode = 'pv'; changed.add(key); continue; }
    if (!['run', 'baseline', 'out', 'resume', 'subset', 'engine', ...Object.keys(numbers)].includes(key)) throw new Error(`Unknown focus option ${flag}.`);
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`);
    if (key === 'run') options.runs.push(value);
    else if (numbers[key]) {
      const [name, minimum, maximum] = numbers[key];
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < minimum || Number(value) > maximum) throw new Error(`${flag} must be ${minimum}–${maximum}.`);
      if (name === 'limitRoots') options.limitRoots = Number(value);
      else options.settings[name] = Number(value);
      changed.add(key);
    } else {
      options[key] = value;
      if (key === 'subset') { if (!['mate-timeouts', 'all'].includes(value)) throw new Error('Choose subset mate-timeouts or all.'); changed.add(key); }
    }
  }
  if (!options.runs.length || !options.baseline || [options.out, options.resume].filter(Boolean).length !== 1) throw new Error('Choose --run, --baseline and exactly one of --out or --resume.');
  if (options.settings.minMoves !== undefined && options.settings.maxMoves !== undefined && options.settings.minMoves > options.settings.maxMoves) throw new Error('Minimum solver moves exceed maximum solver moves.');
  if (options.resume && changed.size) throw new Error('Resume retains its selected roots and settings; omit new-run options.');
  if (options.resume) { delete options.subset; options.settings = {}; }
  return options;
}
function eligibleRoots(baseline, subset) {
  if (!['mate-timeouts', 'all'].includes(subset) || !Array.isArray(baseline?.roots)) throw new Error('Invalid mate-focus root selection.');
  return subset === 'all' ? baseline.roots : baseline.roots.filter(root => root.baselineRow?.proof?.goal === 'mate'
    && root.baselineRow.proof.reason === 'proof-time-limit');
}
function selectionReceipt(baseline, subset, selected, fingerprint = adapterSha256()) {
  return { policy: POLICY, subset, selectedRootIds: selected.map(root => root.id),
    originalBaselineHash: baseline.baselineHash, adapterSha256: fingerprint };
}
function readOwner(directory) {
  const root = path.resolve(directory), file = path.join(root, 'mining.json');
  for (const [selected, directory] of [[root, true], [file, false]]) {
    const stat = fs.lstatSync(selected);
    if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Use an ordinary focused-study directory and owner file.');
  }
  if (fs.statSync(file).size > 64 * 1024 * 1024) throw new Error('Focused-study owner is too large.');
  const owner = JSON.parse(fs.readFileSync(file, 'utf8')), { hash, ...body } = owner;
  if (owner.schemaVersion !== 1 || hash !== sha(body) || owner.identity?.format !== 'levelup-puzzle-mining-v3') throw new Error('Focused-study ownership changed.');
  return owner;
}
function resumeSelection(baseline, owner, fingerprint = adapterSha256()) {
  const receipt = owner.settings?.focus;
  if (!receipt || receipt.policy !== POLICY || receipt.adapterSha256 !== fingerprint
    || receipt.originalBaselineHash !== baseline.baselineHash || !Array.isArray(receipt.selectedRootIds)
    || !receipt.selectedRootIds.length || !isDeepStrictEqual(owner.settings.goals, ['mate'])
    || owner.settings.limitRoots !== 0 || !['roots', 'pv'].includes(owner.settings.mode)) throw new Error('Focused-study selection or adapter changed.');
  const eligible = eligibleRoots(baseline, receipt.subset), selected = eligible.slice(0, receipt.selectedRootIds.length);
  const expected = selectionReceipt(baseline, receipt.subset, selected, fingerprint);
  if (!isDeepStrictEqual(receipt, expected)) throw new Error('Focused-study selected roots differ from the frozen baseline.');
  if (owner.identity.baselineHash !== sha(receipt)) throw new Error('Focused-study selection identity changed.');
  return { selected, receipt };
}

async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const sources = await Promise.all(options.runs.map(directory => (dependencies.load || loadPuzzleSources)(directory)));
  const enginePath = dependencies.enginePath || (dependencies.resolveEngine || resolveEngine)(options.engine);
  const controller = new AbortController(), stop = () => controller.abort(), signals = dependencies.signals || process;
  signals.on('SIGINT', stop); signals.on('SIGTERM', stop);
  try {
    const baseline = await (dependencies.loadBaseline || loadBaseline)({ directory: options.baseline, sources, enginePath });
    let selected, receipt, settings;
    if (options.resume) {
      ({ selected, receipt } = resumeSelection(baseline, readOwner(options.resume))); settings = {};
    } else {
      const eligible = eligibleRoots(baseline, options.subset);
      selected = options.limitRoots ? eligible.slice(0, options.limitRoots) : eligible;
      if (!selected.length) throw new Error('No frozen roots match this mate-only selection; no study was started.');
      receipt = selectionReceipt(baseline, options.subset, selected);
      settings = { ...options.settings, goals: ['mate'],
        minMoves: options.settings.minMoves ?? baseline.owner.settings.minMoves,
        maxMoves: options.settings.maxMoves ?? baseline.owner.settings.maxMoves,
        proofMs: options.settings.proofMs ?? (options.subset === 'mate-timeouts' ? 60000 : baseline.owner.settings.proofMs),
        focus: receipt, limitRoots: 0 };
      if (settings.minMoves > settings.maxMoves) throw new Error('Minimum solver moves exceed maximum solver moves.');
    }
    const filtered = { ...baseline, roots: selected, baselineHash: sha(receipt) };
    const native = dependencies.native || require('../dist/rules-node.cjs'), initialized = new Set();
    const createGame = async (fen, variant) => {
      if (variant === 'chess') return new (require('chess.js').Chess)(fen);
      if (!initialized.has(variant)) { await native.initVariantRules(variant); initialized.add(variant); }
      return new native.VariantGame(fen, variant);
    };
    log(`Mate-only focus: ${selected.length} frozen roots (${receipt.subset}); material proof branches are disabled.`);
    return await (dependencies.study || require('./puzzles/study').study)({
      sources, baselineDirectory: options.baseline, out: options.out || options.resume, resume: Boolean(options.resume),
      settings, enginePath, createGame, signal: controller.signal, log,
      baselineLoader: async () => { baseline.verify(); return filtered; },
    });
  } finally {
    signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop);
  }
}
if (require.main === module) main().catch(error => { console.error(`Mate focus: ${error.message}`); process.exitCode = 1; });
module.exports = { POLICY, HELP, sha, adapterSha256, parseArgs, eligibleRoots, selectionReceipt, readOwner, resumeSelection, main };
