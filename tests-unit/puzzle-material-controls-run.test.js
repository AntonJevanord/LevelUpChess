'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { selectCoherentDepth, exactCentipawnGap } = require('../scripts/puzzles/multipv-uci');
const { METHOD } = require('../scripts/puzzles/material-bound-probe');
const controls = require('../scripts/puzzles/material-controls-run');

let loaded;
test.before(async () => { loaded = await require('../scripts/verify-material-controls').load(); });

function rows(out, file) {
  const target = path.join(out, file);
  return fs.existsSync(target) ? fs.readFileSync(target, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : [];
}
const clone = value => JSON.parse(JSON.stringify(value));
function archivedPositive() {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.resolve(__dirname,
    '../experiments/puzzles/results/material-controls-001.report.json.gz')))).results[0];
}
function exactComparison(archived) {
  const result = clone(archived.relevance);
  // Synthetic negative protocol receipt; the positive certificate remains real.
  result.proof = { method: METHOD, status: 'no-material-win', candidateOnly: false,
    rootUniquenessAudited: false, minimalLengthAudited: false, requestedMoves: 1,
    nodes: 1, elapsedMs: 1, metrics: { requestedBound: 1, boundsEntered: [1] } };
  return result;
}
function rewriteRows(out, file, mutate) {
  const records = rows(out, file); mutate(records);
  fs.writeFileSync(path.join(out, file), records.map(row => {
    const { hash, ...body } = row;
    return JSON.stringify({ ...body, hash: createHash('sha256').update(JSON.stringify(body)).digest('hex') });
  }).join('\n') + '\n');
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-material-controls-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const enginePath = path.join(root, 'controlled-native'); fs.writeFileSync(enginePath, 'controlled native for material tests');
  const calls = { starts: 0, closes: 0, clears: 0, screens: [], proofs: [] };
  class Engine {
    async start() { calls.starts++; }
    async close() { calls.closes++; }
    async newGame() { calls.clears++; }
    async pieceValues() {
      const pieces = {};
      for (const allocation of loaded.profile.registry.allocations) {
        const prior = loaded.profile.evaluation.pieceValues[allocation.id];
        const values = Object.fromEntries(['rawMg', 'captureMg', 'evalMg', 'rawEg', 'captureEg', 'evalEg']
          .map(key => [key, prior[key.endsWith('Mg') ? 'mg' : 'eg']]));
        pieces[allocation.letter] = values; pieces[allocation.letter.toUpperCase()] = values;
      }
      return { pieces };
    }
    async perft({ fen }) {
      const board = loaded.rules.createBoard(fen);
      try { return board.moves(); } finally { board.dispose(); }
    }
    async searchMultiPV(request) {
      calls.screens.push(request);
      const history = request.moves || [];
      const item = loaded.cases.find(row => row.initialFen === request.fen && isDeepStrictEqual(row.initialMoves, history));
      assert(item, 'native search retains the complete declared starting history');
      const board = loaded.rules.createBoard(request.fen); let legal;
      try { for (const move of history) assert(board.push(move)); legal = board.moves(); } finally { board.dispose(); }
      const selected = [item.pv[0], ...legal.filter(move => move !== item.pv[0])].slice(0, request.multipv);
      const rawLines = selected.map((move, index) => `info depth 12 multipv ${index + 1} score cp ${500 - index * 150} nodes ${request.nodes} time 1 pv ${move}`);
      const snapshot = selectCoherentDepth(rawLines, Math.min(request.multipv, legal.length), selected[0]);
      return { requestedMultiPV: request.multipv, expectedVariations: Math.min(request.multipv, legal.length),
        nodeBudget: request.nodes, bestmove: selected[0], elapsedMs: 1, ...snapshot,
        gap: exactCentipawnGap(snapshot), rawLines };
    }
  }
  const boundProof = async options => {
    calls.proofs.push(options);
    return { status: 'unproven', reason: 'proof-node-limit', method: METHOD,
      nodes: options.nodeLimit + 1, elapsedMs: 1, candidateOnly: options.rootMoves !== undefined,
      rootUniquenessAudited: false, minimalLengthAudited: false, requestedMoves: options.moves,
      ...(options.rootMoves ? { rootMoves: options.rootMoves } : {}),
      metrics: { requestedBound: options.moves, boundsEntered: [options.moves] } };
  };
  const dependencies = { loadCases: async () => loaded, Engine, boundProof, enginePath,
    legacyProof: async options => {
      calls.proofs.push(options);
      return { status: 'unproven', reason: 'proof-node-limit', nodes: options.nodeLimit + 1, elapsedMs: 1 };
    } };
  return { root, out: path.join(root, 'run'), enginePath, calls, dependencies };
}

