'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { scanLegalTactics, createTacticalScanner } = require('../scripts/puzzles/practical/tactical-scan');

const UNIQUE = '7k/8/5KQ1/8/8/8/8/8 w - - 0 1';
const EP = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
const uci = row => row.from + row.to + (row.promotion || '');
function balance(fen, color) {
  const values = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };
  const value = [...fen.split(' ')[0]].reduce((sum, piece) =>
    sum + (values[piece.toLowerCase()] || 0) * (piece === piece.toUpperCase() ? 1 : -1), 0);
  return color === 'w' ? value : -value;
}
function fixture({ undo = false, afterPush, alter } = {}) {
  const stats = { created: 0, disposed: 0, rootPushes: 0, undos: 0, rootFinalFen: null };
  const rules = { createBoard(fen) {
    const game = new Chess(fen), first = stats.created++ === 0;
    const board = {
      fen: () => game.fen(), turn: () => game.turn(), isCheck: () => game.isCheck(),
      moves: () => game.moves({ verbose: true }).map(uci),
      san: move => game.moves({ verbose: true }).find(row => uci(row) === move)?.san,
      push(move) {
        if (first) stats.rootPushes++;
        let made;
        try { made = game.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) }); }
        catch { return false; }
        afterPush?.(move); return Boolean(made);
      },
      outcome: () => game.isGameOver() ? { reason: game.isCheckmate() ? 'checkmate' : 'draw',
        result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
      dispose() { stats.disposed++; if (first) stats.rootFinalFen = game.fen(); }
    };
    if (undo) board.undo = () => { stats.undos++; return game.undo(); };
    alter?.(board, first);
    return board;
  } };
  return { rules, stats };
}
function finished(f, fen) {
  assert.equal(f.stats.created, f.stats.disposed, 'all scanner boards are disposed');
  assert.equal(f.stats.rootFinalFen, new Chess(fen).fen(), 'temporary moves restore the root');
}

test('all legal moves are inventoried; mate and quiet checks are identified without engine evidence', async () => {
  const f = fixture(), r = await scanLegalTactics({ rules: f.rules, fen: UNIQUE });
  assert.equal(r.complete, true); assert.equal(r.turn, 'w'); assert.equal(r.checked, false);
  assert.equal(r.terminal, null); assert.deepEqual(r.moves.map(row => row.move), r.legalMoves);
  assert.deepEqual(r.mateMoves, ['g6g7']); assert(r.checks.includes('g6g7'));
  const mate = r.moves.find(row => row.move === 'g6g7');
  assert.equal(mate.capture, false); assert.equal(mate.promotion, false);
  assert.equal(mate.check, true); assert.equal(mate.mate, true);
  assert.deepEqual(mate.terminal, { reason: 'checkmate', result: '1-0' });
  assert.equal(r.nodes, 1 + r.legalMoves.length); assert.equal(r.boardsCreated, f.stats.created);
  assert.equal(f.stats.rootPushes, 0); finished(f, UNIQUE);
});

test('en passant and promotion are classified from real move semantics and material perspective', async () => {
  for (const color of ['w', 'b']) {
    const f = fixture(), r = await scanLegalTactics({ rules: f.rules, fen: EP, solverColor: color, materialBalance: balance });
    const capture = r.moves.find(row => row.move === 'e5d6');
    assert.equal(capture.capture, true); assert.equal(capture.promotion, false);
    assert(r.captures.includes(capture.move)); assert.equal(capture.materialDelta, color === 'w' ? 100 : -100);
    assert.equal(capture.afterBalance, color === 'w' ? 100 : -100); finished(f, EP);
  }
  const fen = '7k/P7/8/8/8/8/8/7K w - - 0 1', f = fixture();
  const r = await scanLegalTactics({ rules: f.rules, fen, materialBalance: balance });
  assert.equal(r.promotions.length, 4);
  const queen = r.moves.find(row => row.move === 'a7a8q');
  assert.equal(queen.promotion, true); assert.equal(queen.capture, false);
  assert.equal(queen.materialDelta, 800); assert.equal(queen.check, true); finished(f, fen);
});

test('an in-check capture is distinguished from a quiet mating move', async () => {
  const fen = '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1', f = fixture();
  const r = await scanLegalTactics({ rules: f.rules, fen });
  assert.equal(r.checked, true);
  assert.deepEqual(r.mateMoves, ['g6g7']);
  const capture = r.moves.find(row => row.move === 'g6g7');
  assert.equal(capture.capture, true); assert.equal(capture.san, 'Qxg7#');
  finished(f, fen);
});

test('multiple immediate mates remain multiple, and terminal draws or stalemates never become mates', async () => {
  const fen = 'r7/1p1n1kpp/3BNp2/3B4/1p6/8/5PPP/r3R1K1 w - - 0 25', f = fixture();
  const r = await scanLegalTactics({ rules: f.rules, fen });
  assert.equal(r.complete, true); assert.deepEqual([...r.mateMoves].sort(), ['e6f4', 'e6f8']); finished(f, fen);
  for (const terminalFen of ['7k/8/8/8/8/8/8/K7 w - - 0 1', '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1']) {
    const t = fixture(), result = await scanLegalTactics({ rules: t.rules, fen: terminalFen });
    assert.equal(result.complete, true); assert(result.terminal);
    assert.deepEqual(result.mateMoves, []); assert.equal(result.moves.length, 0); finished(t, terminalFen);
  }
  const nonterminal = '7k/5K2/8/8/8/8/8/6Q1 w - - 0 1', s = fixture();
  const result = await scanLegalTactics({ rules: s.rules, fen: nonterminal });
  const stale = result.moves.filter(row => row.terminal?.result === '1/2-1/2');
  assert(stale.length > 0); assert(stale.every(row => !row.mate)); finished(s, nonterminal);
});

