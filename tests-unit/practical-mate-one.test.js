'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { exactMateInOne } = require('../scripts/puzzles/practical-mate-one');
let created = 0, disposed = 0, rootPushes = 0;
function createBoard(fen) {
  const game = new Chess(fen), first = created++ === 0;
  return { fen: () => game.fen(), turn: () => game.turn(), isCheck: () => game.isCheck(),
    moves: () => game.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion || '')),
    push(uci) { if (first) rootPushes++; try { return !!game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return false; } },
    outcome: () => game.isGameOver() ? { reason: game.isCheckmate() ? 'checkmate' : 'draw',
      result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
    dispose() { disposed++; } };
}
const rules = { createBoard };
test.beforeEach(() => { created = 0; disposed = 0; rootPushes = 0; });
test.afterEach(() => { assert.equal(disposed, created); assert.equal(rootPushes, 0); });
const UNIQUE = '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1';

test('enumerates every legal root move and proves an immediate mate without an engine', async () => {
  const r = await exactMateInOne({ rules, fen: UNIQUE });
  assert.equal(r.status, 'unique-mate-in-one'); assert.equal(r.complete, true);
  assert.deepEqual(r.matingMoves, ['g6g7']);
  assert.equal(r.examinedMoves.length, r.legalMoveCount); assert.equal(r.nodes, r.legalMoveCount + 1);
});

test('captures, quiet mates and promotion alternatives are genuine distinct answers', async () => {
  const fixtures = [
    // Lichess 3XeWL: two quiet knight moves both deliver mate.
    ['r7/1p1n1kpp/3BNp2/3B4/1p6/8/5PPP/r3R1K1 w - - 0 25', ['e6f8', 'e6f4']],
    // Lichess lxM1A: bishop underpromotion and queen promotion both mate.
    ['2r2R2/3b2Pp/p2pk3/bp1Nr1P1/7P/1P6/KPq5/7R w - - 0 31', ['g7g8b', 'g7g8q']]
  ];
  for (const [fen, expected] of fixtures) {
    const r = await exactMateInOne({ rules, fen });
    assert.deepEqual([...r.matingMoves].sort(), expected.sort());
    assert.equal(r.status, 'ambiguous-mate-in-one'); assert.equal(r.complete, true);
  }
});

test('stalemate or a draw is not mistaken for checkmate', async () => {
  const r = await exactMateInOne({ rules, fen: '7k/5K2/8/8/8/8/8/6Q1 w - - 0 1' });
  const game = new Chess(r.rootFen), stalemates = [];
  for (const move of game.moves({ verbose: true })) { game.move(move); if (game.isStalemate()) stalemates.push(move.from + move.to); game.undo(); }
  assert(stalemates.length > 0); for (const move of stalemates) assert(!r.matingMoves.includes(move));
  await assert.rejects(exactMateInOne({ rules, fen: '7k/8/8/8/8/8/8/K7 w - - 0 1' }), /nonterminal/);
  await assert.rejects(exactMateInOne({ rules, fen: '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1' }), /nonterminal/);
  const initial = await exactMateInOne({ rules, fen: new Chess().fen() });
  assert.equal(initial.status, 'no-mate-in-one'); assert.equal(initial.complete, true);
  assert.deepEqual(initial.matingMoves, []);
});

test('a small cap stays inconclusive even after a mating move is found', async () => {
  const r = await exactMateInOne({ rules, fen: UNIQUE, nodeLimit: 2 });
  assert.equal(r.status, 'inconclusive'); assert.equal(r.complete, false); assert.equal(r.reason, 'node-limit');
});

test('aborts promptly, rejects history/side mismatches, and does not modify its root', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(exactMateInOne({ rules, fen: UNIQUE, signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(exactMateInOne({ rules, fen: UNIQUE, initialMoves: [] }), /fresh root/);
  await assert.rejects(exactMateInOne({ rules, fen: UNIQUE, solverColor: 'b' }), /nonterminal/);
  const active = new AbortController();
  const interrupting = { createBoard(fen) { const b = createBoard(fen), push = b.push;
    b.push = move => { const result = push(move); active.abort(); return result; }; return b; } };
  await assert.rejects(exactMateInOne({ rules: interrupting, fen: UNIQUE, signal: active.signal }), { name: 'AbortError' });
});

test('a rejected legal move or inconsistent winner cannot produce a positive result', async () => {
  const rejected = { createBoard(fen) { const b = createBoard(fen); b.push = () => false; return b; } };
  await assert.rejects(exactMateInOne({ rules: rejected, fen: UNIQUE }), /rejected/);
  const wrongWinner = { createBoard(fen) { const b = createBoard(fen), out = b.outcome; b.outcome = () => { const o = out(); return o?.reason === 'checkmate' ? { ...o, result: '0-1' } : o; }; return b; } };
  await assert.rejects(exactMateInOne({ rules: wrongWinner, fen: UNIQUE }), /Inconsistent/);
});

test('string-only or malformed outcomes require an explicit rules adapter', async () => {
  for (const invalid of ['checkmate', { reason: 'checkmate' }, { reason: 'checkmate', result: 'win' }]) {
    const incompatible = { createBoard(fen) { const b = createBoard(fen), out = b.outcome;
      b.outcome = () => out() ? invalid : null; return b; } };
    await assert.rejects(exactMateInOne({ rules: incompatible, fen: UNIQUE }), /Unsupported outcome/);
  }
  const contradictory = { createBoard(fen) { const b = createBoard(fen), out = b.outcome;
    b.outcome = () => out()?.reason === 'checkmate' ? { reason: 'draw', result: '1/2-1/2' } : out(); return b; } };
  await assert.rejects(exactMateInOne({ rules: contradictory, fen: UNIQUE }), /Inconsistent checked/);
});