test('CLI keeps native and proof budgets separate and freezes settings on resume', () => {
  const defaults = { ...controls.DEFAULTS, ...controls.parseArgs(['--out', 'new-output']) };
  assert.equal(defaults.proofMs, 60000); assert.equal(defaults.proofNodes, 10000);
  assert.equal(defaults.nodes, 1000000); assert.equal(defaults.threads, 1);
  const zero = controls.parseArgs(['--out', 'new-output', '--proof-ms', '0']);
  assert.equal(zero.proofMs, 0, 'node-only proof is explicit');
  assert.equal(controls.parseArgs(['--resume', 'owned', '--stop-after', '1']).stopAfter, 1);
  for (const args of [[], ['--out', 'o', '--resume', 'o'], ['--out', 'o', '--proof-nodes', '0'],
    ['--out', 'o', '--nodes', '0'], ['--out', 'o', '--threads', '0'], ['--out', 'o', '--stop-after', '0'],
    ['--resume', 'o', '--proof-ms', '60000'], ['--check', '--analysis-only'], ['--out', 'o', '--proof-ms', '1.5']]) {
    assert.throws(() => controls.parseArgs(args), undefined, JSON.stringify(args));
  }
});

test('all seven native screens persist before proofs; a stopped stage resumes without repeating completed work', async t => {
  const f = fixture(t), base = { out: f.out, log() {} };
  const first = await controls.run({ ...base, analysisOnly: true }, f.dependencies);
  assert.equal(rows(f.out, 'screens.jsonl').length, 7); assert.equal(rows(f.out, 'proofs.jsonl').length, 0);
  assert.equal(f.calls.screens.length, 7); assert.equal(f.calls.proofs.length, 0); assert.equal(f.calls.closes, 1);
  for (const request of f.calls.screens) { assert.equal(request.multipv, 3); assert.equal(request.nodes, 1000000); }
  const savedScreens = fs.readFileSync(path.join(f.out, 'screens.jsonl'));
  await controls.run({ ...base, resume: true, stopAfter: 1 }, f.dependencies);
  assert.equal(rows(f.out, 'proofs.jsonl').length, 1); assert.equal(f.calls.proofs.length, 1);
  const result = await controls.run({ ...base, resume: true }, f.dependencies);
  assert.equal(rows(f.out, 'proofs.jsonl').length, 19);
  assert.equal(f.calls.proofs.length, 12, 'seven full, one legacy and four restricted questions');
  assert.equal(f.calls.screens.length, 7); assert.equal(f.calls.closes, 1);
  assert(fs.readFileSync(path.join(f.out, 'screens.jsonl')).equals(savedScreens));
  const stages = rows(f.out, 'proofs.jsonl');
  assert.equal(stages.filter(row => row.mode === 'relevance' && row.result.status === 'skipped').length, 7);
  assert(stages.every(row => row.strategyCertificateReplayed === false));
  assert(stages.every(row => row.fullRootUniquenessAudited === false));
  assert.equal(fs.existsSync(path.join(f.out, 'puzzles.json')), false, 'diagnostic unknowns never become a puzzle pack');
  const journal = fs.readFileSync(path.join(f.out, 'proofs.jsonl'));
  await controls.run({ ...base, resume: true }, f.dependencies);
  assert.equal(f.calls.proofs.length, 12); assert.equal(f.calls.screens.length, 7);
  assert(fs.readFileSync(path.join(f.out, 'proofs.jsonl')).equals(journal));
  assert(first && result);
});

test('screen receipt or engine changes reject resume before further proof work', async t => {
  const f = fixture(t), base = { out: f.out, log() {} };
  await controls.run({ ...base, analysisOnly: true }, f.dependencies);
  const file = path.join(f.out, 'screens.jsonl'), original = fs.readFileSync(file), records = rows(f.out, 'screens.jsonl');
  records[0].receipt.settings.nodes--;
  const { hash, ...body } = records[0]; records[0].hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  fs.writeFileSync(file, records.map(JSON.stringify).join('\n') + '\n');
  const tampered = fs.readFileSync(file);
  await assert.rejects(controls.run({ ...base, resume: true }, f.dependencies));
  assert(fs.readFileSync(file).equals(tampered)); assert.equal(f.calls.proofs.length, 0);
  fs.writeFileSync(file, original); fs.appendFileSync(f.enginePath, 'changed binary');
  await assert.rejects(controls.run({ ...base, resume: true }, f.dependencies));
  assert.equal(f.calls.proofs.length, 0); assert.equal(f.calls.screens.length, 7);
});

