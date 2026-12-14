'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const current = require('../scripts/screen-puzzles-long');
const previous = require('../scripts/screen-puzzles-v4');

// Legal source lines from the supplied long Lichess sample, after their
// defender setup moves. Input answers are checked, never used by the screen.
const mate4 = {
  id: 'CVFLG', category: 'mate_4', solverMoves: 4, solverColor: 'b',
  fen: '3r4/4Qp1k/1R4pp/8/3P4/3bPB2/r4RPP/6K1 b - - 0 34',
  solution: ['a2a1', 'b6b1', 'a1b1', 'f3d1', 'b1d1', 'f2f1', 'd1f1'],
};
const mate9 = {
  id: 'G9dbb', category: 'mate_9', solverMoves: 9, solverColor: 'w',
  fen: 'r4rk1/1p4p1/p2p4/3np3/8/2q5/P4P1Q/1Kn3RR w - - 0 30',
  solution: ['g1g7', 'g8g7', 'h2h7', 'g7f6', 'h1h6', 'f6g5', 'h7g6', 'g5f4',
    'h6h4', 'f4f3', 'g6e4', 'f3f2', 'h4h2', 'f2g3', 'h2g2', 'g3h3', 'e4g4'],
};
const material9 = {
  id: 'tPqLH', category: 'material_9', solverMoves: 9, solverColor: 'b',
  fen: '8/1pp5/3k4/1p6/2P1K3/P2P4/8/8 b - - 0 38',
  solution: ['d6c5', 'c4b5', 'c5b5', 'e4d5', 'b5a4', 'd3d4', 'a4a3', 'd5e6',
    'b7b5', 'e6d7', 'b5b4', 'd4d5', 'b4b3', 'd7c7', 'b3b2', 'd5d6', 'b2b1q'],
};
const dataset = puzzles => ({ format: 'levelup-lichess-benchmark-001', puzzles });

function fixture(t, puzzles) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'practical-long-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'); fs.mkdirSync(source);
  const input = path.join(source, 'puzzles.json'), engine = path.join(root, 'engine.bin');
  fs.writeFileSync(input, JSON.stringify(dataset(puzzles)));
  fs.writeFileSync(engine, 'fixed fake engine');
  return { root, input, engine, out: path.join(root, 'out'), log() {} };
}
const noEngine = class { constructor() { throw Error('No engine search expected.'); } };

test('long input validates legal mate-four/mate-nine and material-nine solutions', () => {
  assert.equal(current.validateInput(Buffer.from(JSON.stringify(dataset([mate4, mate9, material9])))).puzzles.length, 3);
  assert.throws(() => current.validateInput(Buffer.from(JSON.stringify(dataset([
    { ...mate9, solution: mate9.solution.slice(0, -1) },
  ])))), /Invalid or duplicated benchmark puzzle/);
  assert.throws(() => current.validateInput(Buffer.from(JSON.stringify(dataset([
    { ...mate4, solution: [...mate4.solution.slice(0, -1), 'a1a2'] },
  ])))), /Illegal benchmark solution move|does not end in checkmate/);
  assert.throws(() => current.validateInput(Buffer.from(JSON.stringify(dataset([
    { id: 'quiet', category: 'material_1', solverColor: 'w',
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', solution: ['e2e3'] },
  ])))), /does not establish the stated goal/);
});

test('each selected mate row receives its own declared bound and resumes without replay', async t => {
  const f = fixture(t, [mate4, mate9, material9]), seen = [];
  const deps = { Engine: noEngine, traceMate: async input => {
    seen.push(input.maxMateMoves);
    return { status: 'unverified', policyEligible: false, played: [], engineSearches: 0,
      exactMateFinishes: 0, tacticalStats: { nodes: 0 } };
  } };
  const options = { ...f, goal: 'mate', depth: 20 };
  const report = await current.run(options, deps);
  assert.equal(report.state, 'complete'); assert.equal(report.total, 2);
  assert.deepEqual(seen, [4, 9]);
  const rows = fs.readFileSync(path.join(f.out, 'results.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(row => row.declaredSolverMoves), [4, 9]);
  const before = fs.readFileSync(path.join(f.out, 'results.jsonl'));
  await current.run({ resume: f.out, engine: f.engine, log() {} }, deps);
  assert.deepEqual(seen, [4, 9]);
  assert(fs.readFileSync(path.join(f.out, 'results.jsonl')).equals(before));
});

test('material-nine uses nine solver moves, while --category pins a separate subset', async t => {
  const f = fixture(t, [mate4, mate9, material9]), seen = [];
  const deps = { Engine: noEngine, verifyMaterial: async input => {
    seen.push(input.maxSolverMoves);
    return { status: 'unverified', line: [], totals: { engineSearches: 0 }, preflightStats: { nodes: 0 } };
  } };
  const report = await current.run({ ...f, goal: 'material', category: 'material_9' }, deps);
  assert.equal(report.state, 'complete'); assert.equal(report.categoryFilter, 'material_9');
  assert.deepEqual(seen, [9]);
  const owner = JSON.parse(fs.readFileSync(path.join(f.out, 'screening.json')));
  assert.equal(owner.categoryFilter, 'material_9');
  assert.deepEqual(owner.selection, ['tPqLH']);
  assert.throws(() => current.parseArgs(['--resume', f.out, '--category', 'material_9']), /Resume retains/);
  assert.throws(() => current.parseArgs(['--input', f.input, '--goal', 'mate', '--category', 'material_9', '--check']), /within the selected goal/);
});

test('old three-move runs and length-aware runs reject each other on resume', async t => {
  const archived = path.resolve(__dirname, '../experiments/puzzles/results/practical-preflight-001.mate-inputs.json.gz');
  const mate1 = JSON.parse(zlib.gunzipSync(fs.readFileSync(archived))).puzzles.find(row => row.id === '3XeWL');
  assert(mate1);
  const f = fixture(t, [mate1]);
  await current.run({ ...f, goal: 'mate' }, { Engine: noEngine });
  await assert.rejects(previous.run({ resume: f.out, engine: f.engine, log() {} }), /changed/);
  const other = path.join(f.root, 'old-run');
  await previous.run({ ...f, goal: 'mate', out: other }, { Engine: noEngine });
  await assert.rejects(current.run({ resume: other, engine: f.engine, log() {} }), /changed/);
});

test('long policy fingerprints the inherited v4 implementation and its own owner', () => {
  const old = previous.implementations(), next = current.implementations();
  assert.notEqual(next.policy, old.policy);
  assert.equal(next.policy, current.POLICY);
  assert.deepEqual(next.files.slice(0, old.files.length), old.files);
  assert.equal(next.files.at(-1).file, 'scripts/screen-puzzles-long.js');
});
