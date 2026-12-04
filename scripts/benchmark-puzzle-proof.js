#!/usr/bin/env node
'use strict';

// A comparison laboratory. It never changes mining decisions, source files,
// runtime fingerprints or puzzle packs, and starts no native search engine.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { isDeepStrictEqual } = require('node:util');
const ROOT = path.resolve(__dirname, '..');
const FORMAT = 'levelup-puzzle-proof-benchmark-v1';
const HASH = /^[a-f0-9]{64}$/;
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const HELP = `Compare the original and experimental bounded mate verifiers

  node scripts/benchmark-puzzle-proof.js --run FINISHED_STUDY --out NEW_DIRECTORY

Options:
  --proof-ms N       Per-verifier wall-clock proof cap (default 5000; 0 disables)
  --proof-nodes N    Per-verifier work-visit cap (default 20000)
  --limit N          Maximum representative cases (default 5)

The source must be an inactive v3 study with mining.json, candidates.jsonl and
puzzles.json. Representative cases span the recorded ambiguity costs, a
proved mate and a node-limited case. Selection is a diagnostic sample, not
an unbiased estimate of mining yield. Both solvers receive identical rules,
source histories, bounds, hints and limits. Their work counters are different
algorithmic units; compare wall time and rule calls as well as outcomes.

No new games, native screening or puzzle exports are produced. The original
collector's terminal-game/runtime receipts are not revalidated by this tool.
The new output must be separate from the source. Ctrl+C saves completed cases.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { proofMs: 5000, proofNodes: 20000, limit: 5 }, seen = new Set();
  const numeric = { 'proof-ms': ['proofMs', 0, 600000], 'proof-nodes': ['proofNodes', 1, 10000000], limit: ['limit', 1, 100] };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index], key = flag?.slice(2);
    if (!flag?.startsWith('--') || seen.has(key) || !['run', 'out', ...Object.keys(numeric)].includes(key)) throw new Error('Invalid or repeated benchmark option; see --help.');
    seen.add(key); const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`);
    if (numeric[key]) {
      const [name, minimum, maximum] = numeric[key], number = Number(value);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum || number > maximum) throw new Error(`${flag} must be ${minimum}–${maximum}.`);
      options[name] = number;
    } else options[key] = value;
  }
  if (!options.run || !options.out) throw new Error('Choose --run and --out; see --help.');
  return options;
}
function ordinary(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Use ordinary benchmark files and directories.');
  return stat;
}
function inactive(root) {
  for (const name of ['.puzzle-mining.lock', '.puzzle-mining.lock.reclaim']) if (fs.existsSync(path.join(root, name))) throw new Error('Stop the source study first; benchmark never removes its locks.');
}
function loadInput(directory) {
  const root = path.resolve(directory); ordinary(root, true); inactive(root);
  const inventory = [], bytes = {};
  for (const name of ['mining.json', 'candidates.jsonl', 'puzzles.json']) {
    const file = path.join(root, name), stat = ordinary(file);
    if (stat.size > 64 * 1024 * 1024) throw new Error('Benchmark inputs must be at most 64 MiB per file.');
    const raw = fs.readFileSync(file); bytes[name] = raw; inventory.push({ file: name, sha256: sha(raw), bytes: raw.length });
  }
  const owner = JSON.parse(bytes['mining.json']), { hash, ...payload } = owner;
  if (owner.schemaVersion !== 1 || hash !== sha(payload) || owner.identity?.format !== 'levelup-puzzle-mining-v3'
    || !HASH.test(owner.identity.engineSha256 || '') || !Number.isInteger(owner.settings?.minMoves)
    || !Number.isInteger(owner.settings?.maxMoves) || owner.settings.minMoves < 1
    || owner.settings.maxMoves < owner.settings.minMoves || owner.settings.maxMoves > 5) throw new Error('Invalid source-study ownership or mate bounds.');
  const journal = bytes['candidates.jsonl'];
  if (journal.length && journal.at(-1) !== 10) throw new Error('Source journal has an incomplete tail; preserve it and resume its owner first.');
  const rows = journal.toString('utf8').split('\n').filter(Boolean).map(JSON.parse), ids = new Set();
  for (const row of rows) {
    const { hash: rowHash, ...body } = row, p = row.provenance;
    if (!HASH.test(row.id || '') || ids.has(row.id) || rowHash !== sha(body) || row.studyOwnerHash !== hash
      || !['verified', 'rejected', 'duplicate'].includes(row.status) || !['recorded', 'pv'].includes(p?.kind)
      || !HASH.test(p.profileHash || '') || typeof p.initialFen !== 'string' || typeof p.fen !== 'string'
      || !['w', 'b'].includes(p.solverColor) || !Array.isArray(p.initialMoves) || p.initialMoves.length > 800
      || p.initialMoves.length !== p.ply || p.initialMoves.some(move => typeof move !== 'string' || !MOVE.test(move))) throw new Error('Invalid, duplicate or foreign benchmark candidate row.');
    ids.add(row.id);
  }
  const model = require('../src/puzzle-data'), pack = model.validatePuzzlePack(JSON.parse(bytes['puzzles.json']));
  const profiles = new Map(Object.values(pack.profiles).map(snapshot => [snapshot.hash, snapshot]));
  for (const puzzle of pack.puzzles) {
    const row = rows.find(candidate => candidate.puzzle?.id === puzzle.id);
    if (!row || row.status !== 'verified' || !isDeepStrictEqual(row.puzzle, puzzle)) throw new Error('Source pack is not an exact subset of its verified bank.');
  }
  function verify() {
    ordinary(root, true); inactive(root);
    for (const receipt of inventory) {
      const file = path.join(root, receipt.file); ordinary(file);
      if (sha(fs.readFileSync(file)) !== receipt.sha256) throw new Error('Source study changed during the benchmark.');
    }
  }
  verify(); return { root, owner, rows, profiles, inventory, verify };
}
function selectCases(rows, limit = 5) {
  const eligible = rows.filter(row => row.proof?.goal === 'mate' && row.proof.status !== 'too-short'
    && row.search?.score?.type === 'mate' && Number.isSafeInteger(row.proof.nodes));
  const order = (a, b) => a.proof.nodes - b.proof.nodes || a.id.localeCompare(b.id);
  const ambiguous = eligible.filter(row => row.proof.status === 'ambiguous').sort(order), selected = [], ids = new Set();
  const add = (row, reason) => { if (row && !ids.has(row.id)) { ids.add(row.id); selected.push({ row, reason }); } };
  add(ambiguous[0], 'lowest recorded ambiguity cost');
  add(ambiguous[Math.floor(ambiguous.length / 2)], 'middle recorded ambiguity cost');
  add(ambiguous.at(-1), 'highest recorded ambiguity cost');
  add(eligible.filter(row => row.proof.status === 'proved').sort(order)[0], 'lowest recorded proved-mate cost');
  add(eligible.filter(row => row.proof.reason === 'proof-node-limit').sort(order)[0]
    || eligible.filter(row => row.proof.status === 'unproven').sort(order)[0], 'recorded unresolved proof');
  for (const row of [...eligible].sort(order)) { if (selected.length >= limit) break; add(row, 'additional recorded-cost coverage'); }
  return selected.slice(0, limit);
}
function newOutput(directory, sourceRoot) {
  const out = path.resolve(directory); let parent = path.dirname(out);
  while (!fs.existsSync(parent)) parent = path.dirname(parent);
  ordinary(parent, true);
  const canonical = path.join(fs.realpathSync(parent), path.relative(parent, out)), source = fs.realpathSync(sourceRoot);
  if (canonical === source || canonical.startsWith(source + path.sep) || source.startsWith(canonical + path.sep)) throw new Error('Keep benchmark output separate from its source study.');
  if (fs.existsSync(out)) throw new Error('Use a new benchmark output directory.');
  fs.mkdirSync(out, { recursive: true }); ordinary(out, true); return out;
}
function measuredRules(rules) {
  const calls = { boardCreations: 0, fen: 0, turn: 0, moves: 0, push: 0, san: 0, outcome: 0, dispose: 0 };
  return { calls, rules: { ...rules, createBoard(fen) {
    calls.boardCreations++; const board = rules.createBoard(fen), wrapped = {};
    for (const key of ['fen', 'turn', 'moves', 'push', 'san', 'outcome', 'dispose']) wrapped[key] = (...args) => { calls[key]++; return board[key](...args); };
    return wrapped;
  } } };
}
const conclusive = result => ['proved', 'ambiguous', 'too-short', 'no-forced-mate'].includes(result.status);
function canonicalTree(tree) { return tree ? { move: tree.move, replies: tree.replies.map(reply => ({ move: reply.move, next: canonicalTree(reply.next) })).sort((a, b) => a.move.localeCompare(b.move)) } : null; }
function agreement(results) {
  if (!results.original || !results.optimized) return 'incomplete';
  const a = results.original, b = results.optimized;
  if (!conclusive(a) || !conclusive(b)) return 'limited; no conclusive comparison';
  if (a.status !== b.status || a.status === 'proved' && (a.moves !== b.moves || !isDeepStrictEqual(canonicalTree(a.solution), canonicalTree(b.solution)))) return 'MISMATCH';
  return 'same conclusive result';
}
function render(report) {
  const lines = ['# Bounded puzzle-proof comparison', '',
    `${report.cases.length}/${report.selected.length} selected diagnostic cases examined${report.stopped ? ' (paused)' : ''}. No native engine searches or new games.`, '',
    `Per verifier: ${report.settings.proofNodes} work visits; ${report.settings.proofMs ? report.settings.proofMs + ' ms proof cap' : 'no proof time cap'}.`, '',
    'Selection deliberately spans previously easy/hard ambiguity decisions, a proved mate and an unresolved case. It is not an unbiased mining-yield or speed estimate. Solver order alternates; rule initialization is warmed before timing.', '',
    '| Case | Verifier | Result | Wall seconds | Reported proof seconds | Work visits | Boards | Legal-move calls | Cache hits |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const row of report.cases) for (const [name, result] of Object.entries(row.results)) lines.push(`| ${row.id.slice(0, 12)} | ${name} | ${result.status}${result.reason ? ' / ' + result.reason : ''} | ${(result.wallMs / 1000).toFixed(3)} | ${((result.elapsedMs || 0) / 1000).toFixed(3)} | ${result.nodes} | ${result.ruleCalls.boardCreations} | ${result.ruleCalls.moves} | ${result.metrics?.cacheHits || 0} |`);
  lines.push('', '| Case | Matched conclusion |', '| --- | --- |', ...report.cases.map(row => `| ${row.id.slice(0, 12)} | ${row.agreement} |`), '',
    'A budget-limited result remains unproven. Work visits are implementation-specific checks rather than distinct positions and cannot be treated as identical node expansions. Wall timing includes the input-history replay and proof call; the reported proof clock may exclude setup. Rule counters observe public facade calls; internal WASM work inside those calls is not separately counted.', '',
    'Every proved certificate was replayed with the full source prefix and every legal defensive reply in the trusted playable rules. This checks the returned mating tree, not an independent exhaustive uniqueness search.', '', report.scope, '');
  return lines.join('\n');
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const input = (dependencies.load || loadInput)(options.run), selected = selectCases(input.rows, options.limit);
  if (!selected.length) throw new Error('No mate-proof candidates match the comparison; no output created.');
  for (const { row } of selected) if (!input.profiles.has(row.provenance.profileHash)) throw new Error('The source pack does not contain a selected candidate profile.');
  const out = newOutput(options.out, input.root), controller = new AbortController(), signals = dependencies.signals || process;
  const stop = () => controller.abort(); signals.on('SIGINT', stop); signals.on('SIGTERM', stop);
  const implementations = { original: require('./puzzles/mate-proof').proveMate,
    optimized: require('./puzzles/mate-proof-optimized').proveMateOptimized, ...dependencies.solvers };
  const model = require('../src/puzzle-data'), native = require('../dist/rules-node.cjs'), initialized = new Set(), profiles = new Map();
  const createGame = async (fen, variant) => {
    if (variant === 'chess') return new (require('chess.js').Chess)(fen);
    if (!initialized.has(variant)) { await native.initVariantRules(variant); initialized.add(variant); }
    return new native.VariantGame(fen, variant);
  };
  const files = ['scripts/benchmark-puzzle-proof.js', 'scripts/puzzles/mate-proof.js', 'scripts/puzzles/mate-proof-optimized.js',
    'dist/balance-rules.cjs', 'dist/rules-node.cjs'];
  const report = { schemaVersion: 1, format: FORMAT, createdAt: new Date().toISOString(), sourceOwnerHash: input.owner.hash,
    sourceAnalysisEngineSha256: input.owner.identity.engineSha256, inputs: input.inventory,
    implementations: files.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
    settings: { proofMs: options.proofMs, proofNodes: options.proofNodes, minMoves: input.owner.settings.minMoves, maxMoves: input.owner.settings.maxMoves },
    selected: selected.map(({ row, reason }) => ({ id: row.id, reason, recorded: row.proof })), cases: [], stopped: false,
    scope: 'This standalone diagnostic validates owner-bound study rows, pack profiles and complete per-candidate source prefixes. It does not revalidate the original collector terminal-game/runtime receipts or reuse cached native screening as proof. Existing PVs only order legal moves. Input hashes are checked before and after the comparison.' };
  const save = () => {
    input.verify();
    fs.writeFileSync(path.join(out, 'benchmark.json'), JSON.stringify(report, null, 2) + '\n');
    fs.writeFileSync(path.join(out, 'benchmark.md'), render(report));
  };
  try {
    save();
    for (const [index, { row, reason }] of selected.entries()) {
      if (controller.signal.aborted) { report.stopped = true; break; }
      const snapshot = input.profiles.get(row.provenance.profileHash), profile = require('../src/design-options').getPlayableProfile(snapshot.variant);
      if (!profiles.has(profile.hash)) {
        const rules = await require('../dist/balance-rules.cjs').createMatchRules({ profile });
        const warm = rules.createBoard(row.provenance.fen); try { warm.moves(); warm.outcome(); } finally { warm.dispose(); }
        profiles.set(profile.hash, rules);
      }
      const item = { id: row.id, selection: reason, source: { gameId: row.provenance.gameId, ply: row.provenance.ply,
        kind: row.provenance.kind, profileHash: profile.hash }, results: {}, agreement: 'incomplete' };
      report.cases.push(item);
      for (const name of index % 2 ? ['optimized', 'original'] : ['original', 'optimized']) {
        if (controller.signal.aborted) { report.stopped = true; break; }
        const measured = measuredRules(profiles.get(profile.hash)), started = performance.now();
        log(`Case ${index + 1}/${selected.length}, ${row.id.slice(0, 12)}: ${name}.`);
        const result = await implementations[name]({ rules: measured.rules, initialFen: row.provenance.initialFen,
          initialMoves: row.provenance.initialMoves, fen: row.provenance.fen, solverColor: row.provenance.solverColor,
          minMoves: input.owner.settings.minMoves, maxMoves: input.owner.settings.maxMoves,
          nodeLimit: options.proofNodes, timeLimitMs: options.proofMs || Number.MAX_SAFE_INTEGER,
          preferredMoves: row.search?.move ? [row.search.move] : [], pv: (row.search?.pv || []).slice(0, 32), signal: controller.signal });
        const captured = { ...result, wallMs: performance.now() - started, ruleCalls: measured.calls };
        if (result.status === 'proved') {
          const puzzle = { variant: snapshot.variant, initialFen: row.provenance.initialFen, initialMoves: row.provenance.initialMoves,
            fen: row.provenance.fen, solverColor: row.provenance.solverColor };
          const game = await model.createPuzzleGame(puzzle, createGame);
          try { captured.certificateReplay = model.inspectTree(game, result.solution, puzzle.solverColor); }
          finally { game.dispose?.(); }
          if (captured.certificateReplay.moves !== result.moves) throw new Error('Returned mate length differs from its replayed certificate.');
        }
        item.results[name] = captured; item.agreement = agreement(item.results); save();
      }
      if (report.stopped) break;
    }
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
    report.stopped = true;
  } finally {
    try { save(); } finally { signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop); }
  }
  log(`Saved ${report.cases.length} diagnostic cases to ${out}.`);
  if (report.cases.some(row => row.agreement === 'MISMATCH')) throw new Error('Conclusive solver results disagree; inspect benchmark.json before using the prototype.');
  return { out, report };
}
if (require.main === module) main().catch(error => { console.error(`Proof benchmark: ${error.message}`); process.exitCode = 1; });
module.exports = { FORMAT, HELP, sha, parseArgs, loadInput, selectCases, newOutput, measuredRules, canonicalTree, agreement, render, main };