test('Ctrl+C during a proof retains the earlier stage and repeats only the interrupted question', async t => {
  const f = fixture(t), controller = new AbortController(); let interrupt = true;
  f.dependencies.legacyProof = async options => {
    f.calls.proofs.push(options);
    if (interrupt) { controller.abort(); throw Object.assign(new Error('controlled interruption'), { name: 'AbortError' }); }
    return { status: 'unproven', reason: 'proof-node-limit', nodes: options.nodeLimit + 1, elapsedMs: 1 };
  };
  const paused = await controls.run({ out: f.out, signal: controller.signal, log() {} }, f.dependencies);
  assert.equal(paused.state, 'paused');
  assert.equal(rows(f.out, 'proofs.jsonl').length, 1); assert.equal(rows(f.out, 'screens.jsonl').length, 7);
  const first = rows(f.out, 'proofs.jsonl')[0]; assert.equal(first.mode, 'full');
  interrupt = false;
  const result = await controls.run({ out: f.out, resume: true, log() {} }, f.dependencies);
  assert.equal(result.state, 'complete'); assert.equal(rows(f.out, 'proofs.jsonl').length, 19);
  assert.equal(rows(f.out, 'proofs.jsonl').filter(row => row.id === first.id).length, 1);
  assert.equal(f.calls.screens.length, 7); assert.equal(f.calls.proofs.length, 13);
});

test('native mismatch leaves no durable screen and always closes the analysis engine', async t => {
  const f = fixture(t), Parent = f.dependencies.Engine;
  f.dependencies.Engine = class extends Parent {
    async perft(options) { return (await super.perft(options)).slice(1); }
  };
  await assert.rejects(controls.run({ out: f.out, log() {} }, f.dependencies));
  assert.equal(rows(f.out, 'screens.jsonl').length, 0); assert.equal(rows(f.out, 'proofs.jsonl').length, 0);
  assert.equal(f.calls.closes, 1);
});

test('node-only limits never silently substitute a legacy watchdog', async t => {
  const f = fixture(t);
  await controls.run({ out: f.out, proofMs: 0, log() {} }, f.dependencies);
  const stages = rows(f.out, 'proofs.jsonl');
  assert.equal(stages.length, 19); assert.equal(f.calls.proofs.length, 11);
  assert(f.calls.proofs.every(options => options.timeLimitMs === 0));
  const legacy = stages.find(row => row.mode === 'legacy');
  assert.equal(legacy.result.status, 'skipped'); assert.equal(legacy.result.reason, 'legacy-watchdog-required');
});

test('changed implementation or rules receipts reject resume without rewriting prior results', async t => {
  const f = fixture(t);
  f.dependencies.implementationReceipt = () => ({ implementations: [{ file: 'fixture.js', sha256LF: 'a'.repeat(64) }], rulesBinaries: [] });
  await controls.run({ out: f.out, analysisOnly: true, log() {} }, f.dependencies);
  const file = path.join(f.out, 'screens.jsonl'), saved = fs.readFileSync(file);
  f.dependencies.implementationReceipt = () => ({ implementations: [{ file: 'fixture.js', sha256LF: 'b'.repeat(64) }], rulesBinaries: [] });
  await assert.rejects(controls.run({ out: f.out, resume: true, log() {} }, f.dependencies));
  assert(fs.readFileSync(file).equals(saved)); assert.equal(f.calls.proofs.length, 0);
});

test('a proof for an easier goal is rejected before persistence or relevance', async t => {
  const f = fixture(t), archived = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.resolve(__dirname,
    '../experiments/puzzles/results/material-controls-001.report.json.gz')))).results[0];
  const proof = JSON.parse(JSON.stringify(archived.full)); proof.goal.minimumGain = 100;
  f.dependencies.boundProof = async () => proof;
  let relevance = 0; f.dependencies.classifyRelevance = async () => { relevance++; return archived.relevance; };
  await assert.rejects(controls.run({ out: f.out, log() {} }, f.dependencies));
  assert.equal(rows(f.out, 'proofs.jsonl').length, 0); assert.equal(relevance, 0);
});

