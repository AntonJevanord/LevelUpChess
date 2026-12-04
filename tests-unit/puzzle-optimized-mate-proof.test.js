'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { proveMate } = require('../scripts/puzzles/mate-proof');
const { proveMateOptimized } = require('../scripts/puzzles/mate-proof-optimized');
const { placementFromMap } = require('../src/profile-fen');
const ONE = '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1';
const TWO = '5r1k/6pp/4Q2N/8/8/8/8/1K6 w - - 0 1';

function chessRules() {
  let live = 0;
  const rules = { createBoard(fen) {
    const game = new Chess(fen); let disposed = false; live++;
    const request = uci => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
    return { fen: () => game.fen(), turn: () => game.turn(),
      moves: () => game.moves({ verbose: true }).map(move => move.lan),
      san(uci) { const made = game.move(request(uci)); game.undo(); return made.san; },
      push(uci) { try { return Boolean(game.move(request(uci))); } catch { return false; } },
      outcome: () => game.isCheckmate() ? { reason: 'checkmate', result: game.turn() === 'w' ? '0-1' : '1-0' }
        : game.isDraw() ? { reason: 'draw', result: '1/2-1/2' } : null,
      dispose() { if (!disposed) { live--; disposed = true; } },
    };
  } };
  return { rules, get live() { return live; } };
}

// Finite legal-move protocol fixtures, not actual chess games or strength
// evidence. They isolate AND/OR, horizon and history semantics independently
// of engine discovery and deliberately use ordinary valid-looking FEN keys.
function graphRules(spec, { root = 'root', onMoves } = {}) {
  const entries = Object.entries(spec), byFen = new Map();
  let live = 0, created = 0, calls = 0;
  entries.forEach(([id, state], index) => {
    const square = `${'bcdefg'[index % 6]}${2 + Math.floor(index / 6)}`;
    state.id = id;
    state.fen ||= placementFromMap(new Map([['a1', 'K'], ['h8', 'k'], [square, 'N']]))
      + ` ${state.turn || 'w'} - - ${state.clock || 0} ${index + 1}`;
    byFen.set(state.fen, state);
  });
  const legal = state => state.mate || state.draw ? [] : Object.keys(state.moves || {});
  const rules = { createBoard(fen) {
    let state = byFen.get(fen), disposed = false; assert.ok(state, `Known graph FEN: ${fen}`); live++; created++;
    return { fen: () => state.fen, turn: () => state.fen.split(' ')[1],
      moves() { onMoves?.(++calls); return legal(state); },
      san(move) { assert.ok(legal(state).includes(move)); return spec[state.moves[move]].mate ? 'Q#' : 'Quiet'; },
      push(move) { if (!legal(state).includes(move)) return false; state = spec[state.moves[move]]; return true; },
      outcome: () => state.mate ? { result: '1-0', reason: 'checkmate' }
        : state.draw ? { result: '1/2-1/2', reason: 'stalemate' } : null,
      dispose() { if (!disposed) { live--; disposed = true; } },
    };
  } };
  return { rules, initialFen: spec[root].fen, spec, get live() { return live; }, get created() { return created; } };
}
function mateChain(length, options = {}) {
  const spec = { draw: { turn: 'b', draw: true }, mate: { turn: 'b', mate: true } };
  for (let index = 0; index < length * 2 - 1; index++) {
    const next = index === length * 2 - 2 ? 'mate' : `node${index + 1}`;
    spec[`node${index}`] = { turn: index % 2 ? 'b' : 'w', moves: index % 2
      ? { h8h7: next, h8g8: options.escape && index === 1 ? 'draw' : next }
      : { a1a2: next, a1b1: options.extraRootWin && index === 0 ? next : 'draw' } };
  }
  return graphRules(spec, { root: 'node0', onMoves: options.onMoves });
}
async function compare(request) {
  const old = await proveMate({ timeLimitMs: 20000, nodeLimit: 100000, ...request });
  const optimized = await proveMateOptimized({ timeLimitMs: 20000, nodeLimit: 100000, ...request });
  assert.equal(optimized.status, old.status);
  if (old.status === 'proved') {
    assert.equal(optimized.moves, old.moves);
    assert.deepEqual(optimized.solution, old.solution);
    assert.equal(optimized.allLegalDefenses, true);
    assert.equal(optimized.uniqueness, old.uniqueness);
  }
  return { old, optimized };
}

test('ordinary mate-one and smothered mate-two agree with the original certificates', async () => {
  const fixture = chessRules();
  const blackMate = '8/8/8/8/8/1qk5/PP6/K7 b - - 0 1';
  for (const [initialFen, maxMoves] of [[ONE, 1], [TWO, 2], [blackMate, 1]]) {
    const { optimized } = await compare({ rules: fixture.rules, initialFen, maxMoves });
    assert.equal(optimized.status, 'proved'); assert.equal(optimized.moves, maxMoves);
    assert.ok(optimized.metrics.existenceQueries > 0);
    assert.ok(optimized.metrics.auditQueries > 0);
    assert.equal(fixture.live, 0);
  }
});

