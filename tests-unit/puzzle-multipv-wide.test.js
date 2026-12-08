'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const wide = require('../scripts/puzzles/multipv-wide');
const cli = require('../scripts/puzzle-multipv-wide');
const { selectCoherentDepth, exactCentipawnGap } = require('../scripts/puzzles/multipv-uci');

const MOVES = ['a1b1', 'a1c1', 'a1d1', 'a1e1', 'a1f1'];
const FEN = '7k/8/8/8/8/8/8/A6K w - - 0 1';
function search(values = [500, 350, 250, 100, -50]) {
  const rawLines = values.map((value, i) => `info depth 12 multipv ${i + 1} score cp ${value} nodes 160010 time 45 pv ${MOVES[i]}`);
  const snapshot = selectCoherentDepth(rawLines, 5, MOVES[0]);
  return { requestedMultiPV: 5, expectedVariations: 5, nodeBudget: 160000, bestmove: MOVES[0], elapsedMs: 45,
    ...snapshot, gap: exactCentipawnGap(snapshot), rawLines };
}
function entry(id = 'root-1') {
  const rules = { createBoard() {
    let pushed = false;
    return { fen: () => pushed ? FEN.replace(' w ', ' b ') : FEN, turn: () => pushed ? 'b' : 'w',
      moves: () => [...MOVES], push(move) { if (pushed || !MOVES.includes(move)) return false; pushed = true; return true; },
      outcome: () => null, dispose() {}, san: move => move };
  } };
  const position = { id, gameId: id + '-game', cohort: 'equal-4', ply: 1, initialFen: FEN, initialMoves: ['b1a1'], fen: FEN,
    profileHash: 'fixture-profile', annotation: { legalMoves: 5, legalRecaptures: [], previousCaptureSquare: null } };
  const profile = { hash: 'fixture-profile', variant: 'fixture-wide', config: '[fixture-wide:chess]\ncustomPiece1 = a:NAD\n', registry: { allocations: [{ letter: 'a', id: 'knight.fixture' }] } };
  return { position, profile, rules, candidate: { rules, fen: FEN } };
}
test('five-line screen nominates ranks 2–5 and keeps exact absolute scores', () => {
  const result = search(), nominations = wide.nominations(result, entry());
  assert.deepEqual(nominations.map(row => row.rank), [2, 3, 4, 5]);
  assert.deepEqual(nominations.map(row => row.scoreLossCp), [150, 250, 400, 550]);
  assert.equal(result.lines.length, 5); assert.equal(result.lines[4].score.value, -50);
  assert(nominations.every(row => row.status === 'unverified-screening-nomination'));
});
test('wide gaps withhold mates, bounds, changed bestmoves, incomplete and unordered frames', () => {
  const good = search();
  for (const [mutate, expected] of [
    [x => { x.complete = false; }, 'no-complete-depth'],
    [x => { x.bestmoveConsistent = false; }, 'bestmove-differs-from-complete-depth'],
    [x => { x.lines[3].score.bound = 'lowerbound'; }, 'bounded-score'],
    [x => { x.lines[2].score.type = 'mate'; }, 'mate-score-not-centipawns'],
    [x => { x.lines[2].score.value = 400; }, 'unordered-scores'],
  ]) {
    const copy = structuredClone(good); mutate(copy);
    assert.deepEqual(wide.rankGap(copy, 5), { status: expected, cp: null });
  }
  assert.deepEqual(wide.rankGap(good, 6), { status: 'rank-unavailable', cp: null });
  assert.equal(wide.nominations(search([500, 450, 425, 410, 401]), entry()).length, 0);
});
test('unfinished fifth line does not mix depths or aspiration frames', () => {
  const first = search(), raw = [...first.rawLines,
    'info depth 13 multipv 1 score cp 800 pv a1b1', 'info depth 13 multipv 2 score cp 500 pv a1c1',
    'info depth 12 multipv 1 score cp 1000 pv a1b1'];
  const snapshot = selectCoherentDepth(raw, 5, MOVES[0]);
  assert.equal(snapshot.depth, 12); assert.equal(snapshot.maximumDepth, 13);
  assert.equal(snapshot.lines[0].score.value, 500); assert.equal(snapshot.newerDepthIncomplete, true);
  assert.equal(wide.rankGap(snapshot, 5).cp, 550);
});
test('terminal or variant-free alternatives are not nominated', () => {
  const e = entry(), original = e.rules.createBoard;
  e.rules.createBoard = () => ({ ...original(), outcome: () => ({ reason: 'checkmate' }) });
  assert.equal(wide.nominations(search(), e).length, 0);
  e.rules.createBoard = () => ({ ...original(), fen: () => FEN.replace('A', 'R') });
  assert.equal(wide.nominations(search(), e).length, 0);
});
test('wider CLI validates totals and preserves resume settings', () => {
  const args = cli.parseArgs(['--probe', 'source', '--out', 'out']);
  assert.deepEqual(args.settings, { nodes: 160000, lines: 5 });
  assert(cli.parseArgs(['--probe', 'source', '--resume', 'out', '--stop-after', '2']).resume);
  for (const invalid of [
    ['--probe', 'source'], ['--probe', 'source', '--out', 'out', '--nodes', '0'],
    ['--probe', 'source', '--resume', 'out', '--nodes', '80000'],
    ['--probe', 'source', '--check', '--engine', 'engine'],
    ['--probe', 'source', '--out', 'out', '--stop-after', '129'],
    ['--probe', 'source', '--out', 'out', '--lines', '5'],
  ]) assert.throws(() => cli.parseArgs(invalid));
});
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wide-probe-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'); fs.mkdirSync(source);
  const entries = [entry('root-1'), entry('root-2')];
  const owner = { declaration: { positions: entries.map(row => row.position) } }, report = { fixture: true };
  fs.writeFileSync(path.join(source, 'probe.json'), JSON.stringify(owner)); fs.writeFileSync(path.join(source, 'report.json'), JSON.stringify(report));
  const enginePath = path.join(root, 'engine'); fs.writeFileSync(enginePath, 'fixture-native');
  const evidence = { positions: entries, rows: [], verification: { fixture: true } };
  let starts = 0, closes = 0, calls = 0, newGames = 0;
  class Engine {
    async start() { starts++; }
    async close() { closes++; }
    async newGame() { newGames++; }
    async perft() { return [...MOVES]; }
    async searchMultiPV(options) { calls++; assert.equal(options.multipv, 5); assert.equal(options.nodes, 160000); return search(); }
  }
  return { root, source, enginePath, entries, deps: { Engine, validateEvidence: async () => evidence }, stats: () => ({ starts, closes, calls, newGames }) };
}
test('check reuses exact roots without starting engine or creating output', async t => {
  const f = fixture(t), out = path.join(f.root, 'not-created');
  const result = await wide.run({ probe: f.source, check: true, out, log() {} }, f.deps);
  assert.equal(result.positions, 2); assert(!fs.existsSync(out)); assert.equal(f.stats().starts, 0);
});
test('owned five-line run resumes without repeating roots and detects source/row changes', async t => {
  const f = fixture(t), out = path.join(f.root, 'out'), before = fs.readFileSync(path.join(f.source, 'probe.json'));
  const first = await wide.run({ probe: f.source, out, enginePath: f.enginePath, stopAfter: 1, log() {} }, f.deps);
  assert.equal(first.completed, 1); assert.equal(first.stopped, true); assert.equal(first.unverifiedNominations, 4);
  const second = await wide.run({ probe: f.source, out, enginePath: f.enginePath, resume: true, log() {} }, f.deps);
  assert.equal(second.completed, 2); assert.equal(second.stopped, false); assert.equal(second.unverifiedNominations, 8);
  assert.deepEqual(f.stats(), { starts: 2, closes: 2, calls: 2, newGames: 2 });
  assert(fs.readFileSync(path.join(f.source, 'probe.json')).equals(before));
  const owner = JSON.parse(fs.readFileSync(path.join(out, 'wide.json')));
  const rows = wide.journal(out, owner, f.entries); assert.equal(rows.length, 2);
  const altered = structuredClone(rows[0]); altered.nominations[0].scoreLossCp++;
  const { hash, ...body } = altered; altered.hash = wide.sha(body);
  assert.throws(() => wide.validateRow(owner, altered, f.entries[0]), /nominations/);
  fs.appendFileSync(path.join(f.source, 'report.json'), '\n');
  await assert.rejects(wide.run({ probe: f.source, out, enginePath: f.enginePath, resume: true, log() {} }, f.deps), /inputs, engine or code changed/);
});
test('resume preserves malformed interrupted tail before retrying its root', async t => {
  const f = fixture(t), out = path.join(f.root, 'out');
  await wide.run({ probe: f.source, out, enginePath: f.enginePath, stopAfter: 1, log() {} }, f.deps);
  fs.appendFileSync(path.join(out, 'positions.jsonl'), '{"interrupted":');
  const result = await wide.run({ probe: f.source, out, enginePath: f.enginePath, resume: true, log() {} }, f.deps);
  assert.equal(result.completed, 2); assert.equal(f.stats().calls, 2);
  const recovered = fs.readdirSync(out).filter(name => name.startsWith('interrupted-tail.'));
  assert.equal(recovered.length, 1); assert.equal(fs.readFileSync(path.join(out, recovered[0]), 'utf8'), '{"interrupted":');
});
test('active original probes and overlapping outputs are refused', async t => {
  const f = fixture(t); fs.writeFileSync(path.join(f.source, '.multipv-probe.lock'), 'active');
  await assert.rejects(wide.run({ probe: f.source, check: true, log() {} }, f.deps), /Stop the original probe/);
  fs.unlinkSync(path.join(f.source, '.multipv-probe.lock'));
  await assert.rejects(wide.run({ probe: f.source, out: path.join(f.source, 'nested'), enginePath: f.enginePath, log() {} }, f.deps), /separate/);
});

const nativePath = process.env.BALANCE_NATIVE_TEST_PATH || path.resolve(__dirname, '../node_modules/.cache/levelup-native/stockfish');
test('available native engine produces five coherent legal score lines', { skip: !fs.existsSync(nativePath) }, async t => {
  const { Chess } = require('chess.js'), { MultiPVEngine } = require('../scripts/puzzles/multipv-uci');
  const fen = new Chess().fen(), engine = new MultiPVEngine({ path: nativePath, variant: 'chess' });
  t.after(() => engine.close()); await engine.start(); await engine.newGame();
  const result = await engine.searchMultiPV({ fen, nodes: 160000, multipv: 5, legalMoveCount: 20 });
  assert.equal(result.complete, true); assert.equal(result.lines.length, 5);
  assert.deepEqual(result.lines.map(row => row.multipv), [1, 2, 3, 4, 5]);
  for (const line of result.lines) {
    const board = new Chess(fen);
    for (const move of line.pv) assert(board.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) }));
  }
});
