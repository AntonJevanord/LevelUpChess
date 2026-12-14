#!/usr/bin/env node
'use strict';

// Length-aware Lichess benchmark owner. The older three-move commands and
// their saved run identities stay intact.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { Chess } = require('chess.js');
const { acquireLock } = require('./balance/storage');
const { renameWithRetrySync } = require('./balance/files');
const previous = require('./screen-puzzles-v4');
const ROOT = path.resolve(__dirname, '..');
const FORMAT = 'levelup-practical-long-benchmark-v1';
const POLICY = 'mate-displayed-defense-v3-material-mixed-score-v4-length-aware-v1';
const DEFAULTS = Object.freeze({ nodes: 250000, depth: 20, minGapCp: 200,
  minimumGain: 200, capturePlies: 2, captureNodeLimit: 3000 });
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const HELP = `Length-aware practical Lichess puzzle benchmark

  npm.cmd run puzzles:screen:long -- --input puzzle-results/lichess-2400/puzzles.json --goal mate --check
  npm.cmd run puzzles:screen:long -- --input puzzle-results/lichess-2400/puzzles.json --goal mate --category mate_4 --out puzzle-results/long-mate-4 --limit 25
  npm.cmd run puzzles:screen:long -- --resume puzzle-results/long-mate-4

  --nodes N    Per-search budget, default 250000 (maximum 100000000)
  --depth N    Per-search maximum depth, default 20 (maximum 64)
  --category G Select one category, mate_1..9 or material_1..9
  --limit N    Pause after N newly completed positions; resumable
  --engine P   Engine path, or FAIRY_STOCKFISH_PATH; binary is fingerprinted

Each puzzle's category sets its solver-move limit. Search depth and nodes are
finite independent ceilings; --depth 20 allows the mate-in-nine horizon but
the node ceiling may stop a search earlier. Supplied answers are compared only
after screening. This preserves raw engine receipts and produces practical
candidates, not all-defense proofs or a browser pack. Resume retains selection,
code, input, engine and budgets. Older runs use their original commands.
`;

