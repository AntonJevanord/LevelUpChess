'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Chess } = require('chess.js');
const { createGoalScreener, validateGoalSearch } = require('../scripts/puzzles/goal-screen-engine');
const { selectCoherentDepth, exactCentipawnGap } = require('../scripts/puzzles/multipv-uci');
const uci = row => row.from + row.to + (row.promotion || '');
const request = move => ({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });

function rules() {
  return { createBoard(fen) {
    const board = new Chess(fen);
    return { fen: () => board.fen(), turn: () => board.turn(), moves: () => board.moves({ verbose: true }).map(uci),
      push(move) { if (!this.moves().includes(move)) return false; return Boolean(board.move(request(move))); },
      san(move) { return board.moves({ verbose: true }).find(row => uci(row) === move)?.san; },
      outcome() { return board.isGameOver() ? { reason: board.isCheckmate() ? 'checkmate' : 'draw' } : null; }, dispose() {} };
  } };
}
function item(moves = ['e2e4', 'e7e5'], id = 'candidate') {
  const board = new Chess(); moves.forEach(move => board.move(request(move)));
  return { id, rank: 3, profile: { variant: 'chess', hash: 'fixture-chess', registry: { allocations: [] } },
    rules: rules(), position: { initialFen: new Chess().fen(), gameId: 'source-game' },
    initialMoves: [...moves], fen: board.fen(), solverColor: board.turn() };
}
function search(options) {
  const board = new Chess(options.fen); options.moves.forEach(move => board.move(request(move)));
  const moves = board.moves({ verbose: true }).slice(0, 2).map(uci);
  const rawLines = moves.map((move, index) => `info depth 10 multipv ${index + 1} score cp ${200 - index * 150} nodes ${options.nodes} time 5 pv ${move}`);
  const snapshot = selectCoherentDepth(rawLines, Math.min(2, options.legalMoveCount), moves[0]);
  return { requestedMultiPV: 2, expectedVariations: Math.min(2, options.legalMoveCount), nodeBudget: options.nodes,
    bestmove: moves[0], elapsedMs: 5, ...snapshot, gap: exactCentipawnGap(snapshot), rawLines };
}
function fixture(t, changes = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-goal-engine-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const enginePath = path.join(root, 'native'); fs.writeFileSync(enginePath, 'fake-native-goal-engine');
  const calls = { options: [], start: 0, close: 0, clear: 0, search: [], perft: [], priors: 0 };
  class Engine {
    constructor(options) { calls.options.push(options); this.options = options; }
    async start(options) { calls.start++; return changes.start?.(options); }
    async close() { calls.close++; return changes.close?.(); }
    async newGame(options) { calls.clear++; return changes.newGame?.(options); }
    async pieceValues() { calls.priors++; return changes.pieceValues?.() || { pieces: {} }; }
    async perft(options) { calls.perft.push(options); return changes.perft?.(options) || new Chess(options.fen).moves({ verbose: true }).map(uci); }
    async searchMultiPV(options) { calls.search.push(options); return changes.search?.(options) || search(options); }
  }
  const screener = createGoalScreener({ enginePath, Engine, ...changes.screener });
  t.after(() => screener.close());
  return { root, enginePath, screener, calls, Engine };
}

test('fresh analysis starts after the complete nominated-mistake history and preserves native transcripts', async t => {
  const f = fixture(t), source = item(), receipt = await f.screener.screen(source);
  assert.deepEqual(f.calls.search[0], { fen: source.position.initialFen, moves: source.initialMoves,
    nodes: 160000, multipv: 2, legalMoveCount: 29, signal: undefined });
  assert.deepEqual(f.calls.options[0].options, { skill: 20, threads: 1, hash: 32, timeoutMs: 60000 });
  assert.equal(receipt.position.fen, source.fen); assert.deepEqual(receipt.position.initialMoves, source.initialMoves);
  assert.equal(receipt.nativeParity.equal, true); assert.equal(receipt.search.rawLines.length, 2);
  assert.equal(receipt.cache.hit, false); assert.deepEqual(receipt.cost, { nativeSearchMs: 5, nativeSearches: 1 });
  assert.equal(f.calls.clear, 1); assert.equal(f.calls.start, 1);
  assert.equal(receipt.engineSha256, f.screener.engineSha256);
});

test('cache reuses identical full history but cannot merge distinct repetition histories or mutable receipts', async t => {
  const f = fixture(t), source = item();
  const first = await f.screener.screen(source); first.search.lines[0].score.value = 99999;
  const hit = await f.screener.screen({ ...source, id: 'duplicate' });
  assert.equal(hit.cache.hit, true); assert.equal(hit.cache.sourceId, source.id);
  assert.equal(hit.search.lines[0].score.value, 200); assert.deepEqual(hit.cost, { nativeSearchMs: 0, nativeSearches: 0 });
  const a = item(['g1f3','g8f6','f3g1','f6g8'], 'a'), b = item(['b1c3','b8c6','c3b1','c6b8'], 'b');
  assert.equal(a.fen, b.fen);
  assert.equal((await f.screener.screen(a)).cache.hit, false);
  assert.equal((await f.screener.screen(b)).cache.hit, false);
  assert.equal(f.calls.search.length, 3); assert.equal(f.calls.clear, 3); assert.equal(f.calls.start, 1);
  assert.equal(f.screener.stats().cached, 1);
});

