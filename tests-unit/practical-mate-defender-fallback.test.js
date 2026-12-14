'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { Chess } = require('chess.js');
const { traceMate, screenMate, POLICY } = require('../scripts/puzzles/practical/mate-screen-v3');
const previous = require('../scripts/puzzles/practical/mate-screen-v2');
const { makeRules } = require('../scripts/screen-puzzles');
const source = zlib.gunzipSync(fs.readFileSync(path.resolve(__dirname,
  '../experiments/puzzles/results/practical-preflight-001.mate-results.jsonl.gz')))
  .toString('utf8').trim().split('\n').map(JSON.parse);
const original = source.find(row => row.id === 'gwssC');
const copy = value => JSON.parse(JSON.stringify(value));
function advance(fen, line) {
  const game = new Chess(fen);
  for (const move of line) game.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });
  return game.fen();
}
const defenderFen = advance(original.fen, ['g5g6']);
const suffixFen = move => advance(defenderFen, [move]);
function defenderReceipt(first = 'f8f7', second = 'f8f5') {
  const pv = move => move === 'f8f7' ? [move, 'g6f7', 'g8f8', 'h5h8']
    : [move, 'h5h7', 'g8f8', 'h7h8'];
  return { complete: true, bestmove: first, lines: [
    { multipv: 1, depth: 14, score: { type: 'mate', value: -2 }, pv: pv(first) },
    { multipv: 2, depth: 14, score: { type: 'mate', value: -2 }, pv: pv(second) },
  ] };
}
function suffixReceipt() {
  return { complete: true, lines: [
    { multipv: 1, depth: 14, score: { type: 'mate', value: 2 }, pv: ['h5h7', 'g8f8', 'h7h8'] },
    { multipv: 2, depth: 14, score: { type: 'cp', value: 0 }, pv: ['a1a2'] },
  ] };
}
function setup({ pair = defenderReceipt(), mapSuffix = () => suffixReceipt(), modifyRoot } = {}) {
  const calls = [];
  const analyze = async query => {
    const { signal, ...saved } = query; calls.push(saved);
    const found = original.searches.find(search => search.query.fen === query.fen);
    if (found) {
      assert.deepEqual(saved, found.query);
      const receipt = copy(found.receipt);
      if (query.fen === original.fen) modifyRoot?.(receipt);
      return receipt;
    }
    if (query.fen === defenderFen) {
      assert.equal(query.multipv, 2); assert.equal(query.nodes, 250000); assert.equal(query.depth, 14);
      return copy(pair);
    }
    assert([suffixFen('f8f5'), suffixFen('f8f6')].includes(query.fen), 'no unbounded or unexpected branch search');
    return mapSuffix(query.fen);
  };
  return { input: { rules: makeRules(), fen: original.fen, solverColor: original.solverColor,
    lichessSolution: original.expectedSolution, analyze }, calls };
}

test('gwssC can use the second equally losing defense and retain a valid unique displayed line', async () => {
  const { input, calls } = setup();
  const result = await traceMate(input);
  assert.equal(result.answerPolicy, POLICY); assert.equal(result.status, 'unique-mate-line-candidate');
  assert.equal(result.policyEligible, true); assert.equal(result.verifiedMate, true); assert.equal(result.failure, null);
  assert.equal(result.previousPolicyStatus, 'nonunique-continuation');
  assert.equal(result.solverAlternativeReview[0].evaluated, false);
  assert.equal(result.solverAlternativeReview[0].alternativeMove, 'h5h7');
  assert.deepEqual(result.solverAlternativeReview[0].pv, ['h5h7', 'g8f8', 'h7h8']);
  assert.equal(result.solverAlternativeReview[0].pvReplay.legal, true);
  assert.equal(result.solverAlternativeReview[0].pvReplay.terminal.result, '1-0');
  assert.deepEqual(result.played, ['g5g6', 'f8f5', 'h5h7', 'g8f8', 'h7h8']);
  assert.deepEqual(result.solverLine, ['g5g6', 'h5h7', 'h7h8']);
  assert.equal(result.rootMateDistance, 3); assert.equal(result.mateMoves, 3);
  assert.equal(result.actualSolverMoves, 3); assert.equal(result.engineSearches, 4); assert.equal(calls.length, 4);
  assert.equal(result.sameFullLine, true); assert.equal(result.sameSolverLine, true);
  assert.equal(result.defenderFallback.selected.rank, 2);
  assert.equal(result.defenderFallback.selected.move, 'f8f5');
  assert.equal(result.defenderFallback.original.status, 'nonunique-continuation');
  assert.deepEqual(result.defenderFallback.original.steps[1].acceptedMoves, []);
  assert.equal(result.defenderFallback.attempts.length, 2);
  assert.equal(result.defenderFallback.attempts[0].skipped, true);
  assert.equal(result.defenderFallback.defender.receipt.lines[1].score.value, -2);
  assert.equal(result.solutionTree.allLegalDefenses, false);
  assert.equal(result.solutionTree.root.choices[0].replies[0].move, 'f8f5');
  assert.deepEqual(result.steps.map(step => step.step), [1, 2, 3]);
  assert.equal(result.steps[0].defenseFallbackRank, 2);
  assert.deepEqual(result.acceptedOpeningMoves, ['g5g6']);
  const game = new Chess(original.fen);
  for (const move of result.played) game.move({ from: move.slice(0, 2), to: move.slice(2, 4) });
  assert(game.isCheckmate());
  const baselineNodes = result.defenderFallback.original.tacticalStats.nodes;
  assert(result.tacticalStats.nodes > baselineNodes);
  assert.equal(result.exactMateFinishes, 2, 'both abandoned and accepted finishing checks count as work');
});

