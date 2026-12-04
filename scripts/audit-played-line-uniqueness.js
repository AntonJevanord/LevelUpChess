#!/usr/bin/env node
'use strict';

// Independent selected-line checks use the published strict verifier, never
// the newly selected line prover. Source histories and all-defense certificates
// are retained; no native search engine, new screening or pack is involved.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { performance } = require('node:perf_hooks');
const { isDeepStrictEqual } = require('node:util');
const { sha, loadInput } = require('./benchmark-puzzle-proof');
const policyComparison = require('./compare-puzzle-line-policy');
const ROOT = path.resolve(__dirname, '..');
const FORMAT = 'levelup-played-line-independent-uniqueness-v1';
const HELP = `Independently verify newly accepted displayed lines with the strict verifier

  node scripts/audit-played-line-uniqueness.js --comparison COMPLETE_COMPARISON_JSON --run STUDY --run OTHER_STUDY --out NEW_PREFIX

Only cases newly accepted from a strict later-ambiguity result are examined.
The unique opening is bound to that strict reference. Each subsequent displayed
solver position is checked again with the frozen strict verifier and its full
original plus displayed prefix. Its local root must be unique within the
remaining advertised bound; ambiguity on unplayed branches is permitted.

Each independent proof allows 1000000 visits and has no proof clock by default.
Use --proof-nodes N or --proof-ms N for a different bounded diagnostic. A cap is
unknown, never a pass. --reference FILE optionally overrides the pinned strict
reference archive. Output is NEW_PREFIX.json and NEW_PREFIX.md. Source files
remain read-only. Ctrl+C saves completed cases; use a fresh prefix to repeat.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { runs: [], reference: policyComparison.DEFAULT_REFERENCE, proofNodes: 1000000, proofMs: 0 }, seen = new Set();
  const numbers = { 'proof-nodes': ['proofNodes', 1, 10000000], 'proof-ms': ['proofMs', 0, 600000] };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index], key = flag?.slice(2), value = args[++index];
    if (!flag?.startsWith('--') || seen.has(key) && key !== 'run' || !value || value.startsWith('--')) throw new Error('Invalid, repeated or missing uniqueness-audit option.');
    seen.add(key);
    if (key === 'run') options.runs.push(value);
    else if (['comparison', 'reference', 'out'].includes(key)) options[key] = value;
    else if (numbers[key]) {
      const [name, min, max] = numbers[key];
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(+value) || +value < min || +value > max) throw new Error(`Invalid --${key} limit.`);
      options[name] = +value;
    } else throw new Error('Unknown uniqueness-audit option.');
  }
  if (!options.runs.length || !options.comparison || !options.out) throw new Error('Choose --comparison, repeated --run directories and --out NEW_PREFIX.');
  return options;
}
function readBounded(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024 * 1024) throw new Error('Use an ordinary bounded comparison file.');
  const raw = fs.readFileSync(file), decoded = file.endsWith('.gz') ? zlib.gunzipSync(raw, { maxOutputLength: 64 * 1024 * 1024 }) : raw;
  return { raw, decoded, report: JSON.parse(decoded) };
}
function loadComparison(file, inputs, reference) {
  const { raw, decoded, report } = readBounded(file), { hash, ...body } = report;
  if (hash !== sha(body) || report.schemaVersion !== 1 || report.identity?.format !== policyComparison.FORMAT || report.stopped !== false
    || !Array.isArray(report.selected) || !Array.isArray(report.results) || report.selected.length !== report.results.length) throw new Error('The played-line comparison is incomplete or its checksum changed.');
  const receipts = inputs.map(input => ({ sourceOwnerHash: input.owner.hash, files: input.inventory }));
  const selected = policyComparison.selectQuestions(reference, report.identity.settings || {});
  if (!isDeepStrictEqual(report.identity.inputs, receipts) || !isDeepStrictEqual(report.identity.reference, reference.receipt)
    || !isDeepStrictEqual(report.selected, selected)) throw new Error('Comparison source receipts, strict reference or exact questions changed.');
  const byKey = new Map(report.results.map(row => [row.key, row]));
  if (byKey.size !== selected.length) throw new Error('The played-line comparison has duplicate questions.');
  for (const item of selected) {
    const row = byKey.get(item.key), strict = reference.byKey.get(item.key)?.result;
    if (!row || row.mode !== item.mode || policyComparison.comparison(strict, row.result) !== row.comparison
      || row.comparison === 'MISMATCH') throw new Error('A policy comparison answer is inconsistent with its strict reference.');
  }
  const newlyAccepted = selected.filter(item => byKey.get(item.key).comparison === 'accepted by played-line policy');
  for (const item of newlyAccepted) {
    const row = byKey.get(item.key), strict = reference.byKey.get(item.key).result;
    if (item.mode !== 'main' || row.result.status !== 'proved' || strict.status !== 'ambiguous' || !(strict.ambiguity?.ply > 0)) throw new Error('A newly accepted case has no independently unique strict opening.');
  }
  const verify = () => { if (sha(readBounded(file).raw) !== sha(raw)) throw new Error('The source comparison changed during the uniqueness audit.'); };
  return { report, byKey, newlyAccepted, verify, receipt: { file: path.basename(file), sha256: sha(raw), rawSha256: sha(decoded), hash } };
}
function rootMove(result) {
  if (result.status === 'proved') return result.solution?.move;
  const witness = result.ambiguity, prefix = witness?.movesFromRoot || witness?.line;
  return witness?.ply > 0 && Array.isArray(prefix) ? prefix[0] : undefined;
}
function checkUniqueness(result, remainingMoves, expectedMove) {
  if (result.status === 'unproven') return { status: 'unknown', reason: result.reason || 'strict-proof-inconclusive' };
  if (result.status === 'proved') {
    if (result.moves !== remainingMoves) return { status: 'MISMATCH', reason: 'different-minimal-mate-bound' };
    return rootMove(result) === expectedMove ? { status: 'passed', reason: 'strict-proof-has-the-same-unique-root' }
      : { status: 'MISMATCH', reason: 'different-unique-solver-move' };
  }
  if (result.status === 'ambiguous' && result.ambiguity?.ply > 0) {
    const witness = result.ambiguity, horizon = witness.ply + witness.remainingPlies,
      prefix = witness.movesFromRoot || witness.line;
    if (!Number.isSafeInteger(witness.ply) || witness.ply % 2 !== 0 || !Number.isSafeInteger(witness.remainingPlies)
      || witness.remainingPlies < 1 || !Array.isArray(prefix) || prefix.length !== witness.ply
      || !Number.isSafeInteger(horizon) || horizon < 1 || horizon % 2 !== 1 || Math.ceil(horizon / 2) !== remainingMoves) return { status: 'MISMATCH', reason: 'different-minimal-mate-bound' };
    return rootMove(result) === expectedMove ? { status: 'passed', reason: 'strict-audit-proves-this-root-unique-before-later-ambiguity' }
      : { status: 'MISMATCH', reason: 'different-unique-solver-move' };
  }
  return { status: 'MISMATCH', reason: result.status === 'ambiguous' ? 'ambiguous-displayed-solver-move' : 'displayed-goal-not-independently-established' };
}
function render(report) {
  const counts = {}; let turns = 0, newProofs = 0;
  for (const row of report.results) {
    counts[row.status] = (counts[row.status] || 0) + 1; turns += row.checks.length;
    newProofs += row.checks.filter(check => check.kind === 'strict-local-proof').length;
  }
  return ['# Independent displayed-line uniqueness audit', '',
    `${report.results.length}/${report.selected.length} newly accepted later-ambiguity cases examined${report.stopped ? ' (paused)' : ''}. ${JSON.stringify(counts)}.`, '',
    `${turns} displayed solver turns checked: ${newProofs} fresh strict local proofs; the remaining openings reuse the exact completed strict audit.`, '',
    'A strict result ambiguous only deeper in the tree establishes a unique move at its own root: the audited algorithm checks every root alternative before descending. The winning root move and minimal bound must also equal the displayed move and remaining bound. Caps remain unknown. The new played-line prover is never called by this audit.', '',
    '| Question | Status | Solver turns | Strict local proofs | Seconds |', '| --- | --- | ---: | ---: | ---: |',
    ...report.results.map(row => `| ${row.key.slice(0, 12)} | ${row.status} | ${row.checks.length} | ${row.checks.filter(check => check.kind === 'strict-local-proof').length} | ${(row.wallMs / 1000).toFixed(3)} |`), '',
    'Before uniqueness checks, every complete mating certificate is replayed with its full original history and every legal defensive reply. The displayed moves are validated against that full certificate and then replayed legally through checkmate. Subsequent local proofs receive the original source prefix plus the already displayed moves, not a FEN-only restart.', '',
    `Per fresh local proof: ${report.identity.settings.proofNodes} work visits, ${report.identity.settings.proofMs ? report.identity.settings.proofMs + ' ms' : 'no proof clock'}. No native analysis engine, screening, relevance classification, tags or puzzle export is performed. Input comparison/reference/source hashes, profile snapshots and actual verifier/rules/helper/WASM fingerprints are retained in JSON.`, ''].join('\n');
}
async function auditCase({ item, result, strict, profile, rules, createGame, settings, signal }) {
  const model = require('../src/puzzle-data'), puzzle = { ...item, variant: profile.variant,
    goal: { type: 'mate', moves: result.moves }, solution: result.solution, provenance: { proof: result } };
  const displayLine = require('../src/puzzle-played-line').validatePlayedLine(puzzle);
  if (!displayLine || !isDeepStrictEqual(displayLine, result.displayLine)) throw new Error('The accepted display line is not supported by its full certificate.');
  const started = performance.now(), game = await model.createPuzzleGame(puzzle, createGame);
  let certificateReplay;
  try { certificateReplay = model.inspectTree(game, result.solution, item.solverColor); } finally { game.dispose?.(); }
  if (certificateReplay.moves !== result.moves) throw new Error('The full certificate has a different declared mate length.');
  const { replayPosition } = require('./puzzles/mate-proof'), root = replayPosition(rules, item.initialFen, item.initialMoves);
  const row = { key: item.key, profileHash: profile.hash, source: { initialFen: item.initialFen, initialMoves: item.initialMoves,
    fen: item.fen, solverColor: item.solverColor }, displayLine, certificateReplay, checks: [], status: 'passed', wallMs: 0 };
  try {
    if (root.board.fen() !== item.fen) throw new Error('The original prefix does not reach the selected puzzle root.');
    for (let index = 0; index < displayLine.length; index++) {
      if (signal?.aborted) { const error = new Error('Uniqueness audit paused.'); error.name = 'AbortError'; throw error; }
      if (root.board.outcome() || root.board.turn() !== (index % 2 ? item.solverColor === 'w' ? 'b' : 'w' : item.solverColor)) throw new Error('The displayed line reaches an incompatible or early terminal position.');
      if (index % 2 === 0) {
        const remainingMoves = result.moves - index / 2, expectedMove = displayLine[index];
        let proof = strict, kind = 'strict-reference-opening', elapsedMs = 0;
        if (index) {
          kind = 'strict-local-proof'; const before = performance.now();
          proof = await require('./puzzles/mate-proof-optimized').proveMateOptimized({ rules,
            initialFen: item.initialFen, initialMoves: [...item.initialMoves, ...displayLine.slice(0, index)],
            fen: root.board.fen(), solverColor: item.solverColor, minMoves: 1, maxMoves: remainingMoves,
            nodeLimit: settings.proofNodes, timeLimitMs: settings.proofMs, preferredMoves: [expectedMove], signal });
          elapsedMs = performance.now() - before;
        }
        const outcome = checkUniqueness(proof, remainingMoves, expectedMove);
        row.checks.push({ kind, displayedPly: index, fen: root.board.fen(), remainingMoves, expectedMove, proof,
          ...outcome, wallMs: elapsedMs });
        if (outcome.status === 'MISMATCH') row.status = 'MISMATCH';
        else if (outcome.status === 'unknown' && row.status !== 'MISMATCH') row.status = 'unknown';
      }
      if (!root.board.moves().includes(displayLine[index]) || !root.board.push(displayLine[index])) throw new Error('The displayed line contains an illegal move.');
    }
    const outcome = root.board.outcome();
    if (outcome?.reason !== 'checkmate' || outcome.result !== (item.solverColor === 'w' ? '1-0' : '0-1')) throw new Error('The displayed line does not end in the solver checkmating.');
    row.finalFen = root.board.fen(); row.finalOutcome = outcome;
  } finally { root.board.dispose(); }
  row.wallMs = performance.now() - started;
  return row;
}
async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args); if (options.help) { console.log(HELP); return { help: true }; }
  const inputs = options.runs.map(loadInput), referenceFile = path.resolve(options.reference), comparisonFile = path.resolve(options.comparison);
  const reference = policyComparison.loadReference(referenceFile, inputs), comparison = loadComparison(comparisonFile, inputs, reference);
  if (!comparison.newlyAccepted.length) throw new Error('The completed comparison contains no newly accepted later-ambiguity cases.');
  const prefix = path.resolve(options.out), paths = [prefix + '.json', prefix + '.md'];
  for (const input of inputs) if (paths.some(file => file === input.root || file.startsWith(input.root + path.sep))) throw new Error('Keep audit output separate from source studies.');
  for (const file of paths) if (fs.existsSync(file) || file === comparisonFile || file === referenceFile) throw new Error('Use a new uniqueness-audit output prefix.');
  fs.mkdirSync(path.dirname(prefix), { recursive: true });
  if (fs.lstatSync(path.dirname(prefix)).isSymbolicLink()) throw new Error('Use an ordinary audit output directory.');
  const files = ['scripts/audit-played-line-uniqueness.js', 'scripts/compare-puzzle-line-policy.js', 'scripts/validate-puzzle-proof.js',
    'scripts/benchmark-puzzle-proof.js', 'scripts/puzzles/mate-proof-optimized.js', 'scripts/puzzles/mate-proof.js',
    'scripts/puzzles/mate-proof-line.js', 'src/puzzle-played-line.js', 'src/gated-fen.js', 'src/puzzle-data.js',
    'dist/balance-rules.cjs', 'dist/rules-node.cjs', path.relative(ROOT, require.resolve('ffish-es6')),
    path.relative(ROOT, path.join(path.dirname(require.resolve('ffish-es6')), 'ffish.wasm'))];
  const implementations = files.map(file => ({ file: file.split(path.sep).join('/'), sha256: sha(fs.readFileSync(path.join(ROOT, file))) }));
  const strictFile = 'scripts/puzzles/mate-proof-optimized.js';
  const strictBytes = fs.readFileSync(path.join(ROOT, strictFile)), lf = strictBytes.toString('utf8').replace(/\r\n/g, '\n');
  const spellings = new Set([sha(strictBytes), sha(lf), sha(lf.replace(/\n/g, '\r\n'))]);
  if (!spellings.has(reference.report.identity.implementations.find(row => row.file === strictFile)?.sha256)) throw new Error('The independent strict verifier differs from the completed reference build.');
  const profiles = new Map(inputs.flatMap(input => [...input.profiles]));
  const selectedProfiles = [...new Set(comparison.newlyAccepted.map(item => item.profileHash))].map(hash => {
    const snapshot = profiles.get(hash); if (!snapshot) throw new Error('Missing exact selected profile snapshot.');
    return { hash, snapshotSha256: sha(snapshot), snapshot };
  });
  const identity = { format: FORMAT, comparison: comparison.receipt, strictReference: reference.receipt,
    inputs: inputs.map(input => ({ sourceOwnerHash: input.owner.hash, files: input.inventory })), profiles: selectedProfiles,
    implementations, settings: { proofNodes: options.proofNodes, proofMs: options.proofMs } };
  const unlock = require('./balance/storage').acquireLock(path.dirname(prefix), sha(identity), '.' + path.basename(prefix) + '.audit.lock');
  const controller = new AbortController(), stop = () => controller.abort(); process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const report = { schemaVersion: 1, createdAt: new Date().toISOString(), identity, selected: comparison.newlyAccepted,
    results: [], stopped: false };
  const verify = () => {
    inputs.forEach(input => input.verify()); comparison.verify();
    const source = readBounded(referenceFile); if (sha(source.raw) !== reference.receipt.sha256) throw new Error('The strict reference changed during the audit.');
  };
  let saved = false;
  const save = () => {
    verify(); delete report.hash; report.hash = sha(report);
    for (const file of paths) if (fs.existsSync(file) && (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink())) throw new Error('Refusing linked audit output.');
    fs.writeFileSync(paths[0], JSON.stringify(report, null, 2) + '\n', { flag: saved ? 'w' : 'wx' });
    fs.writeFileSync(paths[1], render(report), { flag: saved ? 'w' : 'wx' }); saved = true;
  };
  const native = require('../dist/rules-node.cjs'), initialized = new Set(), rulesByProfile = new Map();
  const createGame = async (fen, variant) => { if (!initialized.has(variant)) { await native.initVariantRules(variant); initialized.add(variant); } return new native.VariantGame(fen, variant); };
  try {
    save();
    for (const item of comparison.newlyAccepted) {
      if (controller.signal.aborted) { report.stopped = true; break; }
      const snapshot = profiles.get(item.profileHash), profile = require('../src/design-options').getPlayableProfile(snapshot.variant);
      if (!rulesByProfile.has(profile.hash)) rulesByProfile.set(profile.hash,
        require('../src/gated-fen').canonicalGatedRules(await require('../dist/balance-rules.cjs').createMatchRules({ profile })));
      console.log(`Independent line ${report.results.length + 1}/${comparison.newlyAccepted.length}: ${item.key.slice(0, 12)}.`);
      const row = await auditCase({ item, result: comparison.byKey.get(item.key).result,
        strict: reference.byKey.get(item.key).result, profile, rules: rulesByProfile.get(profile.hash), createGame,
        settings: identity.settings, signal: controller.signal });
      report.results.push(row); save(); console.log(`  ${row.status}; ${row.checks.length} solver turns, ${(row.wallMs / 1000).toFixed(2)}s.`);
      if (row.status === 'MISMATCH') throw new Error('A displayed solver turn is not independently unique within its remaining bound.');
    }
  } catch (error) { if (error.name !== 'AbortError') throw error; report.stopped = true; }
  finally { try { save(); } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); unlock(); } }
  return { prefix, report };
}
if (require.main === module) main().catch(error => { console.error(`Independent line uniqueness: ${error.message}`); process.exitCode = 1; });
module.exports = { FORMAT, HELP, parseArgs, readBounded, loadComparison, rootMove, checkUniqueness, render, auditCase, main };
