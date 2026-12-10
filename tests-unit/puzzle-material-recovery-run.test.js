'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Chess } = require('chess.js');
const model = require('../src/puzzle-data');
const run = require('../scripts/puzzles/material-recovery-run');
const { METHOD, POLICY, proveMaterialRecovery } = require('../scripts/puzzles/material-recovery-proof');
const { METHOD: RELEVANCE_METHOD, HISTORY_POLICY } = require('../scripts/puzzles/variant-relevance');
const FEN = '7k/q7/8/8/8/8/1P6/R6K w - - 0 1';
function board(fen) {
  const game = new Chess(fen);
  return { fen: () => game.fen(), turn: () => game.turn(), moves: () => model.legalUcis(game), isCheck: () => game.isCheck(),
    san: move => game.moves({ verbose: true }).find(row => model.uciOf(row) === move)?.san,
    push(move) { try { return Boolean(model.playUci(game, move)); } catch { return false; } },
    outcome: () => game.isGameOver() ? { reason: game.isCheckmate() ? 'checkmate' : 'draw', result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
    dispose() {} };
}
function read(out) {
  const file = path.join(out, 'proofs.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
}
function rehash(row) { const { hash, ...body } = row; row.hash = run.sha(body); }
function rewrite(out, change) {
  const records = read(out); change(records); records.forEach(rehash);
  fs.writeFileSync(path.join(out, 'proofs.jsonl'), records.map(JSON.stringify).join('\n') + '\n');
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-recovery-run-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ids = ['archived-positive', 'authored-01', 'authored-02', 'authored-03', 'authored-04', 'authored-05', 'authored-06'];
  const cases = ids.map((id, index) => ({ id, expectedMoves: index < 3 ? 1 : 2, initialFen: FEN, initialMoves: [], fen: FEN, solverColor: 'w' }));
  const profile = { variant: 'chess', hash: 'standard-chess-fixture', registry: { definitions: [], allocations: [] } };
  const loaded = { cases, profile, rules: { createBoard: board }, createGame: fen => new Chess(fen), identity: { fixture: 'unchanged-rules' } };
  const baseline = { owner: { hash: 'retained-native-owner' }, report: { state: 'complete' },
    screens: cases.map(c => ({ id: c.id, caseId: c.id, hash: 'native-' + c.id, receipt: { search: { bestmove: 'a1a7', lines: [{ pv: ['a1a7'] }] } } })),
    proofs: cases.map(c => ({ caseId: c.id, mode: 'full', result: { status: 'unproven', reason: 'proof-node-limit', nodes: 10001, elapsedMs: 1 } })) };
  const sourceIdentity = { baselineOwnerHash: baseline.owner.hash, fixture: 'retained-native-data' }, calls = { proofs: [], replay: 0, relevance: 0, inputs: 0 };
  const limited = async options => {
    calls.proofs.push(options);
    return { status: 'unproven', reason: 'proof-node-limit', method: METHOD, settlingPolicy: POLICY, nodes: options.nodeLimit + 1, elapsedMs: 1,
      requestedMoves: options.moves, candidateOnly: options.rootMoves !== undefined, rootUniquenessAudited: false, minimalLengthAudited: false,
      ...(options.rootMoves ? { rootMoves: options.rootMoves } : {}),
      metrics: { requestedBound: options.moves, boundsEntered: [options.moves], rootMovesConsidered: options.rootMoves || ['a1a7', 'a1a2'] } };
  };
  const deps = { loadInputs: async ({ bundle }) => {
    calls.inputs++;
    if (bundle) { assert.deepEqual(bundle.baseline, baseline); assert.deepEqual(bundle.sourceIdentity, sourceIdentity); }
    return { loaded, baseline, sourceIdentity };
  }, implementationReceipt: () => ({ version: 'unchanged-recovery-code' }), prove: limited,
    classify: async ({ profile: p }) => { calls.relevance++; return { method: RELEVANCE_METHOD, historyPolicy: HISTORY_POLICY, sourceProfileHash: p.hash, classification: 'unknown', reason: 'controlled-inconclusive-comparison' }; } };
  return { root, out: path.join(root, 'run'), loaded, baseline, sourceIdentity, calls, deps, limited };
}

test('recovery limits are explicit and input checks create no output or proof work', async t => {
  const f = fixture(t);
  assert.equal(run.DEFAULTS.proofMs, 0); assert.equal(run.DEFAULTS.proofNodes, 10000);
  const result = await run.run({ check: true, out: f.out, log() {} }, f.deps);
  assert.equal(result.cases.length, 7); assert.equal(f.calls.proofs.length, 0); assert.equal(fs.existsSync(f.out), false);
  assert.throws(() => run.validateSettings({ ...run.DEFAULTS, proofNodes: 0 }));
  assert.throws(() => run.selectCases(f.loaded.cases, ['missing']));
});

test('copied native inputs and completed capped stages survive pause/resume without repeated searches', async t => {
  const f = fixture(t);
  const first = await run.run({ out: f.out, stopAfter: 1, log() {} }, f.deps);
  assert.equal(first.state, 'paused'); assert.equal(first.completedStages, 1); assert.equal(first.newNativeQueries, 0);
  const inputs = fs.readFileSync(path.join(f.out, 'inputs.json'));
  const result = await run.run({ resume: f.out, log() {} }, f.deps);
  assert.equal(result.state, 'complete'); assert.equal(result.completedStages, 18); assert.equal(result.newNativeQueries, 0);
  assert.equal(f.calls.proofs.length, 11); assert.equal(f.calls.relevance, 0);
  assert.equal(read(f.out).filter(r => r.mode === 'relevance' && r.result.status === 'skipped').length, 7);
  assert(fs.readFileSync(path.join(f.out, 'inputs.json')).equals(inputs));
  const bytes = fs.readFileSync(path.join(f.out, 'proofs.jsonl'));
  await run.run({ resume: f.out, log() {} }, f.deps);
  assert.equal(f.calls.proofs.length, 11); assert(fs.readFileSync(path.join(f.out, 'proofs.jsonl')).equals(bytes));
  assert.equal(fs.existsSync(path.join(f.out, 'puzzles.json')), false);
});

test('a cap still inside the first hinted strategy is not redundantly repeated as a restricted question', async t => {
  const f = fixture(t);
  f.deps.prove = async options => { const result = await f.limited(options); result.metrics.rootMovesConsidered = ['a1a7']; return result; };
  const result = await run.run({ out: f.out, only: ['authored-03'], log() {} }, f.deps);
  assert.equal(result.completedStages, 3); assert.equal(f.calls.proofs.length, 1);
  const restricted = read(f.out).find(r => r.mode === 'restricted');
  assert.equal(restricted.result.status, 'skipped'); assert.equal(restricted.result.reason, 'full-cap-before-first-strategy-completed');
  assert.equal(restricted.strategyCertificateReplayed, false); assert.equal(restricted.fullRootUniquenessAudited, false);
});

test('only the interrupted question repeats after cancellation', async t => {
  const f = fixture(t), controller = new AbortController(); let interrupt = true;
  f.deps.prove = async options => {
    if (f.calls.proofs.length === 1 && interrupt) { f.calls.proofs.push(options); controller.abort(); throw Object.assign(new Error('interrupted'), { name: 'AbortError' }); }
    return f.limited(options);
  };
  const paused = await run.run({ out: f.out, signal: controller.signal, log() {} }, f.deps);
  assert.equal(paused.state, 'paused'); assert.equal(read(f.out).length, 2);
  interrupt = false; const finished = await run.run({ resume: f.out, log() {} }, f.deps);
  assert.equal(finished.state, 'complete'); assert.equal(read(f.out).length, 18); assert.equal(f.calls.proofs.length, 12);
});

test('a real positive certificate is replayed with its expected goal before comparison or persistence', async t => {
  const f = fixture(t); let replayed = 0;
  f.deps.prove = proveMaterialRecovery;
  f.deps.replay = async (puzzle, options) => {
    assert.equal(options.expectedGoal.settlingPolicy, POLICY); assert.equal(options.expectedGoal.minimumGain, 200);
    replayed++; return require('../scripts/puzzles/material-recovery-replay').replayMaterialRecovery(puzzle, options);
  };
  f.deps.classify = async ({ profile }) => {
    assert(replayed > 0); f.calls.relevance++;
    return { method: RELEVANCE_METHOD, historyPolicy: HISTORY_POLICY, sourceProfileHash: profile.hash, classification: 'ordinary', reason: 'no-changed-custom-movement-in-position' };
  };
  const result = await run.run({ out: f.out, only: ['archived-positive'], log() {} }, f.deps);
  assert.equal(result.results[0].full.status, 'proved'); assert(replayed > 0); assert.equal(f.calls.relevance, 1);
  const full = read(f.out)[0]; assert.equal(full.strategyCertificateReplayed, true); assert.equal(full.fullRootUniquenessAudited, true);
  assert(Number.isSafeInteger(full.certificateReplayMs)); assert(full.certificateReplayMs >= 0); assert(full.wallElapsedMs >= full.certificateReplayMs);
  assert.equal(fs.existsSync(path.join(f.out, 'puzzles.json')), false);
});

test('rehashed scope/bound changes and altered code or copied inputs fail before resumed work', async t => {
  const f = fixture(t); await run.run({ out: f.out, only: ['authored-03'], stopAfter: 1, log() {} }, f.deps);
  rewrite(f.out, rows => { rows[0].result.requestedMoves = 1; });
  const before = fs.readFileSync(path.join(f.out, 'proofs.jsonl')), count = f.calls.proofs.length;
  await assert.rejects(run.run({ resume: f.out, log() {} }, f.deps));
  assert(fs.readFileSync(path.join(f.out, 'proofs.jsonl')).equals(before)); assert.equal(f.calls.proofs.length, count);
  const other = fixture(t); await run.run({ out: other.out, stopAfter: 1, log() {} }, other.deps);
  await assert.rejects(run.run({ resume: other.out, log() {} }, { ...other.deps, implementationReceipt: () => ({ version: 'changed-code' }) }));
  fs.appendFileSync(path.join(other.out, 'inputs.json'), ' ');
  // Whitespace does not alter the immutable structured input identity.
  await run.run({ resume: other.out, stopAfter: 1, log() {} }, other.deps);
  const bundle = JSON.parse(fs.readFileSync(path.join(other.out, 'inputs.json'))); bundle.baseline.owner.hash = 'other';
  fs.writeFileSync(path.join(other.out, 'inputs.json'), JSON.stringify(bundle));
  await assert.rejects(run.run({ resume: other.out, log() {} }, other.deps));
});

test('wrong goals and a false replay are never published as accepted strategies', async t => {
  const f = fixture(t);
  f.deps.prove = async options => { const proof = await proveMaterialRecovery(options); proof.goal.minimumGain = 100; return proof; };
  await assert.rejects(run.run({ out: f.out, only: ['archived-positive'], log() {} }, f.deps), /goal/i);
  assert.equal(read(f.out).length, 0); assert.equal(f.calls.relevance, 0);
  const second = fixture(t); second.deps.prove = proveMaterialRecovery; second.deps.replay = async () => { throw new Error('independent replay rejected'); };
  await assert.rejects(run.run({ out: second.out, only: ['archived-positive'], log() {} }, second.deps), /independent replay/);
  assert.equal(read(second.out).length, 0);
});

test('selection and ownership guards protect old experiments and archives', async t => {
  const f = fixture(t), old = path.join(f.root, 'old'); fs.mkdirSync(old); fs.writeFileSync(path.join(old, 'controls.json'), '{}');
  assert.throws(() => run.assertOutput(path.join(old, 'new'), false));
  assert.throws(() => run.assertOutput(path.resolve(__dirname, '../experiments/puzzles/results/recovery-new'), false));
  await run.run({ out: f.out, stopAfter: 1, log() {} }, f.deps);
  await assert.rejects(run.run({ resume: f.out, proofNodes: 80000, log() {} }, f.deps), /retains/);
  await assert.rejects(run.run({ resume: f.out, only: ['authored-03'], log() {} }, f.deps), /retains/);
});
