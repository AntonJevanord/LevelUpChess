'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { cpLines, verifyPracticalMaterial, METHOD } = require('../scripts/puzzles/practical/material-screen-v4');
const { makeRules, materialBalance } = require('../scripts/screen-puzzles');

function graphFixture({ gain = 500 } = {}) {
  const graph = {
    root: { turn: 'w', balance: 0, moves: { a1a2: ['won', 'Rxa2'], a1a3: ['other', 'Ra3'] } },
    won: { turn: 'b', balance: gain, moves: { h8h7: ['rest', 'Kh7'] } },
    other: { turn: 'b', balance: 0, moves: { h8h7: ['rest', 'Kh7'] } },
    rest: { turn: 'w', balance: gain, moves: { g1h1: ['won', 'Kh1'] } },
  };
  const rules = { createBoard(fen) {
    assert(graph[fen]); let current = fen; const history = [];
    return { fen: () => current, turn: () => graph[current].turn,
      isCheck: () => false, outcome: () => null,
      moves: () => Object.keys(graph[current].moves),
      san: move => graph[current].moves[move]?.[1],
      push(move) { const next = graph[current].moves[move]?.[0]; if (!next) return false;
        history.push(current); current = next; return true; },
      undo() { assert(history.length); current = history.pop(); }, dispose() {} };
  } };
  const result = (second = { type: 'mate', value: -2 }) => ({ complete: true, lines: [
    { multipv: 1, depth: 14, score: { type: 'cp', value: 450 }, pv: ['a1a2', 'h8h7'] },
    { multipv: 2, depth: 14, score: second, pv: ['a1a3', 'h8h7'] },
  ] });
  return { rules, fen: 'root', materialBalance: position => graph[position].balance,
    analyze: async () => result(), result };
}

test('cp-best versus losing-mate runner-up is an ordinal choice, followed by the normal material audit', async () => {
  const f = graphFixture(), found = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1 });
  assert.equal(found.method, METHOD);
  assert.equal(found.status, 'engine-supported');
  assert.equal(found.reason, 'engine-order-and-bounded-tactical-audit');
  assert.equal(found.gain, 500);
  assert.equal(found.trace[0].scoreSeparation, 'cp-over-losing-mate');
  assert.equal(found.trace[0].gapCp, null, 'do not invent a cp conversion for mate');
  assert.equal(found.trace[0].secondMate, -2);
  assert.equal(found.trace[0].secondCp, null);
  assert.equal(found.answerUniqueness, 'not-proved');
});

test('a mixed root still needs actual material gain and cannot support a mate-valued best line', async () => {
  const noGain = graphFixture({ gain: 0 });
  const unresolved = await verifyPracticalMaterial({ ...noGain, maxSolverMoves: 1 });
  assert.equal(unresolved.status, 'unverified');
  assert.equal(unresolved.reason, 'material-target-not-stably-met-within-bound');
  const f = graphFixture();
  for (const lines of [
    [{ ...f.result().lines[0], score: { type: 'mate', value: 2 } }, f.result().lines[1]],
    [f.result().lines[0], { ...f.result().lines[1], score: { type: 'mate', value: 2 } }],
  ]) {
    assert.equal(cpLines({ complete: true, lines }, 2), null);
    const result = await verifyPracticalMaterial({ ...f, analyze: async () => ({ complete: true, lines }) });
    assert.equal(result.status, 'unverified'); assert.equal(result.reason, 'mate-valued-engine-lines');
    assert.equal(result.firstMove, null);
  }
});

test('centipawn gaps still need the declared threshold and identify a later failed step', async () => {
  const f = graphFixture(), lines = f.result({ type: 'cp', value: 350 }).lines;
  const result = await verifyPracticalMaterial({ ...f, analyze: async () => ({ complete: true, lines }) });
  assert.equal(result.status, 'rejected'); assert.equal(result.reason, 'no-clear-engine-move');
  assert.equal(result.step, 1); assert.equal(result.gapCp, 100);
});

function revisedRows() {
  const file = path.resolve(__dirname, '../experiments/puzzles/results/practical-revised-001.material-results.jsonl.gz');
  return zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').trim().split('\n').map(JSON.parse);
}

test('archived mixed-score roots choose the recorded best move but need a later search', async () => {
  const rows = revisedRows();
  for (const [id, firstMove, runnerMate] of [
    ['8wfch', 'd3f5', -1], ['Q1VGC', 'e4d2', -6], ['Vb695', 'c1g1', -8],
  ]) {
    const original = rows.find(row => row.id === id); assert(original);
    let calls = 0;
    const result = await verifyPracticalMaterial({ rules: makeRules(), materialBalance,
      fen: original.fen, solverColor: original.solverColor,
      analyze: async () => ++calls === 1 ? original.result.searches[0].receipt : { complete: false, lines: [] } });
    assert.equal(result.firstMove, firstMove);
    assert.equal(result.trace[0].scoreSeparation, 'cp-over-losing-mate');
    assert.equal(result.trace[0].secondMate, runnerMate);
    assert.equal(result.status, 'unverified', 'one archived receipt cannot prove the whole continuation');
    assert.equal(result.reason, 'incomplete-multipv');
    assert.equal(calls, 2);
  }
});

test('archived delayed-gain roots stay unverified at the declared three-move goal', async () => {
  const rows = revisedRows();
  for (const [id, firstMove] of [['37WF7', 'd1h5'], ['NRp9g', 'f3g5']]) {
    const original = rows.find(row => row.id === id); assert(original);
    const receipts = original.searches.map(search => search.receipt);
    let calls = 0;
    const result = await verifyPracticalMaterial({ rules: makeRules(), materialBalance,
      fen: original.fen, solverColor: original.solverColor, maxSolverMoves: 3,
      analyze: async () => receipts[calls++] });
    assert.equal(result.firstMove, firstMove);
    assert.equal(result.status, 'unverified');
    assert.equal(result.reason, 'material-target-not-stably-met-within-bound');
    assert.equal(calls, receipts.length);
  }
});

test('Poc3m exact mate in one defeats the apparent recapture at the audit horizon', async () => {
  const original = revisedRows().find(row => row.id === 'Poc3m'); assert(original);
  let calls = 0;
  const result = await verifyPracticalMaterial({ rules: makeRules(), materialBalance,
    fen: original.fen, solverColor: original.solverColor, maxSolverMoves: 1,
    analyze: async () => { calls++; return original.result.searches[0].receipt; } });
  assert.equal(result.status, 'engine-supported'); assert.equal(result.firstMove, 'c7d7');
  assert.equal(result.gain, 500); assert.equal(result.solverMoves, 1);
  assert.equal(result.trace[0].scoreSeparation, 'centipawn-gap');
  assert.equal(result.trace[0].gapCp, 869); assert.equal(result.totals.terminalSolverWins, 1);
  assert.equal(result.totals.captureBudgetReached, false); assert.equal(calls, 1);
});
