'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const policy = require('../scripts/puzzles/goal-screen-policy');
const data = require('../src/puzzle-data');
let alive = 0;
const request = move => ({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });
const rules = { createBoard(fen) {
  const game = new Chess(fen); alive++;
  return { fen: () => game.fen(), turn: () => game.turn(), isCheck: () => game.isCheck(),
    moves: () => data.legalUcis(game), san(move) { const made = game.move(request(move)); game.undo(); return made.san; },
    push(move) { try { return Boolean(game.move(request(move))); } catch { return false; } },
    outcome: () => game.isGameOver() ? { result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2', reason: game.isCheckmate() ? 'checkmate' : 'draw' } : null,
    dispose() { alive--; } };
} };
const FREE = '7k/q7/8/8/8/8/1P6/R6K w - - 0 1';
const ONE = '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1';
const settings = { maxMoves: 3, minimumGain: 200 };
const score = value => ({ type: 'cp', value });
function screen(first, second, a = score(500), b = score(100)) {
  return { complete: true, depth: 12, bestmoveConsistent: true, bestmove: first[0],
    lines: [{ multipv: 1, depth: 12, pv: first, score: a }, { multipv: 2, depth: 12, pv: second, score: b }] };
}
function route(fen, search, overrides = {}, more = {}) { return policy.routeScreen({
  item: { rules, fen, solverColor: fen.split(' ')[1], ...more }, search, settings: { ...settings, ...overrides } }); }
const attackGoals = result => result.routes.filter(row => row.goal !== 'rescue').map(row => row.goal);
test.afterEach(() => assert.equal(alive, 0));

test('positive exact mate routes only the mate goal and keeps fresh hints', () => {
  const result = route(ONE, screen(['g6g7'], ['f6f5'], { type: 'mate', value: 1 }, score(600)));
  assert.deepEqual(attackGoals(result), ['mate']);
  assert.deepEqual(result.routes.find(row => row.goal === 'mate').pv, ['g6g7']);
  assert.equal(result.decisions.find(row => row.goal === 'material').status, 'deprioritized');
  const outside = route(ONE, screen(['g6g7'], ['f6f5'], { type: 'mate', value: 4 }, score(600)));
  assert.deepEqual(attackGoals(outside), []);
});
test('two lines reporting in-bound mates are likely ambiguous, not certified absent', () => {
  const result = route('7k/5K2/6Q1/8/8/8/8/8 w - - 0 1', screen(['g6g7'], ['g6g8'], { type: 'mate', value: 1 }, { type: 'mate', value: 1 }));
  assert.deepEqual(attackGoals(result), []);
  assert.equal(result.decisions.find(row => row.goal === 'mate').status, 'deprioritized');
  assert.match(result.scope, /not certified absent/);
});
test('large cp advantage without a concrete material sequence does not run attacking proofs', () => {
  const result = route(new Chess().fen(), screen(['e2e4','e7e5'], ['d2d4','d7d5'], score(900), score(-500)));
  assert.deepEqual(attackGoals(result), []);
  assert.equal(result.decisions.find(row => row.goal === 'mate').reason, 'cp-score-alone-does-not-nominate-forced-mate');
});
test('material routing measures gain from the root even when the engine says the solver is losing', () => {
  const result = route(FREE, screen(['a1a7','h8g8'], ['a1a6','h8g8'], score(-300), score(-1000)));
  assert.deepEqual(attackGoals(result), ['material']);
  assert.equal(result.diagnostics.material[0].baseline, -300);
  assert.equal(result.diagnostics.material[0].settledPvGain, 900);
  assert.equal(result.routes.find(row => row.goal === 'material').screenMoves, 1);
});
test('a nominal capture that loses material on recapture does not qualify', () => {
  const result = route('3r3k/3r4/8/8/8/8/1P6/3Q3K w - - 0 1', screen(['d1d7','d8d7'], ['d1d2','h8g8']));
  assert.deepEqual(attackGoals(result), []);
  assert.equal(result.diagnostics.material[0].materialTrace[1].gain, -400);
});
test('follow-up recaptures can remove a transient core gain; captures outside the requested core cannot nominate it', () => {
  const result = route('n6r/3b2k1/8/2N5/8/8/1P6/Q5K1 w - - 0 1',
    screen(['c5d7','g7f7','a1a8','h8a8'], ['c5e6','g7f7']), { maxMoves: 1 });
  assert.deepEqual(attackGoals(result), []);
  assert.equal(result.diagnostics.material[0].reason, 'pv-recapture-or-terminal-result-removes-material-signal');
  const late = route(FREE, screen(['a1a6','h8g8','a6a7'], ['a1a2','h8g8']), { maxMoves: 1 });
  assert.deepEqual(attackGoals(late), []);
  assert.equal(late.diagnostics.material[0].reason, 'no-solver-capture-or-promotion-in-core');
});
test('promotion is a material signal; two qualifying alternatives are deprioritized', () => {
  const promoted = route('7k/P7/8/8/8/8/1P6/7K w - - 0 1', screen(['a7a8q','h8g7'], ['h1g1','h8g8']));
  assert.deepEqual(attackGoals(promoted), ['material']);
  assert.equal(promoted.diagnostics.material[0].settledPvGain, 800);
  const ambiguous = route('7k/q1R5/8/8/8/8/1P6/R6K w - - 0 1', screen(['a1a7','h8g8'], ['c7a7','h8g8']));
  assert.deepEqual(attackGoals(ambiguous), []);
  assert.equal(ambiguous.decisions.find(row => row.goal === 'material').status, 'deprioritized');
});
test('recapture context is retained without automatically rejecting a valid tactical gain', () => {
  const result = route(FREE, screen(['a1a7','h8g8'], ['a1a6','h8g8']), {}, { row: { nomination: { possibleMissedRecapture: true } } });
  assert.deepEqual(attackGoals(result), ['material']); assert.equal(result.diagnostics.sourceRecaptureContext, true);
});
test('mixed depths, bounds, malformed or illegal PVs and inconsistent bestmove cannot route an attack', () => {
  const good = screen(['a1a7','h8g8'], ['a1a6','h8g8']);
  for (const mutate of [
    x => { x.complete = false; }, x => { x.bestmoveConsistent = false; }, x => { x.lines[1].depth--; },
    x => { x.lines[0].score.bound = 'lowerbound'; }, x => { x.bestmove = 'a1a2'; },
    x => { x.lines[1].score.value = 600; }, x => { x.lines[1].pv = ['h8a1']; },
    x => { x.lines[0].pv = ['a1a7','h8g8','a7a8','g8g9']; },
  ]) {
    const copy = structuredClone(good); mutate(copy); const result = route(FREE, copy);
    assert.deepEqual(attackGoals(result), []); assert(result.decisions.every(row => row.status === 'unknown'));
    assert.equal(result.routes[0].goal, 'rescue');
  }
});
test('when source history is supplied it must reach the exact screened root', () => {
  const source = new Chess(FREE), prefix = ['h1h2','h8g8'];
  for (const move of prefix) source.move(request(move));
  const fen = source.fen(), fresh = screen(['a1a7','g8f8'], ['a1a6','g8f8']);
  const good = route(fen, fresh, {}, { position: { initialFen: FREE }, initialMoves: prefix });
  assert.deepEqual(attackGoals(good), ['material']);
  const bad = route(fen, fresh, {}, { position: { initialFen: FREE }, initialMoves: ['a1a6','h8g8'] });
  assert.deepEqual(attackGoals(bad), []);
  assert(bad.decisions.every(row => row.reason === 'screen-history-does-not-reach-root'));
});
