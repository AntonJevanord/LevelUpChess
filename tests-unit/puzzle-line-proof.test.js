'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { placementFromMap } = require('../src/profile-fen');
const { proveMateOptimized } = require('../scripts/puzzles/mate-proof-optimized');
const { proveMateLine, METHOD, UNIQUENESS_POLICY } = require('../scripts/puzzles/mate-proof-line');

// Finite legal-move protocol fixtures isolate branching, horizons and history.
// They are not chess positions used as strength or puzzle-yield evidence.
function graphRules(input, root = 'root') {
  const spec = structuredClone(input), states = new Map();
  let live = 0;
  for (const [index, state] of Object.values(spec).entries()) {
    state.fen ||= placementFromMap(new Map([['a1', 'K'], ['h8', 'k'], [`${'bcdefg'[index % 6]}${2 + Math.floor(index / 6)}`, 'N']]))
      + ` ${state.turn || 'w'} - - ${state.clock || 0} ${index + 1}`;
    states.set(state.fen, state);
  }
  const legal = state => state.mate || state.draw ? [] : Object.keys(state.moves || {});
  const rules = { createBoard(fen) {
    let state = states.get(fen), disposed = false; assert.ok(state, `Known graph FEN ${fen}`); live++;
    return { fen: () => state.fen, turn: () => state.fen.split(' ')[1], moves: () => legal(state),
      san(move) { assert.ok(legal(state).includes(move)); return spec[state.moves[move]].mate ? 'Q#' : 'Quiet'; },
      push(move) { if (!legal(state).includes(move)) return false; state = spec[state.moves[move]]; return true; },
      outcome: () => state.mate ? { result: '1-0', reason: 'checkmate' }
        : state.draw || state.clock >= 100 ? { result: '1/2-1/2', reason: 'draw' } : null,
      dispose() { if (!disposed) { disposed = true; live--; } },
    };
  } };
  return { rules, spec, initialFen: spec[root].fen, get live() { return live; } };
}
function branchFixture({ allAmbiguous = false, secondUnique = false, refutation = false, rootAmbiguous = false } = {}) {
  return graphRules({
    root: { turn: 'w', moves: { a1a2: 'defend', a1b1: rootAmbiguous ? 'defend' : 'draw' } },
    defend: { turn: 'b', moves: { h8g8: 'good', h8h7: refutation ? 'draw' : 'other' } },
    good: { turn: 'w', moves: { a2a3: 'mate', a2b2: allAmbiguous ? 'mate' : 'draw' } },
    other: { turn: 'w', moves: { a2a3: 'mate', a2b2: secondUnique ? 'draw' : 'mate' } },
    draw: { turn: 'b', draw: true }, mate: { turn: 'b', mate: true },
  });
}
function assertCertificate(fixture, tree, stateId = 'root') {
  const state = fixture.spec[stateId];
  assert.equal(state.turn, 'w'); assert.ok(tree); assert.ok(Object.hasOwn(state.moves, tree.move));
  const after = fixture.spec[state.moves[tree.move]];
  if (after.mate) { assert.deepEqual(tree.replies, []); return; }
  assert.ok(!after.draw); assert.equal(after.turn, 'b');
  assert.deepEqual(tree.replies.map(row => row.move).sort(), Object.keys(after.moves).sort(), 'every legal defense is certified');
  for (const reply of tree.replies) assertCertificate(fixture, reply.next, after.moves[reply.move]);
}
function assertDisplay(fixture, result) {
  let state = fixture.spec.root, tree = result.solution;
  for (let index = 0; index < result.displayLine.length; index++) {
    const move = result.displayLine[index]; assert.ok(Object.hasOwn(state.moves, move));
    if (index % 2 === 0) assert.equal(move, tree.move);
    else { const reply = tree.replies.find(row => row.move === move); assert.ok(reply); tree = reply.next; }
    state = fixture.spec[state.moves[move]];
  }
  assert.equal(state.mate, true);
  assert.equal(result.displayLine.length, result.moves * 2 - 1);
}
const options = fixture => ({ rules: fixture.rules, initialFen: fixture.initialFen, solverColor: 'w', minMoves: 2, maxMoves: 2,
  nodeLimit: 100000, timeLimitMs: 0 });

test('a unique full-length displayed line is accepted while unplayed defenses retain all winning certificates', async () => {
  const fixture = branchFixture(), request = { ...options(fixture), pv: ['a1a2', 'h8h7', 'a2b2'] };
  const old = await proveMateOptimized(request); assert.equal(old.status, 'ambiguous'); assert.equal(old.ambiguity.ply, 2);
  const result = await proveMateLine(request);
  assert.equal(result.status, 'proved'); assert.equal(result.method, METHOD); assert.equal(result.uniquenessPolicy, UNIQUENESS_POLICY);
  assert.equal(result.allLegalDefenses, true); assert.equal(result.moves, 2);
  assert.deepEqual(result.displayLine, ['a1a2', 'h8g8', 'a2a3'], 'an ambiguous hinted defense cannot become the displayed line');
  assertCertificate(fixture, result.solution); assertDisplay(fixture, result); assert.equal(fixture.live, 0);
});

