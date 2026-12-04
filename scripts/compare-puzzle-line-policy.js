#!/usr/bin/env node
'use strict';

// A separate policy trial: old decisions and implementation files stay intact.
// Worker threads isolate each WASM rules module; no native search is started.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { performance } = require('node:perf_hooks');
const { isDeepStrictEqual } = require('node:util');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { sha, loadInput, newOutput, measuredRules } = require('./benchmark-puzzle-proof');
const referenceValidation = require('./validate-puzzle-proof');
const ROOT = path.resolve(__dirname, '..');
const FORMAT = 'levelup-puzzle-played-line-comparison-v1';
const DEFAULT_REFERENCE = path.join(ROOT, 'experiments/puzzles/results/pegasus-proof-validation-001.json.gz');
const HELP = `Compare unique-played-line mate proofs with a completed strict audit

  node scripts/compare-puzzle-line-policy.js --run STUDY --run OTHER_STUDY --out NEW_DIRECTORY

Options:
  --reference FILE    Completed strict validation JSON or gzip (default archived Pegasus audit)
  --proof-nodes N     Work visits per question (default 1000000)
  --proof-ms N        Proof clock; 0 means node-only (default 0)
  --jobs N            Isolated rule/proof workers, 1–4 (default 2)
  --subset all|changed|positive  All questions, later ambiguities, or proved mates
  --limit N           First N selected questions (optional)

Inputs must match the reference's complete owner-bound questions, profiles,
histories and recorded PV ordering hints. No games, native screens or puzzle
packs are produced. Every returned certificate covers all legal defenses;
its separately selected display line must be structurally valid and full length.
Limits stay unknown. Ctrl+C saves completed cases; use a new output to retry.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const value = { runs: [], reference: DEFAULT_REFERENCE, proofNodes: 1000000, proofMs: 0, jobs: 2, subset: 'all', limit: 0 }, seen = new Set();
  const numbers = { 'proof-nodes': ['proofNodes', 1, 10000000], 'proof-ms': ['proofMs', 0, 600000], jobs: ['jobs', 1, 4], limit: ['limit', 1, 10000] };
  for (let i = 0; i < args.length; i++) {
    const flag = args[i], key = flag?.slice(2), next = args[++i];
    if (!flag?.startsWith('--') || seen.has(key) && key !== 'run' || !next || next.startsWith('--')) throw new Error('Invalid, repeated or missing policy-comparison option.');
    seen.add(key);
    if (key === 'run') value.runs.push(next);
    else if (['reference', 'out'].includes(key)) value[key] = next;
    else if (key === 'subset') { if (!['all', 'changed', 'positive'].includes(next)) throw new Error('Choose subset all, changed or positive.'); value.subset = next; }
    else if (numbers[key]) {
      const [name, min, max] = numbers[key];
      if (!/^\d+$/.test(next) || !Number.isSafeInteger(+next) || +next < min || +next > max) throw new Error(`Invalid --${key} limit.`);
      value[name] = +next;
    } else throw new Error('Unknown policy-comparison option.');
  }
  if (!value.runs.length || !value.out) throw new Error('Choose repeated --run directories and --out.');
  return value;
}
function loadReference(file, inputs) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024 * 1024) throw new Error('Use an ordinary, bounded reference file.');
  const raw = fs.readFileSync(file), decoded = file.endsWith('.gz') ? zlib.gunzipSync(raw, { maxOutputLength: 64 * 1024 * 1024 }) : raw;
  const report = JSON.parse(decoded), { hash, ...body } = report;
  if (hash !== sha(body) || report.identity?.format !== 'levelup-puzzle-proof-validation-v1'
    || !Array.isArray(report.selected) || !Array.isArray(report.results) || report.selected.length !== report.results.length) throw new Error('The strict reference is incomplete or its checksum changed.');
  const receipts = inputs.map(input => ({ sourceOwnerHash: input.owner.hash, files: input.inventory }));
  const selected = referenceValidation.selectCases(inputs);
  if (!isDeepStrictEqual(receipts, report.identity.inputs) || !isDeepStrictEqual(selected, report.selected)) throw new Error('Reference source receipts or complete proof questions differ; repeat its original source order.');
  const byKey = new Map(report.results.map(row => [row.key, row]));
  if (byKey.size !== selected.length) throw new Error('The strict reference has duplicate questions.');
  for (const item of selected) {
    const row = byKey.get(item.key);
    if (!row || !['proved', 'ambiguous', 'too-short', 'no-forced-mate'].includes(row.result?.status)
      || referenceValidation.compare(item, row.result) !== row.agreement || !['match', 'new conclusion'].includes(row.agreement)) throw new Error('The strict reference contains a limited or inconsistent answer.');
  }
  return { report, selected, byKey, receipt: { file: path.basename(file), sha256: sha(raw), rawSha256: sha(decoded), hash } };
}
function selectQuestions(reference, options) {
  const selected = reference.selected.filter(item => {
    const old = reference.byKey.get(item.key).result;
    return options.subset === 'all' || options.subset === 'positive' && old.status === 'proved'
      || options.subset === 'changed' && old.status === 'ambiguous' && old.ambiguity?.ply > 0;
  });
  return options.limit ? selected.slice(0, options.limit) : selected;
}
function comparison(previous, result) {
  if (result.status === 'unproven') return 'limited';
  if (!['proved', 'ambiguous', 'too-short', 'no-forced-mate'].includes(result.status)) return 'MISMATCH';
  if (previous.status === 'proved') return result.status === 'proved' && result.moves === previous.moves ? 'retained unique mate' : 'MISMATCH';
  if (previous.status === 'ambiguous' && previous.ambiguity?.ply > 0) return result.status === 'proved'
    ? 'accepted by played-line policy' : result.status === 'ambiguous' ? 'still ambiguous' : 'MISMATCH';
  return result.status === previous.status ? 'retained rejection' : 'MISMATCH';
}
function branching(tree) {
  const result = { solverPositions: 0, totalDefensiveReplies: 0, maxRepliesAtSolverNode: 0, matingLeaves: 0 };
  const visit = node => {
    result.solverPositions++;
    if (!node.replies.length) { result.matingLeaves++; return; }
    result.totalDefensiveReplies += node.replies.length;
    result.maxRepliesAtSolverNode = Math.max(result.maxRepliesAtSolverNode, node.replies.length);
    for (const reply of node.replies) visit(reply.next);
  };
  visit(tree); return result;
}
function render(report) {
  const counts = {}; for (const row of report.results) counts[row.comparison] = (counts[row.comparison] || 0) + 1;
  return ['# Unique played-line policy comparison', '', `${report.results.length}/${report.selected.length} questions completed${report.stopped ? ' (paused)' : ''}. ${JSON.stringify(counts)}.`, '',
    `Per question: ${report.identity.settings.proofNodes} work visits; ${report.identity.settings.proofMs ? report.identity.settings.proofMs + ' ms' : 'node-only'}; ${report.identity.settings.jobs} isolated workers.`, '',
    'Mate existence still covers every legal defense. Only the root and the full-length displayed solver line require unique winning moves; unplayed defensive branches may have multiple winning solver moves. The original strict decisions remain unchanged. This is a policy comparison, not a matched-time algorithm benchmark or a human difficulty rating.', '',
    '| Question | Mode | Strict | Played-line result | Comparison | Seconds | Visits | Display solver moves | Defensive replies | Mating leaves |',
    '| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',
    ...report.results.map(row => `| ${row.key.slice(0, 12)} | ${row.mode} | ${row.previous.status} | ${row.result.status}${row.result.reason ? ' / ' + row.result.reason : ''} | ${row.comparison} | ${(row.wallMs / 1000).toFixed(3)} | ${row.result.nodes} | ${row.result.displayLine ? Math.ceil(row.result.displayLine.length / 2) : '—'} | ${row.branching?.totalDefensiveReplies ?? '—'} | ${row.branching?.matingLeaves ?? '—'} |`), '',
    'Every proved certificate was replayed with its full source prefix and all legal defensive replies. Display lines were validated against that full tree. Branching counts count actual certificate paths and replies, not independent human calculations or Elo. Ordinary-movement questions start at the unchanged root. No new games, screening searches, relevance classifications, tags or exported packs are created. Capped results are unknown, not rejections.', ''].join('\n');
}

async function workerLoop() {
  const inputs = workerData.runs.map(loadInput), profiles = new Map(inputs.flatMap(input => [...input.profiles]));
  const rulesByKey = new Map(), initialized = new Set(), model = require('../src/puzzle-data'), native = require('../dist/rules-node.cjs');
  const createGame = async (fen, variant) => { if (!initialized.has(variant)) { await native.initVariantRules(variant); initialized.add(variant); } return new native.VariantGame(fen, variant); };
  let active = null, busy = false;
  parentPort.on('message', message => {
    if (message.type === 'abort') { active?.abort(); return; }
    if (message.type !== 'case' || busy) return;
    busy = true; active = new AbortController();
    (async () => {
      const item = message.item, snapshot = profiles.get(item.profileHash);
      if (!snapshot) throw new Error('A worker is missing the exact archived profile.');
      const profile = require('../src/design-options').getPlayableProfile(snapshot.variant), ruleKey = item.mode + item.profileHash;
      if (!rulesByKey.has(ruleKey)) rulesByKey.set(ruleKey, item.mode === 'main'
        ? require('../src/gated-fen').canonicalGatedRules(await require('../dist/balance-rules.cjs').createMatchRules({ profile }))
        : await require('./puzzles/variant-relevance').createOrdinaryRules(profile));
      const measured = measuredRules(rulesByKey.get(ruleKey)), started = performance.now();
      const result = await require('./puzzles/mate-proof-line').proveMateLine({ ...item, ...item.hints,
        rules: measured.rules, nodeLimit: workerData.proofNodes, timeLimitMs: workerData.proofMs, signal: active.signal });
      const captured = { key: item.key, mode: item.mode, result, wallMs: performance.now() - started, ruleCalls: measured.calls };
      if (result.status === 'proved') {
        const puzzle = { ...item, variant: profile.variant, goal: { type: 'mate', moves: result.moves },
          solution: result.solution, provenance: { proof: result } };
        const display = require('../src/puzzle-played-line').validatePlayedLine(puzzle);
        if (!isDeepStrictEqual(display, result.displayLine)) throw new Error('The proof display line was not validated.');
        if (item.mode === 'ordinary') {
          if (!require('./puzzles/variant-relevance').recordedMateWorks(rulesByKey.get(ruleKey), puzzle)) throw new Error('Invalid ordinary played-line certificate.');
          captured.certificateReplay = { allLegalDefenses: true, method: 'ordinary-tree-replay' };
        } else {
          const game = await model.createPuzzleGame(puzzle, createGame);
          try { captured.certificateReplay = model.inspectTree(game, result.solution, item.solverColor); } finally { game.dispose?.(); }
          if (captured.certificateReplay.moves !== result.moves) throw new Error('Played-line certificate length differs from its declared goal.');
        }
        captured.branching = branching(result.solution);
      }
      inputs.forEach(input => input.verify());
      parentPort.postMessage({ type: 'result', value: captured });
    })().catch(error => parentPort.postMessage({ type: error.name === 'AbortError' ? 'aborted' : 'failure', message: error.stack || error.message }))
      .finally(() => { active = null; busy = false; });
  });
  parentPort.postMessage({ type: 'ready' });
}
async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args); if (options.help) { console.log(HELP); return { help: true }; }
  const inputs = options.runs.map(loadInput), reference = loadReference(path.resolve(options.reference), inputs), selected = selectQuestions(reference, options);
  if (!selected.length) throw new Error('No questions match this policy subset.');
  const profiles = new Map(inputs.flatMap(input => [...input.profiles]));
  for (const item of selected) if (!profiles.has(item.profileHash)) throw new Error('A selected question has no archived profile.');
  const out = path.resolve(options.out);
  for (const input of inputs) if (out === input.root || out.startsWith(input.root + path.sep) || input.root.startsWith(out + path.sep)) throw new Error('Keep policy output separate from its source studies.');
  const implementations = ['scripts/compare-puzzle-line-policy.js', 'scripts/validate-puzzle-proof.js', 'scripts/benchmark-puzzle-proof.js',
    'scripts/puzzles/mate-proof-line.js', 'scripts/puzzles/mate-proof.js', 'scripts/puzzles/variant-relevance.js', 'src/puzzle-played-line.js',
    'src/gated-fen.js', 'src/puzzle-data.js', 'dist/balance-rules.cjs', 'dist/rules-node.cjs', path.relative(ROOT, require.resolve('ffish-es6')),
    path.relative(ROOT, path.join(path.dirname(require.resolve('ffish-es6')), 'ffish.wasm'))]
    .map(file => ({ file: file.split(path.sep).join('/'), sha256: sha(fs.readFileSync(path.join(ROOT, file))) }));
  newOutput(out, inputs[0].root);
  const report = { schemaVersion: 1, createdAt: new Date().toISOString(), identity: { format: FORMAT, reference: reference.receipt,
    inputs: inputs.map(input => ({ sourceOwnerHash: input.owner.hash, files: input.inventory })), implementations,
    settings: { proofNodes: options.proofNodes, proofMs: options.proofMs, jobs: options.jobs, subset: options.subset, limit: options.limit } },
    selected, results: [], stopped: false };
  const indices = new Map(selected.map((item, index) => [item.key, index])), workers = new Set();
  let cursor = 0, stopped = false;
  const save = () => {
    inputs.forEach(input => input.verify()); report.results.sort((a, b) => indices.get(a.key) - indices.get(b.key));
    delete report.hash; report.hash = sha(report);
    fs.writeFileSync(path.join(out, 'comparison.json'), JSON.stringify(report, null, 2) + '\n');
    fs.writeFileSync(path.join(out, 'comparison.md'), render(report));
  };
  const stop = () => { stopped = true; report.stopped = true; for (const worker of workers) worker.postMessage({ type: 'abort' }); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const workerJob = () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { linePolicyWorker: true, runs: options.runs.map(directory => path.resolve(directory)), proofNodes: options.proofNodes, proofMs: options.proofMs } });
    workers.add(worker); let expected = null, finished = false;
    const finish = error => { if (finished) return; finished = true; workers.delete(worker); worker.terminate().then(() => error ? reject(error) : resolve()); };
    const next = () => {
      if (stopped || cursor >= selected.length) { finish(); return; }
      expected = selected[cursor++]; console.log(`Policy question ${indices.get(expected.key) + 1}/${selected.length}: ${expected.mode} ${expected.key.slice(0, 12)}.`);
      worker.postMessage({ type: 'case', item: expected });
    };
    worker.on('message', message => {
      try {
        if (message.type === 'ready') return next();
        if (message.type === 'aborted') { finish(); return; }
        if (message.type === 'failure') { finish(new Error(message.message)); return; }
        if (message.type !== 'result' || !expected || message.value?.key !== expected.key) throw new Error('Unexpected policy-worker reply.');
        const item = message.value, previous = reference.byKey.get(item.key).result;
        item.previous = { status: previous.status, ...(previous.moves ? { moves: previous.moves } : {}),
          ...(previous.ambiguity ? { ambiguityPly: previous.ambiguity.ply } : {}) };
        item.comparison = comparison(previous, item.result); report.results.push(item); save();
        console.log(`  ${item.key.slice(0, 12)}: ${item.result.status}, ${item.comparison}, ${(item.wallMs / 1000).toFixed(2)}s.`);
        if (item.comparison === 'MISMATCH') { finish(new Error('A conclusive answer violates the played-line policy comparison.')); return; }
        next();
      } catch (error) { finish(error); }
    });
    worker.on('error', finish);
    worker.on('exit', code => { if (!finished) finish(new Error(`Policy worker exited before completing its question (${code}).`)); });
  });
  try { save(); await Promise.all(Array.from({ length: Math.min(options.jobs, selected.length) }, workerJob)); }
  catch (error) { stop(); await Promise.all([...workers].map(worker => worker.terminate())); throw error; }
  finally { try { save(); } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); } }
  return { out, report };
}
if (!isMainThread && workerData?.linePolicyWorker) workerLoop().catch(error => parentPort.postMessage({ type: 'failure', message: error.stack || error.message }));
else if (require.main === module) main().catch(error => { console.error(`Played-line comparison: ${error.message}`); process.exitCode = 1; });
module.exports = { FORMAT, HELP, DEFAULT_REFERENCE, parseArgs, loadReference, selectQuestions, comparison, branching, render, main };