test('a fresh best defender line may replace the older solver-PV defense', async () => {
  const { input, calls } = setup({ pair: defenderReceipt('f8f6', 'f8f5') });
  const result = await traceMate(input);
  assert.equal(result.policyEligible, true); assert.equal(result.defenderFallback.selected.rank, 1);
  assert.equal(result.played[1], 'f8f6'); assert.equal(result.sameFullLine, false);
  assert.equal(result.sameSolverLine, true); assert.equal(calls.length, 4);
  assert.equal(result.defenderFallback.attempts.length, 1);
});

test('only two fresh defender ranks may be tried, and failed suffix work remains recorded', async () => {
  const { input, calls } = setup({ pair: defenderReceipt('f8f6', 'f8f5'), mapSuffix: fen => {
    if (fen === suffixFen('f8f6')) return { complete: false, lines: [] };
    return suffixReceipt();
  } });
  const result = await traceMate(input);
  assert.equal(result.policyEligible, true); assert.equal(result.defenderFallback.selected.rank, 2);
  assert.equal(result.defenderFallback.attempts.length, 2);
  assert.equal(result.defenderFallback.attempts[0].accepted, false);
  assert.equal(result.defenderFallback.attempts[0].result.status, 'inconclusive');
  assert.equal(result.engineSearches, 5); assert.equal(calls.length, 5);
  assert(result.preflights.some(scan => scan.fallbackAttempt === 1));
  assert(result.preflights.some(scan => scan.fallbackAttempt === 2));
});

test('supplied benchmark answers do not control alternative defense selection', async () => {
  const { input } = setup(); input.lichessSolution = ['a1a8'];
  const result = await traceMate(input);
  assert.equal(result.policyEligible, true); assert.equal(result.played[1], 'f8f5');
  assert.equal(result.sameFullLine, false); assert.equal(result.sameSolverLine, false);
});

for (const [name, change, reason] of [
  ['incomplete pair', pair => pair.complete = false, 'incomplete-defender-multipv'],
  ['missing pair', pair => pair.lines.pop(), 'missing-defender-pair'],
  ['malformed row', pair => pair.lines[1] = null, 'invalid-defender-fields'],
  ['bounded score', pair => pair.lines[1].score.bound = 'upperbound', 'bounded-defender-score'],
  ['unequal depth', pair => pair.lines[1].depth--, 'unequal-defender-depths'],
  ['insufficient depth', pair => pair.lines.forEach(line => line.depth = 3), 'defender-depth-below-mate-horizon'],
  ['centipawn runner-up', pair => pair.lines[1].score = { type: 'cp', value: -999 }, 'defender-not-losing-by-mate'],
  ['defender winning mate', pair => pair.lines[1].score.value = 2, 'defender-not-losing-by-mate'],
  ['faster losing defense', pair => pair.lines[1].score.value = -1, 'different-defender-mate-distance'],
  ['slower mate distance', pair => pair.lines.forEach(line => line.score.value = -3), 'different-defender-mate-distance'],
  ['illegal defense', pair => pair.lines[1].pv[0] = 'a1a8', 'illegal-defender-move'],
  ['duplicate defense', pair => pair.lines[1].pv = [...pair.lines[0].pv], 'duplicate-defender-move'],
  ['inconsistent final bestmove', pair => pair.bestmove = 'f8f5', 'defender-bestmove-mismatch'],
  ['illegal later PV move', pair => pair.lines[1].pv[1] = 'a1a8', 'illegal-defender-pv'],
]) {
  test(`${name} cannot replace the original rejected continuation`, async () => {
    const pair = defenderReceipt(); change(pair);
    const { input, calls } = setup({ pair });
    const result = await traceMate(input);
    assert.equal(result.status, 'nonunique-continuation'); assert.equal(result.policyEligible, false);
    assert.equal(result.defenderFallback.reason, reason); assert.equal(result.engineSearches, 3); assert.equal(calls.length, 3);
    assert.equal(result.defenderFallback.attempts.length, 0);
    assert.deepEqual(result.played, result.defenderFallback.original.played);
  });
}