function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { ...DEFAULTS }, seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!['--input', '--out', '--resume', '--goal', '--category', '--nodes', '--depth', '--limit', '--engine', '--check'].includes(key)
      || seen.has(key)) throw new Error('Unknown or repeated screening option; see --help.');
    seen.add(key); if (key === '--check') { options.check = true; continue; }
    const value = args[++i]; if (!value || value.startsWith('--')) throw new Error(`${key} needs a value.`);
    const name = key.slice(2);
    if (['nodes', 'depth', 'limit'].includes(name)) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Invalid ${key}.`);
      options[name] = Number(value);
    } else options[name] = ['input', 'out', 'resume', 'engine'].includes(name) ? path.resolve(value) : value;
  }
  if ([options.out, options.resume, options.check].filter(Boolean).length !== 1) throw new Error('Choose one of --out, --resume or --check.');
  if (options.resume) {
    if (['--input', '--goal', '--category', '--nodes', '--depth'].some(key => seen.has(key))) throw new Error('Resume retains the original input, goal, category and budgets.');
  } else if (!options.input || !['mate', 'material'].includes(options.goal)) throw new Error('Choose --input and --goal mate or material.');
  if (options.category && (!/^(?:mate|material)_[1-9]$/.test(options.category)
    || !options.resume && !options.category.startsWith(options.goal + '_'))) throw new Error('Choose a category within the selected goal, lengths 1–9.');
  if (options.nodes < 1 || options.nodes > 100000000 || options.depth < 1 || options.depth > 64 || options.limit !== undefined && options.limit < 1) throw new Error('Invalid screening budget.');
  if (options.check && ['--nodes', '--depth', '--limit', '--engine'].some(key => seen.has(key))) throw new Error('--check validates input only; omit engine and budgets.');
  return options;
}

function validateInput(bytes) {
  const dataset = JSON.parse(bytes.toString('utf8'));
  if (dataset.format !== 'levelup-lichess-benchmark-001' || !Array.isArray(dataset.puzzles) || !dataset.puzzles.length || dataset.puzzles.length > 1000000) throw new Error('Select a Lichess benchmark JSON dataset.');
  const ids = new Set();
  for (const p of dataset.puzzles) {
    if (typeof p.id !== 'string' || !p.id || p.id.length > 128 || ids.has(p.id) || !/^(?:mate|material)_[1-9]$/.test(p.category)
      || typeof p.fen !== 'string' || !p.fen.trim() || p.fen.length > 512 || /[\r\n\0]/.test(p.fen)
      || !['w', 'b'].includes(p.solverColor) || !Array.isArray(p.solution)
      || p.solution.length !== 2 * Number(p.category.at(-1)) - 1 || p.solution.some(m => !MOVE.test(m))
      || p.solverMoves !== undefined && p.solverMoves !== Number(p.category.at(-1))) throw new Error('Invalid or duplicated benchmark puzzle.');
    const game = new Chess(p.fen);
    if (game.turn() !== p.solverColor || game.isGameOver()) throw new Error('Benchmark root must be a nonterminal solver turn.');
    const initialBalance = materialBalance(p.fen, p.solverColor);
    for (const [index, move] of p.solution.entries()) {
      if (game.isGameOver()) throw new Error(`Benchmark solution continues after a terminal position: ${p.id}.`);
      let played;
      try { played = game.move({ from: move.slice(0, 2), to: move.slice(2, 4),
        ...(move[4] ? { promotion: move[4] } : {}) }); } catch { /* illegal source move */ }
      if (!played) throw new Error(`Illegal benchmark solution move ${index + 1}: ${p.id}.`);
    }
    if (p.category.startsWith('mate_') && !game.isCheckmate()) {
      throw new Error(`Mate benchmark solution does not end in checkmate: ${p.id}.`);
    }
    if (p.category.startsWith('material_') && (game.isCheckmate()
      || materialBalance(game.fen(), p.solverColor) - initialBalance < 200)) {
      throw new Error(`Material benchmark solution does not establish the stated goal: ${p.id}.`);
    }
    ids.add(p.id);
  }
  return dataset;
}
function makeRules() {
  return { createBoard(fen) {
    const game = new Chess(fen);
    // A one-ply scan repeatedly returns to its root through undo. Retain a
    // few complete-position inventories so each SAN lookup does not generate
    // every legal move again. Clocks, rights and EP are all part of the key.
    const cache = new Map();
    function legal() {
      const key = game.fen();
      if (cache.has(key)) { const hit = cache.get(key); cache.delete(key); cache.set(key, hit); return hit; }
      const rows = game.moves({ verbose: true }).map(m => [m.from + m.to + (m.promotion || ''), m.san]);
      const value = { moves: Object.freeze(rows.map(row => row[0])), notation: new Map(rows) };
      cache.set(key, value);
      while (cache.size > 8) cache.delete(cache.keys().next().value);
      return value;
    }
    return { fen: () => game.fen(), turn: () => game.turn(), isCheck: () => game.isCheck(),
      moves: () => [...legal().moves],
      san: move => legal().notation.get(move),
      push(move) { try { return Boolean(game.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) })); } catch { return false; } },
      undo: () => game.undo(),
      outcome: () => game.isGameOver() ? { reason: game.isCheckmate() ? 'checkmate' : 'draw',
        result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
      dispose() { cache.clear(); } };
  } };
}
function materialBalance(fen, color) {
  const values = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };
  const balance = [...fen.split(' ')[0]].reduce((total, piece) => total + (values[piece.toLowerCase()] || 0) * (piece === piece.toUpperCase() ? 1 : -1), 0);
  return color === 'w' ? balance : -balance;
}
function implementations() {
  const original = previous.implementations();
  const file = 'scripts/screen-puzzles-long.js';
  return { ...original, policy: POLICY, files: [...original.files, {
    file, sha256LF: sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')),
  }] };
}
function assertOutput(selected, sourceFile, resume) {
  if (typeof selected !== 'string' || !selected) throw new Error('Choose a screening output directory.');
  let at = path.resolve(selected); while (!fs.existsSync(at)) at = path.dirname(at);
  const out = path.join(fs.realpathSync(at), path.relative(at, path.resolve(selected)));
  const inside = (parent, child) => { const p = path.relative(parent, child); return !p || !path.isAbsolute(p) && p !== '..' && !p.startsWith('..' + path.sep); };
  if (sourceFile && (inside(path.dirname(fs.realpathSync(sourceFile)), out) || inside(out, path.dirname(fs.realpathSync(sourceFile))))) throw new Error('Keep screening output separate from its source directory.');
  for (const part of ['experiments/puzzles', 'experiments/balance/results']) {
    const root = fs.realpathSync(path.join(ROOT, part)); if (inside(root, out) || inside(out, root)) throw new Error('Keep screening output outside archived evidence.');
  }
  const owners = ['screening.json', 'screen.json', 'run.json', 'collection.json', 'campaign.json', 'mining.json', 'recovery.json', 'route.json', 'probe.json', 'wide.json', 'focus.json', 'controls.json', 'study.json'];
  for (let ancestor = fs.realpathSync(at);; ancestor = path.dirname(ancestor)) {
    if (owners.some(file => fs.existsSync(path.join(ancestor, file))) && !(resume && ancestor === out && fs.existsSync(path.join(out, 'screening.json')))) throw new Error('Keep screening output outside every other owned run.');
    if (path.dirname(ancestor) === ancestor) break;
  }
  if (!fs.existsSync(out)) { if (resume) throw new Error('Screening output does not exist.'); return out; }
  const stat = fs.lstatSync(path.resolve(selected));
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Use an ordinary screening directory.');
  const names = fs.readdirSync(out); if (!resume && names.length) throw new Error('Choose a new/empty screening output.');
  for (const name of names) {
    const stat = fs.lstatSync(path.join(out, name));
    if (!/^(?:screening\.json|inputs\.json|results\.jsonl|report\.(?:json|md)|\.practical-screen\.lock(?:\.reclaim)?|interrupted-tail\.[a-f0-9]{64}\.txt|\.(?:report\.(?:json|md))\.[a-f0-9-]+\.tmp)$/.test(name)
      || !stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error('Foreign or linked screening output.');
  }
  return out;
}
function writeAtomic(out, name, value) {
  const temp = path.join(out, `.${name}.${randomUUID()}.tmp`), target = path.join(out, name);
  const fd = fs.openSync(temp, 'wx', 0o600);
  try { fs.writeFileSync(fd, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  renameWithRetrySync(temp, target);
  syncDirectory(out);
}
function syncDirectory(directory) {
  let fd;
  try { fd = fs.openSync(directory, 'r'); fs.fsyncSync(fd); }
  catch (error) { if (!['EINVAL', 'EISDIR', 'EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
function writeNew(out, name, bytes) {
  const fd = fs.openSync(path.join(out, name), 'wx', 0o600);
  try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  syncDirectory(out);
}
function readRows(out, owner, selected) {
  const file = path.join(out, 'results.jsonl'); if (!fs.existsSync(file)) return [];
  const bytes = fs.readFileSync(file), end = bytes.lastIndexOf(10) + 1;
  const rows = bytes.subarray(0, end).toString('utf8').split('\n').filter(Boolean).map(JSON.parse);
  const validate = (row, index) => {
    const { hash, ...body } = row;
    if (hash !== sha(body) || row.ownerHash !== owner.hash || row.id !== selected[index]?.id || row.category !== selected[index].category
      || row.declaredSolverMoves !== Number(selected[index].category.at(-1))
      || row.fen !== selected[index].fen || row.solverColor !== selected[index].solverColor
      || !isDeepStrictEqual(row.expectedSolution, selected[index].solution)
      || typeof row.status !== 'string' || row.status !== row.result?.status || !Array.isArray(row.searches)
      || row.engineSearches !== row.searches.length
      || ['engineSearches', 'exactMateFinishes', 'captureFinishes', 'preflightVisits', 'elapsedMs']
        .some(key => !Number.isFinite(row[key]) || row[key] < 0)) throw new Error('Screening journal binding or checksum changed.');
  };
  rows.forEach(validate);
  const tail = bytes.subarray(end);
  if (tail.length) {
    let whole;
    try { whole = JSON.parse(tail.toString('utf8')); } catch { /* interrupted append */ }
    if (whole) {
      validate(whole, rows.length); rows.push(whole);
      const fd = fs.openSync(file, 'a');
      try { fs.writeFileSync(fd, '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
    else {
      const backup = path.join(out, `interrupted-tail.${sha(tail)}.txt`);
      if (fs.existsSync(backup)) {
        const stat = fs.lstatSync(backup);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !fs.readFileSync(backup).equals(tail)) throw new Error('Interrupted-tail backup differs.');
      } else writeNew(out, path.basename(backup), tail);
      const fd = fs.openSync(file, 'r+');
      try { fs.ftruncateSync(fd, end); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      syncDirectory(out);
    }
  }
  return rows;
}
function appendRow(out, body, ownerHash) {
  const value = copy({ ...body, ownerHash }), row = { ...value, hash: sha(value) };
  const fd = fs.openSync(path.join(out, 'results.jsonl'), 'a', 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return row;
}

async function run(options, dependencies = {}) {
  const log = options.log || dependencies.log || console.log, signal = options.signal;
  const resume = Boolean(options.resume), rootOut = options.resume || options.out;
  let owner, bytes;
  const out = options.check ? undefined : assertOutput(rootOut, resume ? undefined : options.input, resume);
  if (resume) {
    owner = JSON.parse(fs.readFileSync(path.join(out, 'screening.json')));
    const { hash, ...body } = owner;
    if (owner.format !== FORMAT || hash !== sha(body)) throw new Error('Long-screen owner checksum or policy changed.');
    bytes = fs.readFileSync(path.join(out, 'inputs.json'));
  } else bytes = fs.readFileSync(options.input);
  const dataset = validateInput(bytes), goal = resume ? owner.goal : options.goal;
  if (!['mate', 'material'].includes(goal)) throw new Error('Unknown benchmark goal.');
  const category = resume ? owner.categoryFilter : options.category || null;
  if (category !== null && (!/^(?:mate|material)_[1-9]$/.test(category)
    || !category.startsWith(goal + '_'))) throw new Error('Invalid owned category filter.');
  const selected = dataset.puzzles.filter(p => p.category.startsWith(goal + '_') && (!category || p.category === category));
  if (!selected.length) throw new Error('The dataset contains no selected goal cohort.');
  if (options.check) { log(`Validated ${selected.length} ${category || goal} benchmark roots; no engine or output.`); return { checked: true, goal, category, positions: selected.length }; }
  const settings = resume ? owner.settings : Object.fromEntries(Object.keys(DEFAULTS).map(key => [key, options[key] ?? DEFAULTS[key]]));
  if (!isDeepStrictEqual(Object.keys(settings).sort(), Object.keys(DEFAULTS).sort()) || !Number.isSafeInteger(settings.nodes) || settings.nodes < 1 || settings.nodes > 100000000
    || !Number.isSafeInteger(settings.depth) || settings.depth < 1 || settings.depth > 64
    || ['minGapCp', 'minimumGain', 'capturePlies', 'captureNodeLimit'].some(key => settings[key] !== DEFAULTS[key])) throw new Error('Invalid owned long-screen settings.');
  const binary = options.engine || (resume ? owner.engine.path : (dependencies.resolveEngine || require('./generate-puzzles').resolveEngine)());
  const engineIdentity = { path: binary, sha256: sha(fs.readFileSync(binary)) };
  const implementation = (dependencies.implementations || implementations)();
  if (resume) {
    if (owner.inputSha256 !== sha(bytes) || owner.categoryFilter !== category
      || !isDeepStrictEqual(owner.selection, selected.map(p => p.id)) || !isDeepStrictEqual(owner.implementation, implementation)
      || owner.engine.sha256 !== engineIdentity.sha256) throw new Error('Screening input, implementation or engine binary changed; preserve this output.');
  } else {
    const body = { format: FORMAT, createdAt: new Date().toISOString(), goal, categoryFilter: category, settings,
      inputSha256: sha(bytes), sourcePath: path.resolve(options.input), selection: selected.map(p => p.id),
      engine: engineIdentity, implementation, context: 'Length-aware fresh standard-chess FEN benchmark; supplied solutions are compared only after screening.' };
    owner = { ...body, hash: sha(body) };
  }
  fs.mkdirSync(out, { recursive: true }); const unlock = acquireLock(out, owner.hash, '.practical-screen.lock');
  let rows = [], engine, state = 'running', failedId, error, metadata;
  const controllerSignal = signal;
  function report() {
    const categories = {};
    for (const row of rows) {
      const group = categories[row.category] ||= { completed: 0, counts: {}, engineSearches: 0, exactMateFinishes: 0, captureFinishes: 0, preflightVisits: 0, elapsedMs: 0, rootMatches: 0, lineMatches: 0 };
      group.completed++; group.counts[row.status] = (group.counts[row.status] || 0) + 1;
      for (const key of ['engineSearches', 'exactMateFinishes', 'captureFinishes', 'preflightVisits', 'elapsedMs']) group[key] += row[key] || 0;
      group.rootMatches += Number(row.sameRootMove); group.lineMatches += Number(row.sameFullLine);
    }
    const result = { format: FORMAT, ownerHash: owner.hash, state, goal, categoryFilter: category,
      settings, total: selected.length, completed: rows.length,
      remaining: selected.length - rows.length, categories,
      engineStarted: Boolean(metadata) || rows.some(row => row.engineSearches > 0),
      engineMetadata: metadata || rows.find(row => row.engineMetadata)?.engineMetadata,
      ...(failedId ? { failedId } : {}), ...(error ? { error } : {}),
      scope: 'Length-aware practical candidate benchmark with tactical preflights. Each category sets its own solver-move bound; nodes and depth are finite ceilings. Exact immediate mates are separate from sampled longer-mate/material support. No puzzle pack.' };
    writeAtomic(out, 'report.json', result);
    writeAtomic(out, 'report.md', `# Practical tactical-preflight benchmark\n\nState: ${state}. ${rows.length}/${selected.length} ${goal} positions completed.\n\n| Category | Completed | Result counts | Engine searches | Exact mate finishes | Capture finishes | Preflight visits | Seconds |\n| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |\n${Object.entries(categories).map(([name, g]) => `| ${name} | ${g.completed} | ${Object.entries(g.counts).map(([s, n]) => s + ': ' + n).join(', ')} | ${g.engineSearches} | ${g.exactMateFinishes} | ${g.captureFinishes} | ${g.preflightVisits} | ${(g.elapsedMs / 1000).toFixed(3)} |`).join('\n')}\n\n${result.scope}\n\nEach engine search retains its complete raw transcript, selected common-depth frame and budgets in results.jsonl. Completed records survive interruption. Engine startup is lazy; exact immediate mates need no engine process. A protocol failure closes the session and stops this run; resume retries only the unfinished position with a fresh session.\n`);
    return result;
  }
  try {
    if (!resume) {
      writeNew(out, 'inputs.json', bytes);
      writeNew(out, 'screening.json', JSON.stringify(owner, null, 2) + '\n');
    }
    rows = readRows(out, owner, selected); let added = 0;
    for (let index = rows.length; index < selected.length; index++) {
      if (signal?.aborted || options.limit !== undefined && added >= options.limit) { state = 'paused'; return report(); }
      const p = selected[index], searches = []; failedId = p.id; let fresh = true;
      const analyze = async query => {
        if (!engine) {
          const Engine = dependencies.Engine || require('./puzzles/practical/engine').PracticalEngine;
          engine = new Engine({ path: engineIdentity.path, options: { timeoutMs: 180000 } });
          metadata = await engine.start({ signal: controllerSignal });
        }
        if (fresh) { await engine.newGame({ signal }); fresh = false; }
        const receipt = await engine.analyze(query);
        searches.push({ query: copy({ fen: query.fen, multipv: query.multipv, nodes: query.nodes,
          depth: query.depth, legalMoveCount: query.legalMoveCount }), receipt: copy(receipt) });
        return receipt;
      };
      const declaredSolverMoves = Number(p.category.at(-1));
      const started = Date.now(), common = { rules: makeRules(), fen: p.fen, solverColor: p.solverColor, analyze,
        nodes: settings.nodes, depth: settings.depth, maxMateMoves: declaredSolverMoves, signal };
      log(`${index + 1}/${selected.length}: ${p.id} (${p.category}).`);
      const result = goal === 'mate'
        ? await (dependencies.traceMate || require('./puzzles/practical/mate-screen-v3').traceMate)({ ...common, lichessSolution: p.solution })
        : await (dependencies.verifyMaterial || require('./puzzles/practical/material-screen-v4').verifyPracticalMaterial)({
          ...common, materialBalance, maxSolverMoves: declaredSolverMoves, searchNodes: settings.nodes, searchDepth: settings.depth,
          minGapCp: settings.minGapCp, minimumGain: settings.minimumGain, capturePlies: settings.capturePlies, captureNodeLimit: settings.captureNodeLimit });
      if (signal?.aborted) { state = 'paused'; return report(); }
      if (!result || typeof result.status !== 'string') throw new Error('Screen returned no structured result.');
      if (result.engineSearches !== undefined && result.engineSearches !== searches.length
        || result.totals?.engineSearches !== undefined && result.totals.engineSearches !== searches.length) {
        throw new Error('Screen engine-search accounting differs from its saved receipts.');
      }
      const line = result.played || result.line || [], expected = p.solution;
      const row = appendRow(out, { id: p.id, category: p.category, declaredSolverMoves,
        fen: p.fen, solverColor: p.solverColor,
        expectedSolution: expected, status: result.status, result, searches, engineSearches: searches.length,
        ...(!rows.some(row => row.engineMetadata) && metadata ? { engineMetadata: copy(metadata) } : {}),
        exactMateFinishes: result.exactMateFinishes || 0, captureFinishes: result.captureFinishes || 0,
        preflightVisits: result.preflightStats?.nodes ?? result.tacticalStats?.nodes
          ?? result.preflights?.reduce((n, scan) => n + (scan.nodes || 0), 0) ?? 0,
        elapsedMs: Date.now() - started, sameRootMove: line[0] === expected[0],
        sameFullLine: line.length === expected.length && line.every((m, i) => m === expected[i]) }, owner.hash);
      rows.push(row); added++; failedId = undefined; report();
      log(`  ${result.status}; ${searches.length} engine searches, ${(row.elapsedMs / 1000).toFixed(3)}s.`);
    }
    state = 'complete'; return report();
  } catch (cause) {
    state = signal?.aborted || cause.name === 'AbortError' ? 'paused' : 'error'; error = state === 'error' ? cause.message : undefined;
    const value = report(); if (state === 'paused') return value; throw cause;
  } finally { try { await engine?.close(); } finally { unlock(); } }
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), stop = () => controller.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try { return await run({ ...options, signal: controller.signal, log }, dependencies); }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
if (require.main === module) main().catch(error => { console.error('Length-aware practical screening:', error.message); process.exitCode = 1; });
module.exports = { FORMAT, POLICY, DEFAULTS, HELP, sha, parseArgs, validateInput, makeRules, materialBalance,
  implementations, assertOutput, writeAtomic, readRows, appendRow, run, main };
