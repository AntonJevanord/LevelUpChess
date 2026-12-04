'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs, readBounded, checkUniqueness, rootMove } = require('../scripts/audit-played-line-uniqueness');

test('independent audit requires a completed comparison, exact sources and new output', () => {
  const options = parseArgs(['--comparison', 'comparison.json', '--run', 'one', '--run', 'two', '--out', 'audit']);
  assert.deepEqual(options.runs, ['one', 'two']); assert.equal(options.proofNodes, 1000000); assert.equal(options.proofMs, 0);
  assert.equal(parseArgs(['--comparison', 'a', '--run', 'b', '--out', 'c', '--proof-ms', '10']).proofMs, 10);
  assert.deepEqual(parseArgs(['--help']), { help: true });
  for (const args of [[], ['--run', 'a', '--out', 'b'], ['--comparison', 'a', '--run', 'b'],
    ['--comparison', 'a', '--run', 'b', '--out', 'c', '--proof-nodes', '0'],
    ['--comparison', 'a', '--run', 'b', '--out', 'c', '--proof-ms', '-1'],
    ['--comparison', 'a', '--run', 'b', '--out', 'c', '--out', 'd']]) assert.throws(() => parseArgs(args));
});

test('a strict local proof must identify the same unique solver move and remaining goal', () => {
  const proof = { status: 'proved', moves: 2, solution: { move: 'a1a2' } };
  assert.equal(rootMove(proof), 'a1a2');
  assert.equal(checkUniqueness(proof, 2, 'a1a2').status, 'passed');
  assert.equal(checkUniqueness(proof, 3, 'a1a2').status, 'MISMATCH', 'a shorter local mate does not establish uniqueness at the larger advertised bound');
  assert.equal(checkUniqueness(proof, 2, 'a1b1').status, 'MISMATCH', 'a unique different move cannot certify the displayed move');
  assert.equal(checkUniqueness({ ...proof, solution: {} }, 2, 'a1a2').status, 'MISMATCH');
});

test('later strict ambiguity establishes only its own unique root at its exact horizon', () => {
  const proof = { status: 'ambiguous', ambiguity: { ply: 2, remainingPlies: 1, movesFromRoot: ['a1a2', 'h8h7'], winningMoves: ['a2a3', 'a2b2'] } };
  assert.equal(rootMove(proof), 'a1a2');
  assert.equal(checkUniqueness(proof, 2, 'a1a2').status, 'passed');
  assert.equal(checkUniqueness(proof, 3, 'a1a2').status, 'MISMATCH');
  assert.equal(checkUniqueness(proof, 2, 'a1b1').status, 'MISMATCH');
  assert.equal(checkUniqueness({ status: 'ambiguous', ambiguity: { ply: 0, remainingPlies: 3, movesFromRoot: [], winningMoves: ['a1a2', 'a1b1'] } }, 2, 'a1a2').status, 'MISMATCH');
  for (const ambiguity of [
    { ...proof.ambiguity, ply: 1, remainingPlies: 2 },
    { ...proof.ambiguity, ply: 4, remainingPlies: -1 },
    { ...proof.ambiguity, movesFromRoot: ['a1a2'] },
  ]) assert.equal(checkUniqueness({ status: 'ambiguous', ambiguity }, 2, 'a1a2').status, 'MISMATCH');
});

test('budget limits remain unknown and other missing proof outcomes cannot be passes', () => {
  for (const reason of ['proof-node-limit', 'proof-time-limit']) assert.equal(checkUniqueness({ status: 'unproven', reason }, 2, 'a1a2').status, 'unknown');
  for (const status of ['too-short', 'no-forced-mate', 'invalid', undefined]) assert.equal(checkUniqueness({ status }, 2, 'a1a2').status, 'MISMATCH');
});

test('comparison reading refuses directories and symlinks instead of following alternate evidence', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'line-uniqueness-read-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'input.json'); fs.writeFileSync(file, '{"hello":"world"}');
  assert.deepEqual(readBounded(file).report, { hello: 'world' });
  assert.throws(() => readBounded(dir), /ordinary bounded/);
  try { fs.symlinkSync(file, path.join(dir, 'link.json')); } catch (error) { if (error.code === 'EPERM') return; throw error; }
  assert.throws(() => readBounded(path.join(dir, 'link.json')), /ordinary bounded/);
});
