'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const data = require('../src/puzzle-data');
const { proveMaterial } = require('../scripts/puzzles/material-proof');
const { METHOD, proveMaterialBound } = require('../scripts/puzzles/material-bound-probe');
const { placementFromMap } = require('../src/profile-fen');
const FREE = '7k/q7/8/8/8/8/1P6/R6K w - - 0 1';
let live = 0;
function chessBoard(fen) {
  const game = new Chess(fen); live++;
  return { fen: () => game.fen(), turn: () => game.turn(), isCheck: () => game.isCheck(),
    moves: () => data.legalUcis(game), san: uci => game.moves({ verbose: true }).find(row => data.uciOf(row) === uci)?.san,
    push(uci) { try { return Boolean(data.playUci(game, uci)); } catch { return false; } },
    outcome: () => game.isGameOver() ? { reason: game.isCheckmate() ? 'checkmate' : 'draw',
      result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
    dispose() { live--; } };
}
const chessRules = { createBoard: chessBoard };
test.afterEach(() => assert.equal(live, 0, 'every diagnostic board is disposed'));

test('a proved exact-one material certificate independently replays under the legacy verifier', async () => {
  const proof = await proveMaterialBound({ rules: chessRules, initialFen: FREE, moves: 1, nodeLimit: 10000, timeLimitMs: 10000 });
  assert.equal(proof.status, 'proved'); assert.equal(proof.method, METHOD); assert.equal(proof.solution.move, 'a1a7');
  assert.equal(proof.rootUniquenessAudited, true); assert.equal(proof.candidateOnly, false);
  assert.equal(proof.minimalLengthAudited, false); assert.deepEqual(proof.metrics.boundsEntered, [1]);
  const replay = await data.replayPuzzle({ variant: 'chess', initialFen: FREE, initialMoves: [], fen: FREE,
    solverColor: 'w', goal: proof.goal, solution: proof.solution }, { createGame: fen => new Chess(fen) });
  assert.equal(replay.moves, 1); assert(replay.leaves > 0);
});

test('a fixed root strategy never claims uniqueness over omitted legal moves', async () => {
  const fen = '7k/q1R5/8/8/8/8/1P6/R6K w - - 0 1';
  const full = await proveMaterialBound({ rules: chessRules, initialFen: fen, moves: 1, nodeLimit: 10000, timeLimitMs: 10000 });
  assert.equal(full.status, 'ambiguous');
  const fixed = await proveMaterialBound({ rules: chessRules, initialFen: fen, moves: 1, rootMoves: ['a1a7'], nodeLimit: 10000, timeLimitMs: 10000 });
  assert.equal(fixed.status, 'proved'); assert.equal(fixed.candidateOnly, true); assert.equal(fixed.rootUniquenessAudited, false);
  assert.deepEqual(fixed.metrics.rootMovesConsidered, ['a1a7']);
  await data.replayPuzzle({ variant: 'chess', initialFen: fen, initialMoves: [], fen,
    solverColor: 'w', goal: fixed.goal, solution: fixed.solution }, { createGame: f => new Chess(f) });
  await assert.rejects(proveMaterialBound({ rules: chessRules, initialFen: fen, rootMoves: ['a1h8'] }), /not legal/);
});

test('deep PV hints retain a real two-move fork certificate with every defense independently replayed', async () => {
  const fen = '8/7k/8/3N4/6q1/8/1P6/K7 w - - 0 1';
  const proof = await proveMaterialBound({ rules: chessRules, initialFen: fen, moves: 2,
    pv: ['d5f6','h7h8','f6g4'], nodeLimit: 10000, timeLimitMs: 10000 });
  assert.equal(proof.status, 'proved'); assert.equal(proof.solution.move, 'd5f6');
  assert.deepEqual(proof.metrics.boundsEntered, [2]); assert(proof.metrics.deeperHintUses > 0);
  const replay = await data.replayPuzzle({ variant: 'chess', initialFen: fen, initialMoves: [], fen,
    solverColor: 'w', goal: proof.goal, solution: proof.solution }, { createGame: f => new Chess(f) });
  assert.equal(replay.moves, 2); assert(replay.leaves > 0);
});

// A finite protocol graph, deliberately not a claim about a chess position.
// The shallow alternative has an unresolved tactical settling horizon, while
// the three-move strategy is fully answerable. Both defender aliases lead to
// the same state/ledger so safe transposition hits are also exercised.
function boundGraph() {
  const byFen = new Map(), states = new Map(); let active = 0;
  function state(id, side, counter, gain = false, drawn = false) {
    const markers = ['a2','b2','c2','d2','e2','f2','g2','h2','a3','b3','c3','d3','e3','f3'];
    const map = new Map([['a1','K'],['b1','R'],['h8','k'],[markers[counter % markers.length],'P']]);
    if (!gain) map.set('e8','q');
    const placement = placementFromMap(map);
    const s = { id, fen: `${placement} ${side} - - ${counter} ${counter + 1}`, side, drawn, edges: new Map() };
    states.set(id, s); byFen.set(s.fen, s); return s;
  }
  const r = state('root', 'w', 0), d1 = state('d1', 'b', 1), s2 = state('s2', 'w', 2),
    d3 = state('d3', 'b', 3), s4 = state('s4', 'w', 4), d5 = state('d5', 'b', 5, true),
    s6 = state('s6', 'w', 6, true), dead = state('dead', 'b', 50, false, true),
    alt1 = state('alt1', 'b', 11, true), alt2 = state('alt2', 'w', 12, true),
    alt3 = state('alt3', 'w', 13, true);
  const edge = (from, move, to, san = 'Quiet') => from.edges.set(move, { state: to, san });
  edge(r, 'b1b2', d1); edge(r, 'b1c1', dead); edge(r, 'b1d1', alt1, 'Rxe8');
  for (const move of ['h8g8', 'h8h7']) edge(d1, move, s2);
  edge(s2, 'b2b3', d3); edge(s2, 'b2c2', dead);
  for (const move of ['h7g7', 'h7h8']) edge(d3, move, s4);
  edge(s4, 'b3e3', d5, 'Rxe3'); edge(s4, 'b3c3', dead);
  for (const move of ['h8g8', 'h8h7']) edge(d5, move, s6);
  edge(s6, 'b1b2', dead);
  edge(alt1, 'h8h7', alt2); edge(alt2, 'b1b2', dead);
  function pass(s, captureNext) {
    const fields = s.fen.split(' '); fields[1] = 'b'; fields[4] = String(Number(fields[4]) + 1);
    const p = { id: s.id + '-pass', fen: fields.join(' '), side: 'b', drawn: false, edges: new Map() };
    byFen.set(p.fen, p); if (captureNext) edge(p, 'h8b1', captureNext, 'Rxb1'); return p;
  }
  pass(s6); pass(alt2, alt3); pass(alt3, alt3);
  const rules = { createBoard(fen) {
    let current = byFen.get(fen); if (!current) throw new Error('Unknown protocol fixture position.'); active++;
    return { fen: () => current.fen, turn: () => current.side, isCheck: () => false,
      moves: () => [...current.edges.keys()], san: move => current.edges.get(move)?.san,
      push(move) { const next = current.edges.get(move); if (!next) return false; current = next.state; return true; },
      outcome: () => current.drawn ? { reason: 'draw', result: '1/2-1/2' } : null,
      dispose() { active--; } };
  } };
  return { rules, fen: r.fen, active: () => active,
    pv: ['b1b2', 'h8h7', 'b2b3', 'h7h8', 'b3e3', 'h8h7'] };
}

test('the exact-three question is reached even when the legacy iterative query stops on a shorter unknown', async () => {
  const fixture = boundGraph(), base = { rules: fixture.rules, initialFen: fixture.fen,
    settlePlies: 1, nodeLimit: 10000, timeLimitMs: 10000 };
  const legacy = await proveMaterial({ ...base, maxMoves: 3 });
  assert.equal(legacy.status, 'unproven'); assert.equal(legacy.reason, 'unresolved-settling-or-core-branch');
  const exact = await proveMaterialBound({ ...base, moves: 3, pv: fixture.pv });
  assert.equal(exact.status, 'proved'); assert.equal(exact.goal.moves, 3); assert.equal(exact.solution.move, 'b1b2');
  assert.deepEqual(exact.metrics.boundsEntered, [3]); assert.equal(exact.metrics.maximumCoreDepth, 2);
  assert(exact.metrics.deeperHintUses > 0); assert.equal(fixture.active(), 0);
});

test('PV ordering and cache reuse retain exact results while exposing separate costs', async () => {
  const fixture = boundGraph(), base = { rules: fixture.rules, initialFen: fixture.fen,
    moves: 3, settlePlies: 1, nodeLimit: 10000, timeLimitMs: 10000, pv: fixture.pv };
  const cached = await proveMaterialBound(base);
  const lexical = await proveMaterialBound({ ...base, ordering: 'lexical', maxCacheEntries: 0 });
  assert.equal(cached.status, lexical.status); assert.equal(cached.solution.move, lexical.solution.move);
  assert(cached.metrics.cacheHits > 0); assert.equal(lexical.metrics.cacheHits, 0);
  assert.equal(lexical.metrics.deeperHintUses, 0); assert(cached.metrics.boardCreations < lexical.metrics.boardCreations);
  const partial = await proveMaterialBound({ ...base, pv: ['b1b2', 'h8h7', 'a1a8'] });
  assert.equal(partial.status, cached.status); assert.equal(partial.metrics.ignoredPvTail, 1);
  assert.equal(fixture.active(), 0);
});

test('source history, budgets, cancellation and invalid settings stay outside accepted results', async () => {
  const limited = await proveMaterialBound({ rules: chessRules, initialFen: FREE, moves: 3, nodeLimit: 1 });
  assert.equal(limited.status, 'unproven'); assert.equal(limited.reason, 'proof-node-limit');
  assert.equal(limited.rootUniquenessAudited, false);
  assert.deepEqual(limited.metrics.boundsEntered, [3]);
  const stopped = new AbortController(); stopped.abort();
  await assert.rejects(proveMaterialBound({ rules: chessRules, initialFen: FREE, signal: stopped.signal }), { name: 'AbortError' });
  const cycle = ['a1a2', 'h8h7', 'a2a1', 'h7h8'];
  await assert.rejects(proveMaterialBound({ rules: chessRules, initialFen: FREE,
    initialMoves: [...cycle, ...cycle], moves: 1 }), /nonterminal/);
  await assert.rejects(proveMaterialBound({ rules: chessRules, initialFen: FREE, fen: 'changed' }), /differs/);
  for (const changes of [{ moves: 0 }, { moves: 4 }, { maxCacheEntries: -1 }, { rootMoves: [] }, { ordering: 'unknown' }]) {
    await assert.rejects(proveMaterialBound({ rules: chessRules, initialFen: FREE, ...changes }), /valid experimental/);
  }
});