test('multiple unique defensive lines remain allowed and defender hints only select among safe full-length lines', async () => {
  const fixture = branchFixture({ secondUnique: true });
  const result = await proveMateLine({ ...options(fixture), pv: ['a1a2', 'h8h7', 'a2a3'] });
  assert.equal(result.status, 'proved'); assert.equal(result.solution.replies.length, 2);
  assert.deepEqual(result.displayLine, ['a1a2', 'h8h7', 'a2a3']);
  assertCertificate(fixture, result.solution); assertDisplay(fixture, result); assert.equal(fixture.live, 0);
});

test('opening ambiguity, all ambiguous follow-ups and a real defensive escape remain rejected', async () => {
  for (const settings of [{ rootAmbiguous: true }, { allAmbiguous: true }, { refutation: true }]) {
    const fixture = branchFixture(settings), result = await proveMateLine(options(fixture));
    if (settings.refutation) assert.equal(result.status, 'no-forced-mate');
    else {
      assert.equal(result.status, 'ambiguous');
      assert.equal(result.reason, settings.rootAmbiguous ? 'ambiguous-opening' : 'no-unique-full-length-line');
      assert.equal(result.ambiguity.ply, settings.rootAmbiguous ? 0 : 2);
    }
    assert.equal(fixture.live, 0);
  }
});

test('shorter unique finishes cannot masquerade as the advertised longer puzzle', async () => {
  const fixture = graphRules({
    root: { turn: 'w', moves: { a1a2: 'firstDefense' } },
    firstDefense: { turn: 'b', moves: { h8g8: 'short', h8h7: 'longAmbiguous' } },
    short: { turn: 'w', moves: { a2a3: 'mate' } },
    longAmbiguous: { turn: 'w', moves: { a2a3: 'lastDefenseA', a2b2: 'lastDefenseB' } },
    lastDefenseA: { turn: 'b', moves: { h7g7: 'finish' } },
    lastDefenseB: { turn: 'b', moves: { h7g7: 'finish' } },
    finish: { turn: 'w', moves: { a3a4: 'mate' } },
    mate: { turn: 'b', mate: true },
  });
  const result = await proveMateLine({ ...options(fixture), minMoves: 3, maxMoves: 3 });
  assert.equal(result.status, 'ambiguous'); assert.equal(result.reason, 'no-unique-full-length-line');
  assert.ok(result.metrics.shortDisplayBranches > 0); assert.equal(fixture.live, 0);
});

test('unique quiet paths keep the correct displayed length through five solver moves and every defense', async () => {
  for (const length of [1, 2, 3, 4, 5]) {
    const spec = { mate: { turn: 'b', mate: true }, draw: { turn: 'b', draw: true } };
    for (let index = 0; index < length * 2 - 1; index++) {
      const next = index === length * 2 - 2 ? 'mate' : `n${index + 1}`;
      spec[index ? `n${index}` : 'root'] = { turn: index % 2 ? 'b' : 'w', moves: index % 2
        ? { h8h7: next, h8g8: next } : { a1a2: next, a1b1: 'draw' } };
    }
    const fixture = graphRules(spec), result = await proveMateLine({ ...options(fixture), minMoves: length, maxMoves: length });
    assert.equal(result.status, 'proved'); assert.equal(result.moves, length);
    assertCertificate(fixture, result.solution); assertDisplay(fixture, result); assert.equal(fixture.live, 0);
  }
});

test('history and halfmove draws still refute wins, while shorter wins retain their original classification', async () => {
  const fixture = branchFixture({ secondUnique: true });
  const tooShort = await proveMateLine({ ...options(fixture), minMoves: 3, maxMoves: 3 });
  assert.equal(tooShort.status, 'too-short');
  const drawn = graphRules({ root: { turn: 'w', moves: { a1a2: 'draw' } }, draw: { turn: 'b', clock: 100, moves: { h8h7: 'mate' } }, mate: { turn: 'w', mate: true } });
  assert.equal((await proveMateLine(options(drawn))).status, 'no-forced-mate');
  // Three prior arrivals at the same placement cannot be erased by FEN clones.
  const repeated = graphRules({ root: { turn: 'w', moves: { a1a2: 'back', a1b1: 'mate' } },
    back: { turn: 'b', moves: { h8h7: 'root' } }, mate: { turn: 'b', mate: true } });
  const result = await proveMateLine({ ...options(repeated), initialMoves: ['a1a2', 'h8h7', 'a1a2', 'h8h7'], minMoves: 1 });
  assert.equal(result.status, 'no-forced-mate');
  assert.equal(fixture.live + drawn.live + repeated.live, 0);
});

