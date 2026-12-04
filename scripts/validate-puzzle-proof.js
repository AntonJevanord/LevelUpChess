#!/usr/bin/env node
'use strict';

// Reuse owner-bound historical conclusions, not old timing, as a regression
// oracle. No Stockfish searches, source edits or puzzle exports take place.
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { isDeepStrictEqual } = require('node:util');
const benchmark = require('./benchmark-puzzle-proof');
const { sha, loadInput, newOutput, measuredRules, canonicalTree } = benchmark;
const ROOT = path.resolve(__dirname, '..');
const FORMAT = 'levelup-puzzle-proof-validation-v1';
const CONCLUSIVE = new Set(['proved', 'ambiguous', 'too-short', 'no-forced-mate']);
const HELP = `Validate the selected mate verifier against completed study decisions

  npm.cmd run puzzles:proof-validate -- --run STUDY --out NEW_DIRECTORY
  npm.cmd run puzzles:proof-validate -- --run STUDY --resume OUTPUT_DIRECTORY

Repeat --run for additional inactive v3 studies. All saved mate decisions and
ordinary-movement proof comparisons are included; exact duplicate questions
are checked once. --proof-nodes defaults to 1000000; --proof-ms defaults to 0
(node-only). --limit optionally selects the first N questions by saved cost.
Resume must repeat the original inputs and limits. Ctrl+C saves completed cases.
Historical caps are informational, never conclusive reference answers. This
checks correctness and current cost, not matched-machine historical speed.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { runs: [], proofNodes: 1000000, proofMs: 0, limit: 0 }, seen = new Set();
  const numbers = { 'proof-nodes': ['proofNodes', 1, 10000000], 'proof-ms': ['proofMs', 0, 600000], limit: ['limit', 1, 10000] };
  for (let i = 0; i < args.length; i++) {
    const key = args[i]?.slice(2);
    if (!args[i]?.startsWith('--') || seen.has(key) && key !== 'run') throw new Error('Invalid or repeated validation option.');
    seen.add(key); const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error('Validation option needs a value.');
    if (key === 'run') options.runs.push(value);
    else if (['out', 'resume'].includes(key)) options[key] = value;
    else if (numbers[key]) {
      const [name, min, max] = numbers[key];
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || +value < min || +value > max) throw new Error(`Invalid --${key} limit.`);
      options[name] = +value;
    } else throw new Error('Unknown validation option.');
  }
  if (!options.runs.length || [options.out, options.resume].filter(Boolean).length !== 1) throw new Error('Select --run and one of --out or --resume.');
  return options;
}
function selectCases(inputs) {
  const cases = new Map();
  const add = (input, row, mode, expected, request, solution) => {
    const question = { mode, profileHash: row.provenance.profileHash, ...request }, key = sha(question);
    const reference = { sourceOwnerHash: input.owner.hash, rowId: row.id, proof: expected, ...(solution ? { solution } : {}) };
    if (!cases.has(key)) cases.set(key, { key, ...question, hints: mode === 'main' ? { preferredMoves: row.search?.move ? [row.search.move] : [], pv: (row.search?.pv || []).slice(0, 32) } : {}, references: [] });
    const item = cases.get(key);
    for (const other of item.references) if (CONCLUSIVE.has(other.proof.status) && CONCLUSIVE.has(expected.status)
      && (other.proof.status !== expected.status || expected.status === 'proved' && other.proof.moves !== expected.moves)) throw new Error('Conflicting historical conclusions for the same question.');
    item.references.push(reference);
  };
  for (const input of inputs) for (const row of input.rows) {
    const p = row.provenance;
    if (row.proof?.goal === 'mate') add(input, row, 'main', row.proof,
      { initialFen: p.initialFen, initialMoves: p.initialMoves, fen: p.fen, solverColor: p.solverColor,
        minMoves: input.owner.settings.minMoves, maxMoves: input.owner.settings.maxMoves }, row.puzzle?.solution);
    if (row.puzzle?.goal.type === 'mate' && row.relevance?.proof) add(input, row, 'ordinary', row.relevance.proof,
      { initialFen: row.puzzle.fen, initialMoves: [], fen: row.puzzle.fen, solverColor: row.puzzle.solverColor,
        minMoves: 1, maxMoves: row.puzzle.goal.moves });
  }
  const cost = item => Math.min(...item.references.map(r => r.proof.nodes ?? Infinity));
  return [...cases.values()].sort((a, b) => cost(a) - cost(b) || a.key.localeCompare(b.key));
}
function compare(item, result) {
  if (!CONCLUSIVE.has(result.status)) return 'limited';
  const refs = item.references.filter(ref => CONCLUSIVE.has(ref.proof.status));
  if (!refs.length) return 'new conclusion';
  for (const ref of refs) {
    if (ref.proof.status !== result.status || result.status === 'proved' && (ref.proof.moves !== result.moves
      || ref.solution && !isDeepStrictEqual(canonicalTree(ref.solution), canonicalTree(result.solution)))) return 'MISMATCH';
  }
  return 'match';
}
function render(report) {
  const counts = {}; for (const row of report.results) counts[row.agreement] = (counts[row.agreement] || 0) + 1;
  return ['# Mate-verifier reference validation', '', `${report.results.length}/${report.selected.length} questions completed. ${JSON.stringify(counts)}.`, '',
    'The original outcomes are reused from hashed, owner-bound study rows. Current and historical timing come from different runs/machines and are not a speedup benchmark. Main questions retain their complete source prefix; ordinary-movement questions start at the unchanged puzzle root, as in the original relevance policy.', '',
    '| Question | Mode | Expected | Selected result | Agreement | Seconds | Work visits |', '| --- | --- | --- | --- | --- | ---: | ---: |',
    ...report.results.map(row => `| ${row.key.slice(0, 12)} | ${row.mode} | ${row.expected.join(', ')} | ${row.result.status} | ${row.agreement} | ${(row.wallMs / 1000).toFixed(3)} | ${row.result.nodes} |`), '',
    'All returned certificates are replayed through the trusted playable rules with every legal defense. Ambiguity/no-mate correctness is checked against prior conclusive exhaustive results. Caps remain unknown. This corpus is Pegasus-heavy; rule-boundary unit fixtures provide separate coverage and this audit does not validate material proofs or collect new puzzles.', ''].join('\n');
}
async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args); if (options.help) { console.log(HELP); return; }
  const inputs = options.runs.map(loadInput), profiles = new Map(inputs.flatMap(input => [...input.profiles]));
  const all = selectCases(inputs), selected = options.limit ? all.slice(0, options.limit) : all;
  if (!selected.length) throw new Error('No proof questions found.');
  for (const item of selected) if (!profiles.has(item.profileHash)) throw new Error('Missing archived profile.');
  const out = path.resolve(options.out || options.resume);
  for (const input of inputs) if (out === input.root || out.startsWith(input.root + path.sep) || input.root.startsWith(out + path.sep)) throw new Error('Keep validation output separate from its sources.');
  const implementations = ['scripts/validate-puzzle-proof.js', 'scripts/benchmark-puzzle-proof.js', 'scripts/puzzles/mate-proof.js',
    'scripts/puzzles/mate-proof-optimized.js', 'scripts/puzzles/variant-relevance.js', 'src/gated-fen.js', 'src/puzzle-data.js', 'dist/balance-rules.cjs', 'dist/rules-node.cjs',
    path.relative(ROOT, require.resolve('ffish-es6')), path.relative(ROOT, path.join(path.dirname(require.resolve('ffish-es6')), 'ffish.wasm'))]
    .map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) }));
  const identity = { format: FORMAT, inputs: inputs.map(input => ({ sourceOwnerHash: input.owner.hash, files: input.inventory })),
    implementations, proofNodes: options.proofNodes, proofMs: options.proofMs, selected: selected.map(item => item.key) };
  let report;
  if (options.resume) {
    if (fs.lstatSync(out).isSymbolicLink() || fs.lstatSync(path.join(out, 'validation.json')).isSymbolicLink()) throw new Error('Use ordinary validation files.');
    report = JSON.parse(fs.readFileSync(path.join(out, 'validation.json')));
    const { hash, ...payload } = report;
    if (sha(payload) !== hash || !isDeepStrictEqual(report.identity, identity)) throw new Error('Validation inputs, implementation or limits changed.');
  } else { newOutput(out, inputs[0].root); report = { schemaVersion: 1, createdAt: new Date().toISOString(), identity, selected, results: [] }; }
  const unlock = require('./balance/storage').acquireLock(out, sha(identity), '.proof-validation.lock');
  const controller = new AbortController(), stop = () => controller.abort(); process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const save = () => {
    inputs.forEach(input => input.verify()); delete report.hash; report.hash = sha(report);
    fs.writeFileSync(path.join(out, 'validation.json'), JSON.stringify(report, null, 2) + '\n');
    fs.writeFileSync(path.join(out, 'validation.md'), render(report));
  };
  const model = require('../src/puzzle-data'), native = require('../dist/rules-node.cjs'), initialized = new Set(), rulesByKey = new Map();
  const createGame = async (fen, variant) => { if (!initialized.has(variant)) { await native.initVariantRules(variant); initialized.add(variant); } return new native.VariantGame(fen, variant); };
  try {
    save(); const done = new Set(report.results.map(row => row.key));
    for (const item of selected) {
      if (done.has(item.key)) continue;
      if (controller.signal.aborted) break;
      const snapshot = profiles.get(item.profileHash), profile = require('../src/design-options').getPlayableProfile(snapshot.variant), ruleKey = item.mode + item.profileHash;
      if (!rulesByKey.has(ruleKey)) rulesByKey.set(ruleKey, item.mode === 'main'
        ? require('../src/gated-fen').canonicalGatedRules(await require('../dist/balance-rules.cjs').createMatchRules({ profile }))
        : await require('./puzzles/variant-relevance').createOrdinaryRules(profile));
      const measured = measuredRules(rulesByKey.get(ruleKey)), start = performance.now();
      console.log(`Validation ${report.results.length + 1}/${selected.length}: ${item.mode} ${item.key.slice(0, 12)} (${item.references.map(ref => ref.proof.status).join('/')}).`);
      const result = await require('./puzzles/mate-proof-optimized').proveMateOptimized({ ...item, ...item.hints,
        rules: measured.rules, nodeLimit: options.proofNodes, timeLimitMs: options.proofMs, signal: controller.signal });
      const captured = { key: item.key, mode: item.mode, expected: [...new Set(item.references.map(ref => ref.proof.status))], result,
        wallMs: performance.now() - start, ruleCalls: measured.calls, agreement: compare(item, result) };
      if (result.status === 'proved') {
        if (item.mode === 'ordinary') {
          if (!require('./puzzles/variant-relevance').recordedMateWorks(rulesByKey.get(ruleKey), { ...item, solution: result.solution })) throw new Error('Invalid ordinary mating certificate.');
          captured.certificateReplay = { allLegalDefenses: true, method: 'ordinary-tree-replay' };
        } else {
          const game = await model.createPuzzleGame({ ...item, variant: profile.variant }, createGame);
          try { captured.certificateReplay = model.inspectTree(game, result.solution, item.solverColor); } finally { game.dispose?.(); }
          if (captured.certificateReplay.moves !== result.moves) throw new Error('Certificate length mismatch.');
        }
      }
      report.results.push(captured); save(); console.log(`  ${result.status}: ${captured.agreement}, ${(captured.wallMs / 1000).toFixed(2)}s.`);
      if (captured.agreement === 'MISMATCH') throw new Error('Conclusive verification mismatch.');
    }
  } catch (error) { if (error.name !== 'AbortError') throw error; }
  finally { try { save(); } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); unlock(); } }
  return report;
}
if (require.main === module) main().catch(error => { console.error(`Proof validation: ${error.message}`); process.exitCode = 1; });
module.exports = { FORMAT, HELP, parseArgs, selectCases, compare, render, main };
