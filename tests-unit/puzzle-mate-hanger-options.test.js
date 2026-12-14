'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { Chess } = require('chess.js');
const { makeRules } = require('../scripts/screen-puzzles');
const { readArgs, scanGame } = require('../scripts/puzzles/mate-hanger');

test('mate hanger keeps its default and explicit outputs outside the owned collection', () => {
  const source = path.join(os.tmpdir(), 'owned-pegasus-source');
  const options = readArgs(['--source', source]);
  assert.equal(options.out, path.join(os.tmpdir(), 'owned-pegasus-source-mate-hanger', 'candidates.jsonl'));
  assert.throws(() => readArgs(['--source', source, '--out', path.join(source, 'candidates.jsonl')]), /outside the owned source/);
  assert.throws(() => readArgs(['--source', source, '--out', path.join(source, 'nested', 'candidates.jsonl')]), /outside the owned source/);
  assert.equal(readArgs(['--source', source, '--out', path.join(os.tmpdir(), 'separate-candidates.jsonl')]).out,
    path.join(os.tmpdir(), 'separate-candidates.jsonl'));
});

test('mate hanger requires a positive safe search depth', () => {
  for (const value of ['0', '-1', 'NaN', '1.5', String(Number.MAX_SAFE_INTEGER + 1)]) {
    assert.throws(() => readArgs(['--depth', value]), /Invalid depth/);
  }
  assert.equal(readArgs(['--depth', '9']).depth, 9);
});

test('played-mode mate screening sends its declared depth to the UCI adapter', async t => {
  t.mock.method(console, 'log', () => {});
  const startFen = new Chess().fen();
  const finished = new Chess(startFen);
  finished.move('e4');
  const queries = [];
  const engine = { async searchMultiPV(query) {
    queries.push(query);
    return { complete: true, bestmoveConsistent: true, newerDepthIncomplete: false, depth: 9,
      lines: [
        { multipv: 1, depth: 9, score: { type: 'cp', value: 20 }, pv: ['e7e5'] },
        { multipv: 2, depth: 9, score: { type: 'cp', value: 10 }, pv: ['d7d5'] },
      ] };
  } };
  const options = readArgs(['--mode', 'played', '--include-opening', '--depth', '9']);
  const result = await scanGame({ id: 'fixture', startFen, finalFen: finished.fen(), moves: ['e2e4'] },
    { rules: makeRules(), engine, options, onCandidate() { throw Error('No mate was nominated.'); } });
  assert.equal(result.scans, 1);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].depth, 9);
  assert.equal(queries[0].fen, finished.fen());
});