test('node caps and cancellation are unknown and always dispose every native facade', async () => {
  const fixture = branchFixture(), limited = await proveMateLine({ ...options(fixture), nodeLimit: 1 });
  assert.equal(limited.status, 'unproven'); assert.equal(limited.reason, 'proof-node-limit'); assert.equal(limited.phase, 'existence');
  const controller = new AbortController(); controller.abort();
  await assert.rejects(proveMateLine({ ...options(fixture), signal: controller.signal }), error => error.name === 'AbortError');
  assert.equal(fixture.live, 0);
});

test('shared limits cannot export a partial display audit or partial all-defense certificate', async () => {
  const fixture = branchFixture(), request = { ...options(fixture), maxCacheEntries: 0 };
  const completed = await proveMateLine(request); assert.equal(completed.status, 'proved');
  const phases = new Set();
  for (let nodeLimit = 1; nodeLimit < completed.nodes; nodeLimit++) {
    const result = await proveMateLine({ ...request, nodeLimit });
    assert.equal(result.status, 'unproven'); assert.equal(result.reason, 'proof-node-limit');
    assert.equal(result.solution, undefined); assert.equal(result.displayLine, undefined);
    phases.add(result.phase); assert.equal(fixture.live, 0);
  }
  assert.deepEqual([...phases].sort(), ['certificate', 'display-line', 'existence']);
  const originalNow = Date.now; let ticks = 0;
  try {
    Date.now = () => ++ticks;
    const timed = await proveMateLine({ ...request, timeLimitMs: 1 });
    assert.equal(timed.status, 'unproven'); assert.equal(timed.reason, 'proof-time-limit');
  } finally { Date.now = originalNow; }
  assert.equal(fixture.live, 0);
});

function chessRules() {
  return { createBoard(fen) {
    const game = new Chess(fen), request = move => ({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });
    return { fen: () => game.fen(), turn: () => game.turn(), moves: () => game.moves({ verbose: true }).map(move => move.lan),
      push(move) { try { return Boolean(game.move(request(move))); } catch { return false; } },
      san(move) { const made = game.move(request(move)); game.undo(); return made.san; },
      outcome: () => game.isCheckmate() ? { reason: 'checkmate', result: game.turn() === 'w' ? '0-1' : '1-0' }
        : game.isDraw() ? { reason: 'draw', result: '1/2-1/2' } : null, dispose() {},
    };
  } };
}

test('ordinary mate, promotion, en passant and castling produce legal full-length display lines', async () => {
  const rules = chessRules();
  for (const [initialFen, expected] of [
    ['7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1', 'g6g7'],
    ['7k/6pp/5KQ1/8/8/8/8/8 w - - 99 1', 'g6g7'],
    ['8/6Pk/5K2/8/8/4B3/8/6R1 w - - 0 1', 'g7g8q'],
    ['8/8/8/R1PpkPP1/8/B1P2K2/8/8 w - d6 0 1', 'c5d6'],
    ['4R3/8/8/8/8/5k1P/4N3/4K2R w K - 0 1', 'e1g1'],
  ]) {
    const result = await proveMateLine({ rules, initialFen, minMoves: 1, maxMoves: 1, timeLimitMs: 0 });
    assert.equal(result.status, 'proved'); assert.deepEqual(result.displayLine, [expected]);
    const board = rules.createBoard(initialFen); assert.ok(board.push(expected)); assert.equal(board.outcome().reason, 'checkmate'); board.dispose();
  }
});

test('the native Vanguard mate retains its exact move and policy metadata', async () => {
  const designs = require('../src/design-options'), library = designs.PLAYABLE_LIBRARIES.find(row => row.id === 'v19-level3-expanded');
  const profile = designs.getPlayableProfile(library.variant), rules = require('../src/gated-fen').canonicalGatedRules(await require('../dist/balance-rules.cjs').createMatchRules({ profile }));
  const type = profile.registry.allocations.find(row => row.id === 'rook.purple@10').letter.toUpperCase();
  const board = rules.createBoard(`6k1/${type}7/5K2/8/8/8/8/8 b - - 0 1`); let initialFen;
  try { assert.ok(board.push('g8h8')); initialFen = board.fen(); } finally { board.dispose(); }
  const result = await proveMateLine({ rules, initialFen, minMoves: 1, maxMoves: 1, nodeLimit: 50000, timeLimitMs: 0 });
  assert.equal(result.status, 'proved'); assert.deepEqual(result.displayLine, ['a7g7']); assert.equal(result.uniquenessPolicy, UNIQUENESS_POLICY);
});
