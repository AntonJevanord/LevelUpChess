'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs, selectCases, compare } = require('../scripts/validate-puzzle-proof');
const profileHash = 'a'.repeat(64);
const row = (id, status = 'ambiguous') => ({ id, provenance: { profileHash, initialFen: 'source', initialMoves: ['a2a3'], fen: 'root', solverColor: 'w' }, proof: { goal: 'mate', status, nodes: 100 }, search: { move: 'a3a4', pv: ['a3a4'] } });
const input = (rows, maxMoves = 3) => ({ owner: { hash: 'b'.repeat(64), settings: { minMoves: 1, maxMoves } }, rows });

test('validation reuses exact questions while preserving history and horizon differences', () => {
  const a = row('a'), b = structuredClone(a); b.id = 'b';
  assert.equal(selectCases([input([a]), input([b])]).length, 1);
  b.provenance.initialMoves.push('h7h6');
  assert.equal(selectCases([input([a]), input([b])]).length, 2);
  assert.equal(selectCases([input([a]), input([a], 4)]).length, 2);
  assert.throws(() => selectCases([input([a, row('c', 'proved')])]), /Conflicting/);
});
test('ordinary questions preserve the root but do not replay upgraded source moves', () => {
  const r = row('a', 'proved'); r.proof.moves = 3;
  r.puzzle = { fen: 'unchanged root with rights and clock', solverColor: 'w', goal: { type: 'mate', moves: 3 } };
  r.relevance = { proof: { status: 'no-forced-mate', nodes: 20 } };
  const cases = selectCases([input([r])]);
  const ordinary = cases.find(x => x.mode === 'ordinary');
  assert.equal(ordinary.initialFen, r.puzzle.fen); assert.deepEqual(ordinary.initialMoves, []);
  assert.equal(ordinary.minMoves, 1); assert.equal(ordinary.maxMoves, 3);
  assert.deepEqual(ordinary.hints, {});
  assert.deepEqual(cases.find(x => x.mode === 'main').initialMoves, ['a2a3']);
});
test('old limits cannot become correctness references and new limits stay unknown', () => {
  const item = { references: [{ proof: { status: 'unproven' } }] };
  assert.equal(compare(item, { status: 'ambiguous' }), 'new conclusion');
  item.references.push({ proof: { status: 'proved', moves: 3 } });
  assert.equal(compare(item, { status: 'unproven' }), 'limited');
  assert.equal(compare(item, { status: 'ambiguous' }), 'MISMATCH');
  assert.equal(compare(item, { status: 'proved', moves: 2 }), 'MISMATCH');
  assert.equal(compare(item, { status: 'proved', moves: 3 }), 'match');
});
test('validation compares every available certificate independently of defense order', () => {
  const solution = { move: 'a1a2', replies: [{ move: 'h8h7', next: { move: 'a2a7', replies: [] } }, { move: 'h8g8', next: { move: 'a2g2', replies: [] } }] };
  const item = { references: [{ proof: { status: 'proved', moves: 2 }, solution }] };
  const result = { status: 'proved', moves: 2, solution: structuredClone(solution) };
  result.solution.replies.reverse(); assert.equal(compare(item, result), 'match');
  result.solution.replies[0].next.move = 'a2a3'; assert.equal(compare(item, result), 'MISMATCH');
});
test('validation accepts multiple inputs and bounded resumable settings, rejecting ambiguous flags', () => {
  const options = parseArgs(['--run', 'a', '--run', 'b', '--resume', 'out', '--proof-ms', '0', '--limit', '12']);
  assert.deepEqual(options.runs, ['a', 'b']); assert.equal(options.limit, 12);
  for (const args of [[], ['--run', 'a', '--out', 'b', '--resume', 'c'], ['--run', 'a', '--out', 'b', '--proof-ms', '-1'], ['--run', 'a', '--out', 'b', '--limit', '0']]) assert.throws(() => parseArgs(args));
});