test('a legal alternate defense still needs a valid unique continuation of exactly the declared length', async () => {
  const { input, calls } = setup({ mapSuffix: () => {
    const receipt = suffixReceipt(); receipt.lines[1].score = { type: 'mate', value: 2 }; return receipt;
  } });
  const result = await traceMate(input);
  assert.equal(result.status, 'nonunique-continuation'); assert.equal(result.policyEligible, false);
  assert.equal(result.defenderFallback.reason, 'no-valid-equal-mate-defense');
  assert.equal(result.defenderFallback.attempts[1].result.policyEligible, false);
  assert.equal(calls.length, 4);
});

for (const distance of [1, 3]) test(`a suffix reporting mate ${distance} cannot replace a mate-two continuation`, async () => {
  const { input } = setup({ mapSuffix: () => {
    const receipt = suffixReceipt(); receipt.lines[0].score.value = distance; return receipt;
  } });
  const result = await traceMate(input);
  assert.equal(result.policyEligible, false); assert.equal(result.status, 'nonunique-continuation');
  assert.equal(result.defenderFallback.reason, 'no-valid-equal-mate-defense');
  assert.equal(result.defenderFallback.attempts[1].accepted, false);
});

test('an exact missing final mate cannot be hidden by selecting a weaker defense', async () => {
  const { input, calls } = setup({ modifyRoot: receipt => receipt.lines[0].score.value = 2 });
  const result = await traceMate(input);
  assert.equal(result.policyEligible, false); assert.equal(result.status, 'inconclusive');
  assert.equal(result.defenderFallback.attempted, false);
  assert.equal(result.defenderFallback.reason, 'exact-final-mate-refutation');
  assert.equal(calls.length, 1);
});

test('an ambiguous nonterminal opening cannot be rescued by a more convenient defense', async () => {
  const { input, calls } = setup({ modifyRoot: receipt => receipt.lines[1].score = { type: 'mate', value: 3 } });
  const result = await traceMate(input);
  assert.equal(result.status, 'ambiguous-first-move'); assert.equal(result.policyEligible, false);
  assert.equal(result.defenderFallback.attempted, false); assert.equal(calls.length, 2);
});

test('root-only screening retains its actual v2 policy identity', async () => {
  const row = source.find(row => row.id === '3XeWL');
  const result = await screenMate({ rules: makeRules(), fen: row.fen, analyze: async () => { throw Error('No engine'); } });
  assert.equal(result.method, previous.METHOD); assert.equal(result.answerPolicy, previous.POLICY);
  assert.equal(result.engineSearches, 0); assert.equal(result.policyEligible, true);
});

test('already acceptable mate lines do not trigger fallback or extra engine searches', async () => {
  const row = source.find(row => row.id === 'x1P5P'); let cursor = 0;
  const input = { rules: makeRules(), fen: row.fen, solverColor: row.solverColor, analyze: async query => {
    const saved = row.searches[cursor++]; assert(saved); assert.equal(saved.query.fen, query.fen); return copy(saved.receipt);
  } };
  const result = await traceMate(input);
  assert.equal(result.status, 'mate-line-candidate'); assert.equal(result.policyEligible, true);
  assert.equal(result.defenderFallback.reason, 'baseline-eligible');
  assert.equal(result.engineSearches, row.searches.length); assert.equal(cursor, row.searches.length);
  const baseline = await previous.traceMate({ ...input, analyze: async query => copy(row.searches.find(s => s.query.fen === query.fen).receipt) });
  assert.deepEqual(result.played, baseline.played); assert.deepEqual(result.solutionTree, baseline.solutionTree);
});

test('cancellation and failed native requests propagate rather than accepting a partially tried fallback', async () => {
  const controller = new AbortController(), { input } = setup();
  const analyze = input.analyze;
  input.signal = controller.signal;
  input.analyze = async query => { const receipt = await analyze(query); if (query.fen === defenderFen) controller.abort(); return receipt; };
  await assert.rejects(traceMate(input), { name: 'AbortError' });
  const next = setup(); const normal = next.input.analyze;
  next.input.analyze = async query => { if (query.fen === defenderFen) throw Error('Native protocol failed'); return normal(query); };
  await assert.rejects(traceMate(next.input), /Native protocol failed/);
});
