'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const command = require('../scripts/benchmark-puzzle-proof');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-proof-benchmark-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'); fs.mkdirSync(source);
  const payload = { schemaVersion: 1, identity: { format: 'levelup-puzzle-mining-v3', engineSha256: 'a'.repeat(64) },
    settings: { minMoves: 1, maxMoves: 3 } };
  const owner = { ...payload, hash: command.sha(payload) };
  const body = { id: 'b'.repeat(64), status: 'rejected', provenance: { kind: 'recorded', profileHash: 'c'.repeat(64),
    initialFen: '8/8/8/8/8/8/8/8 w - - 0 1', initialMoves: ['a2a3'], fen: '8/8/8/8/8/8/8/8 b - - 0 1',
    solverColor: 'b', ply: 1 }, proof: { goal: 'mate', status: 'ambiguous', nodes: 8 }, search: { score: { type: 'mate', value: 3 }, pv: [] }, studyOwnerHash: owner.hash };
  const row = { ...body, hash: command.sha(body) };
  fs.writeFileSync(path.join(source, 'mining.json'), JSON.stringify(owner));
  fs.writeFileSync(path.join(source, 'candidates.jsonl'), JSON.stringify(row) + '\n');
  fs.writeFileSync(path.join(source, 'puzzles.json'), JSON.stringify({ schemaVersion: 1, format: 'levelup-puzzle-pack', profiles: {}, puzzles: [] }));
  return { root, source, owner, row };
}
test('benchmark CLI uses bounded defaults and accepts node-only mode explicitly', () => {
  assert.deepEqual(command.parseArgs(['--run', 'input', '--out', 'output']), { run: 'input', out: 'output', proofMs: 5000, proofNodes: 20000, limit: 5 });
  const options = command.parseArgs(['--run', 'a', '--out', 'b', '--proof-ms', '0', '--proof-nodes', '123', '--limit', '2']);
  assert.equal(options.proofMs, 0); assert.equal(options.proofNodes, 123); assert.equal(options.limit, 2);
  assert.deepEqual(command.parseArgs(['--help']), { help: true });
  for (const args of [[], ['--run', 'a'], ['--run', 'a', '--out', 'b', '--proof-ms', '-1'],
    ['--run', 'a', '--out', 'b', '--limit', '0'], ['--run', 'a', '--out', 'b', '--proof-ms', '0', '--proof-ms', '1'],
    ['--run', 'a', '--out', 'b', '--engine', 'x']]) assert.throws(() => command.parseArgs(args));
});
test('representative selection spans recorded ambiguity costs and proof outcomes deterministically', () => {
  const row = (id, status, nodes, reason) => ({ id, proof: { goal: 'mate', status, nodes, reason }, search: { score: { type: 'mate', value: 3 } } });
  const rows = [row('b', 'ambiguous', 20), row('a', 'ambiguous', 1), row('c', 'ambiguous', 100),
    row('d', 'proved', 40), row('e', 'unproven', 500001, 'proof-node-limit'), row('f', 'too-short', 0)];
  assert.deepEqual(command.selectCases(rows).map(value => value.row.id), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(command.selectCases([...rows].reverse()).map(value => value.row.id), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(command.selectCases(rows, 2).map(value => value.row.id), ['a', 'b']);
});
test('input ownership, complete journals, inactive locks and source-byte preservation are enforced', t => {
  const f = fixture(t), input = command.loadInput(f.source);
  assert.equal(input.rows.length, 1); input.verify();
  const journal = path.join(f.source, 'candidates.jsonl');
  fs.appendFileSync(journal, ' '); assert.throws(() => input.verify(), /changed/);
  assert.throws(() => command.loadInput(f.source), /incomplete tail/);
  fs.writeFileSync(journal, JSON.stringify(f.row) + '\n');
  const altered = { ...f.row, studyOwnerHash: 'd'.repeat(64) }; delete altered.hash; altered.hash = command.sha(altered);
  fs.writeFileSync(journal, JSON.stringify(altered) + '\n'); assert.throws(() => command.loadInput(f.source), /foreign/);
  fs.writeFileSync(journal, JSON.stringify(f.row) + '\n');
  const lock = path.join(f.source, '.puzzle-mining.lock'); fs.writeFileSync(lock, 'active');
  assert.throws(() => command.loadInput(f.source), /Stop the source/);
});
test('benchmark output must be new and cannot overwrite or contain its source', t => {
  const f = fixture(t);
  assert.throws(() => command.newOutput(f.source, f.source), /separate/);
  assert.throws(() => command.newOutput(path.join(f.source, 'output'), f.source), /separate/);
  assert.throws(() => command.newOutput(f.root, f.source), /separate/);
  const out = path.join(f.root, 'output'); assert.equal(command.newOutput(out, f.source), out);
  assert.throws(() => command.newOutput(out, f.source), /new benchmark/);
});
test('rule-call counters preserve the underlying board receiver and report no fake engine work', () => {
  let disposed = false;
  const wrapped = command.measuredRules({ createBoard(fen) { return { value: fen, fen() { return this.value; }, turn() { return 'w'; },
    moves() { return ['a2a3']; }, push() { return this.moves().length === 1; }, san() { return 'a3'; }, outcome() { return null; }, dispose() { disposed = true; } }; } });
  const board = wrapped.rules.createBoard('position');
  assert.equal(board.fen(), 'position'); assert.ok(board.push('a2a3')); assert.equal(board.san('a2a3'), 'a3'); board.dispose();
  assert.equal(wrapped.calls.boardCreations, 1); assert.equal(wrapped.calls.push, 1); assert.equal(wrapped.calls.san, 1); assert.ok(disposed);
});
test('only fully conclusive results are compared, with defense-order-independent certificates', () => {
  const proof = { status: 'proved', moves: 2, solution: { move: 'a2a3', replies: [
    { move: 'b7b6', next: { move: 'a3a4', replies: [] } }, { move: 'c7c6', next: { move: 'a3a5', replies: [] } }] } };
  const reordered = structuredClone(proof); reordered.solution.replies.reverse();
  assert.equal(command.agreement({ original: proof, optimized: reordered }), 'same conclusive result');
  assert.equal(command.agreement({ original: proof, optimized: { status: 'unproven' } }), 'limited; no conclusive comparison');
  assert.equal(command.agreement({ original: proof, optimized: { status: 'ambiguous' } }), 'MISMATCH');
});