test('profile switching closes the old engine and checks every frozen native prior flavor', async t => {
  const values = { pieces: Object.fromEntries(['a','A'].map(letter => [letter,
    { rawMg: 800, captureMg: 800, evalMg: 800, rawEg: 900, captureEg: 900, evalEg: 900 }])) };
  const f = fixture(t, { pieceValues: () => values }), source = item();
  source.profile = { hash: 'custom-profile', variant: 'fixture', config: '[fixture:chess]\ncustomPiece1 = a:NAD\n',
    registry: { allocations: [{ id: 'test-piece', letter: 'a' }] }, evaluation: { pieceValues: { 'test-piece': { mg: 800, eg: 900 } } } };
  await f.screener.screen(source);
  assert.equal(f.calls.priors, 1); const temporaryFile = f.calls.options[0].variantPath; assert(fs.existsSync(temporaryFile));
  await f.screener.screen(item(['d2d4','d7d5']));
  assert.equal(f.calls.start, 2); assert.equal(f.calls.close, 1);
  await f.screener.close(); assert.equal(f.calls.close, 2); assert(!fs.existsSync(temporaryFile));
  await f.screener.close(); assert.equal(f.calls.close, 2);
});

test('wrong native priors and move parity fail closed before search, disposing engines and owned temporary files', async t => {
  const p = fixture(t, { pieceValues: () => ({ pieces: { a: {}, A: {} } }) }), source = item();
  source.profile = { hash: 'custom-profile', variant: 'fixture', config: '[fixture:chess]\n',
    registry: { allocations: [{ id: 'test-piece', letter: 'a' }] }, evaluation: { pieceValues: { 'test-piece': { mg: 800, eg: 900 } } } };
  await assert.rejects(p.screener.screen(source), /priors differ/);
  assert.equal(p.calls.close, 1); assert.equal(p.calls.search.length, 0);
  assert(!fs.existsSync(p.calls.options[0].variantPath));
  const m = fixture(t, { perft: () => ['a1a8'] });
  await assert.rejects(m.screener.screen(item()), /legal moves disagree/);
  assert.equal(m.calls.close, 1); assert.equal(m.calls.clear, 0); assert.equal(m.calls.search.length, 0);
  await assert.rejects(m.screener.screen(item()), /closed/);
});

test('invalid histories and rehashed score snapshots cannot become fresh screening evidence', async t => {
  const f = fixture(t);
  await assert.rejects(f.screener.screen({ ...item(), initialMoves: ['e2e5'] }), /history/);
  assert.equal(f.calls.start, 0);
  const source = item(), result = search({ fen: source.position.initialFen, moves: source.initialMoves, nodes: 160000, legalMoveCount: 29 });
  result.lines[0].score.value++;
  assert.throws(() => validateGoalSearch(result, source), /transcript/);
  const mismatch = search({ fen: source.position.initialFen, moves: source.initialMoves, nodes: 160000, legalMoveCount: 29 });
  mismatch.nodeBudget = 20000;
  assert.throws(() => validateGoalSearch(mismatch, source), /identity/);
});

test('cancellation drains the active engine, and overlapping operations are refused', async t => {
  const controller = new AbortController(); let started;
  const ready = new Promise(resolve => { started = resolve; });
  const f = fixture(t, { screener: { signal: controller.signal }, search: options => new Promise((resolve, reject) => {
    started(); options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  }) });
  const active = f.screener.screen(item()); await ready;
  await assert.rejects(f.screener.screen(item()), /sequential/);
  controller.abort(); await assert.rejects(active, { name: 'AbortError' });
  assert.equal(f.calls.close, 1); assert.equal(f.screener.stats().closed, true);
});

test('node limits are bounded and a pre-aborted request starts no native process', async t => {
  const f = fixture(t);
  for (const nodes of [0,999,1000001,1.2]) assert.throws(() => createGoalScreener({ enginePath: f.enginePath, nodes }), /1,000/);
  const controller = new AbortController(); controller.abort();
  const aborted = createGoalScreener({ enginePath: f.enginePath, Engine: f.Engine, signal: controller.signal });
  await assert.rejects(aborted.screen(item()), { name: 'AbortError' });
  assert.equal(f.calls.start, 0); await aborted.close();
});

const nativePath = process.env.BALANCE_NATIVE_TEST_PATH || path.resolve(__dirname, '../node_modules/.cache/levelup-native/stockfish');
test('available native engine returns fresh coherent two-line chess analysis', { skip: !fs.existsSync(nativePath) }, async t => {
  const screener = createGoalScreener({ enginePath: nativePath, nodes: 160000 }); t.after(() => screener.close());
  const source = item([]), result = await screener.screen(source);
  assert.equal(result.search.complete, true); assert.equal(result.search.lines.length, 2);
  assert.equal(result.search.nodeBudget, 160000); assert.equal(result.nativeParity.equal, true);
  assert.equal(result.search.expectedVariations, 2); assert(result.search.rawLines.length > 2);
});
