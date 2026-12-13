'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { verifyPracticalMaterial } = require('../scripts/puzzles/practical/material-screen');
let live = 0;
test.afterEach(() => assert.equal(live, 0, 'all tactical and material audit boards are disposed'));
function receipt(first, reply, second, a = 400, b = 0) {
  return { complete: true, rawLines: ['saved analysis evidence'], lines: [
    { multipv: 1, depth: 14, score: { type: 'cp', value: a }, pv: [first, ...(reply ? [reply] : [])] },
    ...(second ? [{ multipv: 2, depth: 14, score: { type: 'cp', value: b }, pv: [second] }] : [])
  ] };
}
function fixture({ multiple = false, recapture = 300, enemyMate = false, rootCapture = false, drawDefense = false } = {}) {
  const graph = {
    root: { turn: 'w', balance: 0, moves: { a1a2: rootCapture ? 'won' : 'def', a1a3: 'other' } },
    def: { turn: 'b', balance: 0, moves: { h8h7: enemyMate ? 'lost' : 'tail', h8g8: drawDefense ? 'draw' : 'tail' } },
    tail: { turn: 'w', balance: 0, moves: { a2a4: 'won', a2a5: multiple ? 'wonOther' : 'other' } },
    won: { turn: 'b', balance: 500, moves: { f2e3: 'recaptured', h7h6: 'safe' } },
    wonOther: { turn: 'b', balance: 400, moves: { h7h6: 'safeOther' } },
    recaptured: { turn: 'w', balance: recapture, moves: { g1h1: 'rest' } },
    safe: { turn: 'w', balance: 500, moves: { g1h1: 'rest' } },
    safeOther: { turn: 'w', balance: 400, moves: { g1h1: 'rest' } },
    other: { turn: 'b', balance: 0, moves: { h7h6: 'restWhite' } },
    rest: { turn: 'b', balance: 300, moves: { h6g6: 'restWhite' } },
    restWhite: { turn: 'w', balance: 0, moves: { h1g1: 'rest' } },
    lost: { turn: 'w', balance: 0, moves: {}, checked: true, outcome: { reason: 'checkmate', result: '0-1' } },
    draw: { turn: 'w', balance: 0, moves: {}, outcome: { reason: 'stalemate', result: '1/2-1/2' } }
  };
  const rules = { createBoard(fen) {
    assert(graph[fen]); let id = fen; live++;
    return { fen: () => id, turn: () => graph[id].turn,
      outcome: () => graph[id].outcome || null, isCheck: () => Boolean(graph[id].checked),
      moves: () => Object.keys(graph[id].moves),
      san(move) {
        if (graph[id].moves[move] === 'lost') return 'Qh7#';
        return id === 'tail' && (move === 'a2a4' || multiple && move === 'a2a5')
          || id === 'won' && move === 'f2e3' || rootCapture && id === 'root' && move === 'a1a2' ? 'Qxa4' : 'Qa4';
      },
      push(move) { const next = graph[id].moves[move]; if (!next) return false; id = next; return true; },
      dispose() { live--; } };
  } };
  const calls = [];
  const analyze = async q => {
    calls.push(q);
    if (q.fen === 'root') return receipt('a1a2', rootCapture ? 'f2e3' : 'h8h7', 'a1a3');
    if (q.fen === 'def') return receipt('h8h7', null, null);
    if (q.fen === 'tail') return receipt('a2a4', 'f2e3', 'a2a5');
    throw new Error('Unexpected engine query: ' + q.fen);
  };
  return { rules, analyze, calls, graph, materialBalance: (fen, color) => graph[fen].balance * (color === 'b' ? -1 : 1) };
}

test('a single bounded finishing capture skips the second solver search, while the root still uses the engine', async () => {
  const f = fixture();
  const r = await verifyPracticalMaterial({ ...f, fen: 'root', maxSolverMoves: 2 });
  assert.equal(r.status, 'capture-supported'); assert.equal(r.captureFinishes, 1);
  assert.deepEqual(r.line, ['a1a2', 'h8h7', 'a2a4']); assert.equal(r.gain, 300);
  assert.equal(r.totals.engineSearches, 1); assert.deepEqual(f.calls.map(q => q.fen), ['root']);
  assert.equal(r.answerUniqueness, 'not-proved'); assert.match(r.finishAnswerPolicy, /quiet winning alternatives/);
  assert(r.preflightStats.cacheHits > 0);
  assert(r.preflights.find(scan => scan.role === 'solver-engine').legalMoves.includes('a1a2'));
  const direct = fixture({ rootCapture: true });
  const rootResult = await verifyPracticalMaterial({ ...direct, fen: 'root', maxSolverMoves: 1 });
  assert.equal(rootResult.status, 'engine-supported'); assert.equal(direct.calls.length, 1);
});

test('multiple adequate captures are reported without a unique capture shortcut', async () => {
  const f = fixture({ multiple: true });
  const r = await verifyPracticalMaterial({ ...f, fen: 'root', maxSolverMoves: 2 });
  assert.equal(r.status, 'engine-supported'); assert.equal(r.captureFinishes, 0);
  assert.deepEqual(f.calls.map(q => q.fen), ['root', 'tail']);
  assert.deepEqual(r.captureCandidates[0].adequate.sort(), ['a2a4', 'a2a5']);
  assert.equal(r.answerUniqueness, 'not-proved');
});

