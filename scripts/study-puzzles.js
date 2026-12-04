#!/usr/bin/env node
'use strict';

// A separate entry point keeps the active miner's source fingerprints intact.
const { loadPuzzleSources } = require('./puzzles/sources');
const { resolveEngine } = require('./generate-puzzles');

const HELP = `Compare wider solutions and principal-variation puzzle candidates

  npm.cmd run puzzles:study -- --run SOURCE --baseline FINISHED_MINING --out NEW_DIRECTORY
  npm.cmd run puzzles:study -- --run SOURCE --baseline FINISHED_MINING --out NEW_DIRECTORY --pv
  npm.cmd run puzzles:study -- --run SOURCE --baseline FINISHED_MINING --resume STUDY_DIRECTORY

Repeat --run for each original source. Finish the baseline miner first: a
locked baseline cannot be frozen. Source games and the baseline stay read only;
this command collects no games and preserves the existing miner's code identity.

The default study re-tests the baseline's same sampled roots at 1–5 solver
moves. Cached screening results are reused only with matching engine, source
and budget identities. New PV positions receive their own screening searches.

New-study options:
  --min-moves N        Minimum solver moves, 1–5 (default 1)
  --max-moves N        Maximum solver moves, 1–5 (default 5)
  --proof-nodes N      Node cap per proof; inherit the baseline by default
  --proof-ms N         Time cap per proof; inherit the baseline (normally 15000)
                      Zero disables that proof time cap: a position may take hours
  --limit-roots N      Use only the first N frozen baseline roots
  --pv                Also nominate bounded mating-PV continuations
  --pv-positions N     Separate extra-position cap (default 240)
  --pv-plies N         Maximum continuation length (default 12)
  --pv-per-root N      Maximum descendants per parent (default 2)
  --pv-per-game N      Maximum descendants per source game (default 4)
  --engine PATH       Or FAIRY_STOCKFISH_PATH; Windows uses the bundled engine

PV limits require --pv. The node limit still applies with --proof-ms 0;
native-engine communication timeouts remain enabled. Exact solution,
uniqueness and upgraded-movement relevance checks still apply.

Ctrl+C pauses safely. Resume retains the original study settings, sources,
baseline and engine; omit all new-study options when resuming.
`;

function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { runs: [], settings: { mode: 'roots', minMoves: 1, maxMoves: 5 } };
  const seen = new Set(), changed = new Set();
  const numbers = {
    'min-moves': ['minMoves', 1, 5], 'max-moves': ['maxMoves', 1, 5],
    'proof-nodes': ['proofNodes', 1, 10000000], 'proof-ms': ['proofMs', 0, 600000],
    'limit-roots': ['limitRoots', 1, 1000000], 'pv-positions': ['pvPositions', 1, 10000],
    'pv-plies': ['pvMaxPlies', 1, 32], 'pv-per-root': ['pvPerRoot', 1, 8],
    'pv-per-game': ['pvPerGame', 1, 64],
  };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index], key = flag?.slice(2);
    if (!flag?.startsWith('--') || seen.has(key) && key !== 'run') throw new Error('Invalid or repeated study option; see --help.');
    seen.add(key);
    if (key === 'pv') { options.settings.mode = 'pv'; changed.add(key); continue; }
    if (!['run', 'baseline', 'out', 'resume', 'engine', ...Object.keys(numbers)].includes(key)) throw new Error(`Unknown study option ${flag}.`);
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`);
    if (key === 'run') options.runs.push(value);
    else if (numbers[key]) {
      const [name, minimum, maximum] = numbers[key];
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < minimum || Number(value) > maximum) {
        throw new Error(`${flag} must be ${minimum}–${maximum}.`);
      }
      options.settings[name] = Number(value); changed.add(key);
    } else options[key] = value;
  }
  if (!options.runs.length || !options.baseline || [options.out, options.resume].filter(Boolean).length !== 1) {
    throw new Error('Choose --run, --baseline and exactly one of --out or --resume.');
  }
  if (options.settings.minMoves > options.settings.maxMoves) throw new Error('Minimum solver moves exceed maximum solver moves.');
  if (options.resume && changed.size) throw new Error('Resume retains study settings; omit new-study limits and --pv.');
  if (options.settings.mode !== 'pv' && [...changed].some(key => key.startsWith('pv-'))) throw new Error('PV limits require --pv.');
  if (options.resume) options.settings = {};
  return options;
}

async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const load = dependencies.load || loadPuzzleSources;
  const sources = await Promise.all(options.runs.map(directory => load(directory)));
  const controller = new AbortController(), stop = () => controller.abort();
  const signals = dependencies.signals || process;
  signals.on('SIGINT', stop); signals.on('SIGTERM', stop);
  try {
    const native = dependencies.native || require('../dist/rules-node.cjs'), initialized = new Set();
    const createGame = async (fen, variant) => {
      if (variant === 'chess') return new (require('chess.js').Chess)(fen);
      if (!initialized.has(variant)) { await native.initVariantRules(variant); initialized.add(variant); }
      return new native.VariantGame(fen, variant);
    };
    return await (dependencies.study || require('./puzzles/study').study)({
      sources, baselineDirectory: options.baseline, out: options.out || options.resume,
      resume: Boolean(options.resume), settings: options.settings,
      enginePath: dependencies.enginePath || (dependencies.resolveEngine || resolveEngine)(options.engine),
      createGame, signal: controller.signal, log,
    });
  } finally {
    signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop);
  }
}

if (require.main === module) main().catch(error => { console.error(`Puzzle study: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