test('a real king escape and alternative mating moves keep their original classifications', async () => {
  const fixture = chessRules();
  const escaped = await compare({ rules: fixture.rules, initialFen: TWO.replace('6pp', '6p1'), maxMoves: 2 });
  assert.notEqual(escaped.optimized.status, 'proved');
  const ambiguous = await compare({ rules: fixture.rules, initialFen: '7k/5K2/6Q1/8/8/8/8/8 w - - 0 1', maxMoves: 1 });
  assert.equal(ambiguous.optimized.status, 'ambiguous');
  assert.equal(ambiguous.optimized.ambiguity.ply, 0);
  assert.equal(ambiguous.optimized.ambiguity.winningMoves.length, 2);
  assert.equal(fixture.live, 0);
});

test('promotion choices, en passant rights and castling remain part of exact mate-one proofs', async () => {
  const fixture = chessRules();
  const cases = [
    ['8/6Pk/5K2/8/8/4B3/8/6R1 w - - 0 1', 'g7g8q'],
    ['8/8/8/R1PpkPP1/8/B1P2K2/8/8 w - d6 0 1', 'c5d6'],
    ['4R3/8/8/8/8/5k1P/4N3/4K2R w K - 0 1', 'e1g1'],
  ];
  for (const [initialFen, expected] of cases) {
    const { optimized } = await compare({ rules: fixture.rules, initialFen, maxMoves: 1 });
    assert.equal(optimized.status, 'proved'); assert.equal(optimized.solution.move, expected);
  }
  for (const initialFen of [cases[1][0].replace(' - d6 ', ' - - '), cases[2][0].replace(' w K ', ' w - ')]) {
    assert.equal((await compare({ rules: fixture.rules, initialFen, maxMoves: 1 })).optimized.status, 'no-forced-mate');
  }
  assert.equal(fixture.live, 0);
});

test('quiet keys and three- through five-move bounds retain every defense', async () => {
  for (const length of [2, 3, 4, 5]) {
    const graph = mateChain(length);
    const probe = graph.rules.createBoard(graph.initialFen);
    try { assert.equal(probe.san('a1a2'), 'Quiet'); }
    finally { probe.dispose(); }
    assert.equal(graph.live, 0);
    const fixture = mateChain(length);
    const { optimized } = await compare({ ...fixture, maxMoves: length,
      preferredMoves: ['a1b1', 'not-a-legal-move'], pv: ['a1a2', 'h8h7', 'stale-hint'] });
    assert.equal(optimized.status, 'proved'); assert.equal(optimized.moves, length);
    const visit = (node, remaining) => {
      assert.equal(node.move, 'a1a2');
      if (remaining === 1) assert.deepEqual(node.replies, []);
      else { assert.deepEqual(node.replies.map(reply => reply.move).sort(), ['h8g8', 'h8h7']); node.replies.forEach(reply => visit(reply.next, remaining - 1)); }
    };
    visit(optimized.solution, length); assert.equal(fixture.live, 0);
  }
});

test('root ambiguity is witnessed and one refuting legal defense disproves the forced line', async () => {
  for (const [options, expected] of [[{ extraRootWin: true }, 'ambiguous'], [{ escape: true }, 'no-forced-mate']]) {
    const graph = mateChain(3, options), { optimized } = await compare({ ...graph, maxMoves: 3 });
    assert.equal(optimized.status, expected); assert.equal(graph.live, 0);
    if (expected === 'ambiguous') {
      assert.equal(optimized.ambiguity.ply, 0);
      assert.deepEqual([...optimized.ambiguity.winningMoves].sort(), ['a1a2', 'a1b1']);
    }
  }
});

test('uniqueness uses the remaining root bound even after a weaker defense', async () => {
  const graph = graphRules({
    root: { turn: 'w', moves: { a1a2: 'defense', a1b1: 'draw' } },
    defense: { turn: 'b', moves: { h8h7: 'fast', h8g8: 'slow' } },
    fast: { turn: 'w', moves: { a1a2: 'mate', a1b1: 'longDefense' } },
    longDefense: { turn: 'b', moves: { h8h7: 'longFinish' } },
    longFinish: { turn: 'w', moves: { a1a2: 'mate' } },
    slow: { turn: 'w', moves: { a1a2: 'slowDefense' } },
    slowDefense: { turn: 'b', moves: { h8h7: 'slowFinish' } },
    slowFinish: { turn: 'w', moves: { a1a2: 'mate' } },
    mate: { turn: 'b', mate: true }, draw: { turn: 'b', draw: true },
  });
  const { optimized } = await compare({ ...graph, maxMoves: 3 });
  assert.equal(optimized.status, 'ambiguous');
  assert.equal(optimized.ambiguity.ply, 2);
  assert.equal(optimized.ambiguity.remainingPlies, 3);
  assert.equal(optimized.ambiguity.fen, graph.spec.fast.fen);
  assert.equal(graph.live, 0);
});