test('a full positive is independently replayed before its relevance check; later unknowns stay diagnostic', async t => {
  const f = fixture(t), archived = archivedPositive(), limited = f.dependencies.boundProof;
  let replayed = 0, relevance = 0;
  f.dependencies.boundProof = async options => options.fen === loaded.cases[0].fen ? clone(archived.full) : limited(options);
  f.dependencies.legacyProof = async () => clone(archived.legacy);
  f.dependencies.replay = async puzzle => {
    assert.equal(puzzle.initialFen, loaded.cases[0].initialFen);
    assert.deepEqual(puzzle.initialMoves, loaded.cases[0].initialMoves);
    assert.equal(puzzle.goal.minimumGain, 200); assert.equal(puzzle.goal.settlePlies, 4);
    assert.equal(puzzle.solution.move, 'd7b5'); replayed++;
    return require('../src/puzzle-data').replayPuzzle(puzzle, { createGame: loaded.createGame });
  };
  f.dependencies.classifyRelevance = async ({ puzzle, nodeLimit, timeLimitMs, profile }) => {
    assert(replayed > 0); assert.equal(puzzle.solution.move, 'd7b5'); assert.equal(profile.hash, loaded.profile.hash);
    assert.equal(nodeLimit, 10000); assert.equal(timeLimitMs, 60000); relevance++;
    return exactComparison(archived);
  };
  await controls.run({ out: f.out, log() {} }, f.dependencies);
  assert.equal(relevance, 1); assert(replayed >= 2);
  const positive = rows(f.out, 'proofs.jsonl').find(row => row.caseId === 'archived-positive' && row.mode === 'full');
  assert.equal(positive.result.status, 'proved'); assert.equal(positive.strategyCertificateReplayed, true);
  assert.equal(positive.fullRootUniquenessAudited, true);
  assert.equal(fs.existsSync(path.join(f.out, 'puzzles.json')), false, 'the laptop benchmark does not export puzzles');
});

test('a rehashed capped one-move answer cannot occupy a two-move proof stage', async t => {
  const f = fixture(t);
  await controls.run({ out: f.out, log() {} }, f.dependencies);
  rewriteRows(f.out, 'proofs.jsonl', records => {
    const row = records.find(row => row.caseId === 'authored-03' && row.mode === 'full');
    assert.equal(row.requestedMoves, 2); assert.equal(row.result.status, 'unproven');
    row.result.requestedMoves = 1;
  });
  const file = path.join(f.out, 'proofs.jsonl'), saved = fs.readFileSync(file), calls = f.calls.proofs.length;
  await assert.rejects(controls.run({ out: f.out, resume: true, log() {} }, f.dependencies));
  assert(fs.readFileSync(file).equals(saved)); assert.equal(f.calls.proofs.length, calls);
});

test('a rehashed exclusive classification cannot carry a positive ordinary-movement proof', async t => {
  const f = fixture(t), archived = archivedPositive(), limited = f.dependencies.boundProof;
  f.dependencies.boundProof = async options => options.fen === loaded.cases[0].fen ? clone(archived.full) : limited(options);
  f.dependencies.legacyProof = async () => clone(archived.legacy);
  f.dependencies.classifyRelevance = async () => exactComparison(archived);
  await controls.run({ out: f.out, log() {} }, f.dependencies);
  rewriteRows(f.out, 'proofs.jsonl', records => {
    const row = records.find(row => row.caseId === 'archived-positive' && row.mode === 'relevance');
    assert.equal(row.result.classification, 'exclusive'); assert.equal(row.result.proof.status, 'no-material-win');
    row.result.proof.status = 'proved';
  });
  const file = path.join(f.out, 'proofs.jsonl'), saved = fs.readFileSync(file);
  await assert.rejects(controls.run({ out: f.out, resume: true, log() {} }, f.dependencies));
  assert(fs.readFileSync(file).equals(saved));
});

test('output guarding preserves existing owned runs and archived evidence', t => {
  const f = fixture(t), owned = path.join(f.root, 'old-miner'); fs.mkdirSync(owned);
  fs.writeFileSync(path.join(owned, 'mining.json'), '{}');
  assert.throws(() => controls.assertOutput(path.join(owned, 'nested'), false));
  assert.throws(() => controls.assertOutput(path.resolve(__dirname, '../experiments/puzzles/results/new-material-run'), false));
  const foreign = path.join(f.root, 'foreign'); fs.mkdirSync(foreign); fs.writeFileSync(path.join(foreign, 'keep.txt'), 'kept');
  assert.throws(() => controls.assertOutput(foreign, false));
  assert.equal(fs.readFileSync(path.join(foreign, 'keep.txt'), 'utf8'), 'kept');
});