test('clone and make/undo modes produce identical tactical facts while undo restores and reuses one board', async () => {
  const a = fixture(), b = fixture({ undo: true });
  const x = await scanLegalTactics({ rules: a.rules, fen: UNIQUE, materialBalance: balance });
  const y = await scanLegalTactics({ rules: b.rules, fen: UNIQUE, materialBalance: balance });
  const facts = ({ boardsCreated, ...rest }) => rest;
  assert.deepEqual(facts(x), facts(y)); assert.equal(y.boardsCreated, 1);
  assert.equal(b.stats.rootPushes, y.legalMoves.length); assert.equal(b.stats.undos, y.legalMoves.length);
  assert(x.boardsCreated > y.boardsCreated); finished(a, UNIQUE); finished(b, UNIQUE);
});

test('caps and cancellation preserve incomplete status and restore boards on every exit', async () => {
  const capped = fixture({ undo: true }), r = await scanLegalTactics({ rules: capped.rules, fen: UNIQUE, nodeLimit: 1 });
  assert.equal(r.complete, false); assert.equal(r.reason, 'node-limit'); assert.equal(r.nodes, 1);
  assert.deepEqual(r.moves, []); finished(capped, UNIQUE);
  const already = new AbortController(); already.abort(); const untouched = fixture();
  await assert.rejects(scanLegalTactics({ rules: untouched.rules, fen: UNIQUE, signal: already.signal }), { name: 'AbortError' });
  assert.equal(untouched.stats.created, 0);
  const active = new AbortController(), mid = fixture({ undo: true, afterPush: () => active.abort() });
  await assert.rejects(scanLegalTactics({ rules: mid.rules, fen: UNIQUE, signal: active.signal }), { name: 'AbortError' });
  finished(mid, UNIQUE);
});

test('bad outcomes, rejected listed moves and failed undo cannot silently produce tactical claims', async () => {
  const rejected = fixture({ alter(board) { board.push = () => false; } });
  await assert.rejects(scanLegalTactics({ rules: rejected.rules, fen: UNIQUE }), /reject|illegal/i); finished(rejected, UNIQUE);
  const malformed = fixture({ alter(board) { const out = board.outcome; board.outcome = () => out() ? 'checkmate' : null; } });
  await assert.rejects(scanLegalTactics({ rules: malformed.rules, fen: UNIQUE }), /outcome/i); finished(malformed, UNIQUE);
  const brokenUndo = fixture({ undo: true, alter(board) { board.undo = () => {}; } });
  await assert.rejects(scanLegalTactics({ rules: brokenUndo.rules, fen: UNIQUE }), /restor|undo/i);
  assert.equal(brokenUndo.stats.created, brokenUndo.stats.disposed);
});

test('a fifth UCI gate letter is not mistaken for promotion', async () => {
  let made = 0, disposed = 0;
  const rules = { createBoard(fen) {
    let state = fen; made++;
    return { fen: () => state, turn: () => state === 'root' ? 'w' : 'b', isCheck: () => false,
      moves: () => state === 'root' ? ['b1c3a'] : [], san: () => 'Nc3/A',
      outcome: () => state === 'root' ? null : { reason: 'stalemate', result: '1/2-1/2' },
      push(move) { if (state !== 'root' || move !== 'b1c3a') return false; state = 'after'; return true; },
      dispose() { disposed++; } };
  } };
  const r = await scanLegalTactics({ rules, fen: 'root' });
  assert.equal(r.moves[0].promotion, false); assert.equal(r.moves[0].capture, false);
  assert.deepEqual(r.promotions, []); assert.equal(made, disposed);
});

test('bounded cache uses full FEN and material perspective and never returns mutable shared state', async () => {
  const f = fixture({ undo: true }), scanner = createTacticalScanner({ rules: f.rules, materialBalance: balance, maxCacheEntries: 1 });
  const first = await scanner.scan({ fen: EP, solverColor: 'w' });
  const cached = await scanner.scan({ fen: EP, solverColor: 'w' });
  assert.deepEqual(cached, first); assert.equal(scanner.stats.cacheHits, 1);
  assert.throws(() => cached.moves.push({})); assert.throws(() => { cached.moves[0].mate = true; });
  const before = scanner.stats.scans;
  const black = await scanner.scan({ fen: EP, solverColor: 'b' });
  assert.equal(black.moves.find(row => row.move === 'e5d6').materialDelta, -100);
  const clockFen = EP.replace(' 0 1', ' 1 1'); await scanner.scan({ fen: clockFen, solverColor: 'b' });
  assert.equal(scanner.stats.scans, before + 2); assert(scanner.stats.evictions >= 1);
  scanner.clear(); const scans = scanner.stats.scans; await scanner.scan({ fen: clockFen, solverColor: 'b' });
  assert.equal(scanner.stats.scans, scans + 1);
  assert.equal(f.stats.created, f.stats.disposed);
  await assert.rejects(scanner.scan({ fen: EP, solverColor: 'invalid' }));
});