test('too-short detection precedes uniqueness and memoization can be disabled or capped', async () => {
  const graph = mateChain(2, { extraRootWin: true });
  const { optimized } = await compare({ ...graph, minMoves: 3, maxMoves: 3 });
  assert.equal(optimized.status, 'too-short');
  assert.equal(optimized.metrics.auditQueries, 0);
  for (const maxCacheEntries of [0, 1, 32]) {
    const fixture = mateChain(3);
    const result = await proveMateOptimized({ ...fixture, maxMoves: 3, timeLimitMs: 0, maxCacheEntries });
    assert.equal(result.status, 'proved'); assert.ok(result.metrics.cacheEntries <= maxCacheEntries);
    if (maxCacheEntries === 0) assert.equal(result.metrics.cacheHits, 0);
    if (maxCacheEntries === 32) assert.ok(result.metrics.cacheHits > 0, 'identical complete history contexts reuse completed facts');
    assert.equal(fixture.live, 0);
  }
  assert.equal(graph.live, 0);
});

test('same source position with different repetition history retains its draw meaning', async () => {
  const graph = graphRules({
    root: { turn: 'w', moves: { a1a2: 'cycle', a1b1: 'mate' } },
    cycle: { turn: 'b', moves: { h8h7: 'root' } },
    mate: { turn: 'b', mate: true },
  });
  const fresh = await compare({ ...graph, maxMoves: 2 }); assert.equal(fresh.optimized.status, 'proved');
  const repeated = await compare({ ...graph, maxMoves: 2, initialMoves: ['a1a2', 'h8h7', 'a1a2', 'h8h7'] });
  assert.equal(repeated.optimized.status, 'no-forced-mate');
  const freshAgain = await proveMateOptimized({ ...graph, maxMoves: 2 });
  assert.equal(freshAgain.status, 'proved'); assert.equal(graph.live, 0);
});

test('horizon, fifty-move clock, exact root FEN and terminal source history remain enforced', async () => {
  const graph = mateChain(3);
  assert.equal((await compare({ ...graph, maxMoves: 2 })).optimized.status, 'no-forced-mate');
  assert.equal((await compare({ ...graph, maxMoves: 3 })).optimized.status, 'proved');
  assert.equal(graph.live, 0);
  const fixture = chessRules();
  assert.equal((await compare({ rules: fixture.rules, initialFen: TWO.replace('0 1', '99 1'), maxMoves: 2 })).optimized.status, 'no-forced-mate');
  const cycle = ['b1b2', 'f8f7', 'b2b1', 'f7f8'];
  await assert.rejects(proveMateOptimized({ rules: fixture.rules, initialFen: TWO, initialMoves: [...cycle, ...cycle] }), /nonterminal solver turn/);
  await assert.rejects(proveMateOptimized({ rules: fixture.rules, initialFen: ONE, fen: TWO }), /differs from/);
  await assert.rejects(proveMateOptimized({ rules: fixture.rules, initialFen: ONE, initialMoves: ['a1a2'] }), /cannot be replayed/);
  assert.equal(fixture.live, 0);
});

test('incomplete node/time work is unknown and cancellation always disposes boards', async t => {
  const graph = mateChain(3);
  const limited = await proveMateOptimized({ ...graph, maxMoves: 3, nodeLimit: 1, timeLimitMs: 0 });
  assert.equal(limited.status, 'unproven'); assert.equal(limited.reason, 'proof-node-limit');
  assert.equal(limited.metrics.cacheEntries, 0, 'the incomplete root is not cached as a loss');
  assert.equal((await proveMateOptimized({ ...graph, maxMoves: 3, timeLimitMs: 0 })).status, 'proved');
  assert.equal(graph.live, 0);
  let clock = 0;
  const date = t.mock.method(Date, 'now', () => clock++);
  const timed = await proveMateOptimized({ ...graph, maxMoves: 3, timeLimitMs: 1 });
  assert.equal(timed.status, 'unproven'); assert.equal(timed.reason, 'proof-time-limit');
  date.mock.restore();
  assert.equal(graph.live, 0);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(proveMateOptimized({ ...graph, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(graph.live, 0);
  const during = new AbortController();
  const interrupted = mateChain(4, { onMoves: calls => { if (calls > 8) during.abort(); } });
  await assert.rejects(proveMateOptimized({ ...interrupted, maxMoves: 4, signal: during.signal }), { name: 'AbortError' });
  assert.equal(interrupted.live, 0);
});

test('the native Vanguard mate agrees with the old custom-movement proof', async () => {
  const { createMatchRules } = require('../dist/balance-rules.cjs');
  const profile = require('../src/playable-v19-level3-expanded-profile.json');
  const rules = await createMatchRules({ profile });
  const initialFen = '6k1/X7/5K2/8/8/8/8/8 w - - 0 1';
  const { optimized } = await compare({ rules, initialFen, maxMoves: 1 });
  assert.equal(optimized.status, 'proved'); assert.equal(optimized.solution.move, 'a7g7');
});