test('a recapture below the target is withheld rather than counted as a stable win', async () => {
  const f = fixture({ recapture: 100 });
  const r = await verifyPracticalMaterial({ ...f, fen: 'root', maxSolverMoves: 2 });
  assert.equal(r.status, 'unverified'); assert.equal(r.captureFinishes, 0);
  assert(r.trace.some(row => row.role === 'audit' && row.worstCaptureGain === 100));
});

test('quiet mating replies and immediate draw defenses stop a sampled line before export support', async () => {
  const f = fixture({ enemyMate: true });
  const lost = await verifyPracticalMaterial({ ...f, fen: 'root' });
  assert.equal(lost.reason, 'defender-immediate-mate'); assert.deepEqual(lost.matingReplies, ['h8h7']);
  assert.equal(f.calls.length, 1);
  const draw = fixture({ drawDefense: true });
  const drawn = await verifyPracticalMaterial({ ...draw, fen: 'root' });
  assert.equal(drawn.reason, 'defender-immediate-draw'); assert.equal(draw.calls.length, 1);
});

test('defender re-searches also receive full legal inventories before analysis', async () => {
  const f = fixture();
  const r = await verifyPracticalMaterial({ ...f, fen: 'root', maxSolverMoves: 2, defenderMode: 'research' });
  assert.equal(r.status, 'capture-supported');
  assert.deepEqual(f.calls.map(q => [q.fen, q.multipv, q.legalMoveCount]), [['root', 2, 2], ['def', 1, 2]]);
  assert(r.preflights.some(scan => scan.role === 'defender-engine' && scan.complete));
});

test('raw mate-valued or bounded analysis is retained instead of being relabeled a material proof', async () => {
  const f = fixture(), raw = receipt('a1a2', 'h8h7', 'a1a3'); raw.lines[0].score = { type: 'mate', value: 2 };
  const routed = await verifyPracticalMaterial({ ...f, fen: 'root', analyze: async () => raw });
  assert.equal(routed.reason, 'mate-valued-engine-lines'); assert.equal(routed.routing, 'mate-analysis');
  assert.deepEqual(routed.searches[0].receipt, raw);
  const bounded = receipt('a1a2', 'h8h7', 'a1a3'); bounded.lines[0].score.bound = true;
  const withheld = await verifyPracticalMaterial({ ...f, fen: 'root', analyze: async () => bounded });
  assert.equal(withheld.reason, 'bounded-engine-score'); assert.deepEqual(withheld.searches[0].receipt, bounded);
});

function chessRules() {
  const uci = row => row.from + row.to + (row.promotion || '');
  return { createBoard(fen) {
    const g = new Chess(fen); live++;
    return { fen: () => g.fen(), turn: () => g.turn(), isCheck: () => g.isCheck(),
      moves: () => g.moves({ verbose: true }).map(uci), san: move => g.moves({ verbose: true }).find(row => uci(row) === move)?.san,
      push(move) { try { return Boolean(g.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] })); } catch { return false; } },
      undo: () => g.undo(), outcome: () => g.isGameOver() ? { reason: g.isCheckmate() ? 'checkmate' : 'draw',
        result: g.isCheckmate() ? g.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
      dispose() { live--; } };
  } };
}
const values = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };
function balance(fen, color) {
  return [...fen.split(' ')[0]].reduce((n, letter) => n + (values[letter.toLowerCase()] || 0)
    * (letter === letter.toUpperCase() ? 1 : -1), 0) * (color === 'w' ? 1 : -1);
}
test('a real immediate mate routes without an engine and Black captures retain the correct material perspective', async () => {
  const rules = chessRules(); let calls = 0;
  const mate = await verifyPracticalMaterial({ rules, fen: '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1', materialBalance: balance,
    analyze: async () => { calls++; throw new Error('No engine expected'); } });
  assert.equal(mate.status, 'route-to-mate'); assert.equal(calls, 0);
  const black = await verifyPracticalMaterial({ rules, fen: 'r6k/8/8/8/8/8/QP6/7K b - - 0 1', materialBalance: balance,
    analyze: async () => { calls++; return receipt('a8a2', null, 'a8b8'); }, maxSolverMoves: 1 });
  assert.equal(black.status, 'engine-supported'); assert.equal(black.solverColor, 'b'); assert.equal(black.gain, 900);
});

test('scan and capture caps remain unresolved, and abort/history mismatches cannot masquerade as candidates', async () => {
  const f = fixture();
  const scan = await verifyPracticalMaterial({ ...f, fen: 'root', preflightNodeLimit: 2 });
  assert.equal(scan.reason, 'incomplete-tactical-preflight'); assert.equal(f.calls.length, 0);
  const cap = await verifyPracticalMaterial({ ...fixture(), fen: 'root', captureNodeLimit: 1, maxSolverMoves: 2 });
  assert.equal(cap.status, 'unverified'); assert.equal(cap.totals.captureBudgetReached, true);
  const stopped = new AbortController(); stopped.abort();
  await assert.rejects(verifyPracticalMaterial({ ...f, fen: 'root', signal: stopped.signal }), { name: 'AbortError' });
  await assert.rejects(verifyPracticalMaterial({ ...f, fen: 'root', initialMoves: [] }), /fresh root/);
  await assert.rejects(verifyPracticalMaterial({ ...f, fen: 'root', solverColor: 'b' }), /solver turn/);
  const active = new AbortController();
  await assert.rejects(verifyPracticalMaterial({ ...f, fen: 'root', signal: active.signal,
    analyze: async () => { active.abort(); return receipt('a1a2', 'h8h7', 'a1a3'); } }), { name: 'AbortError' });
});
