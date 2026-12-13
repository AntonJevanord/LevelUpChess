'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { traceMate, screenMate } = require('../scripts/puzzles/practical/mate-screen');
const { createTacticalScanner } = require('../scripts/puzzles/practical/tactical-scan');
let live = 0;
function chessBoard(fen) {
  const g = new Chess(fen); live++;
  const uci = m => m.from + m.to + (m.promotion || '');
  return { fen: () => g.fen(), turn: () => g.turn(), isCheck: () => g.isCheck(),
    moves: () => g.moves({ verbose: true }).map(uci), san: move => g.moves({ verbose: true }).find(row => uci(row) === move)?.san,
    push(move) { try { return Boolean(g.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] })); } catch { return false; } },
    undo: () => g.undo(), outcome: () => g.isGameOver() ? { reason: g.isCheckmate() ? 'checkmate' : 'draw',
      result: g.isCheckmate() ? g.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
    dispose() { live--; } };
}
const chessRules = { createBoard: chessBoard };
const UNIQUE = '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1';
test.afterEach(() => assert.equal(live, 0, 'every follower and scanner board is disposed'));

function fixture({ three = false, tailAmbiguous = false, defenderMate = false, defenderDraw = false } = {}) {
  const graph = {
    root: { turn: 'w', moves: { a1a2: 'd1', a1a3: 'draw' } },
    d1: { turn: 'b', moves: { h8h7: defenderMate ? 'loss' : 's2', h8g8: defenderDraw ? 'drawWhite' : 's2' } },
    s2: { turn: 'w', moves: { a2a4: three ? 'd2' : 'mate', a2a5: tailAmbiguous ? 'mate' : 'draw' } },
    d2: { turn: 'b', moves: { h7h6: 's3', h7g7: 's3' } },
    s3: { turn: 'w', moves: { a4a8: 'mate', a4a5: 'draw' } },
    mate: { turn: 'b', moves: {}, outcome: { reason: 'checkmate', result: '1-0' }, checked: true },
    loss: { turn: 'w', moves: {}, outcome: { reason: 'checkmate', result: '0-1' }, checked: true },
    draw: { turn: 'b', moves: {}, outcome: { reason: 'stalemate', result: '1/2-1/2' } },
    drawWhite: { turn: 'w', moves: {}, outcome: { reason: 'stalemate', result: '1/2-1/2' } }
  };
  const rules = { createBoard(fen) {
    let id = fen; assert(graph[id]); live++;
    return { fen: () => id, turn: () => graph[id].turn, isCheck: () => Boolean(graph[id].checked),
      moves: () => Object.keys(graph[id].moves), san: move => graph[id].moves[move] === 'mate' || graph[id].moves[move] === 'loss' ? 'Qh7#' : move,
      outcome: () => graph[id].outcome || null,
      push(move) { const next = graph[id].moves[move]; if (!next) return false; id = next; return true; }, dispose() { live--; } };
  } };
  return { rules, graph };
}
function receipt(first, reply, mate, second = 'a1a3') {
  return { complete: true, rawLines: ['retained raw engine receipt'], lines: [
    { multipv: 1, depth: 14, score: { type: 'mate', value: mate }, pv: [first, ...(reply ? [reply] : [])] },
    { multipv: 2, depth: 14, score: { type: 'cp', value: 0 }, pv: [second] }
  ] };
}

test('all legal mate-one moves resolve unique and ambiguous roots without an engine', async () => {
  const forbidden = async () => { throw new Error('No engine needed for an immediate mate.'); };
  const exact = await traceMate({ rules: chessRules, fen: UNIQUE, analyze: forbidden, lichessSolution: ['g6g7'] });
  assert.equal(exact.status, 'unique-mate-line-candidate'); assert.equal(exact.rootImmediateMateExact, true);
  assert.equal(exact.engineSearches, 0); assert.equal(exact.exactMateFinishes, 1);
  assert.equal(exact.sameFullLine, true); assert.deepEqual(exact.played, ['g6g7']);
  assert.equal(exact.tacticalStats.scans, 1);
  const ambiguous = await traceMate({ rules: chessRules, fen: 'r7/1p1n1kpp/3BNp2/3B4/1p6/8/5PPP/r3R1K1 w - - 0 25', analyze: forbidden });
  assert.equal(ambiguous.status, 'ambiguous-first-move'); assert.equal(ambiguous.verifiedMate, true);
  assert.equal(ambiguous.engineSearches, 0); assert.equal(ambiguous.preflights[0].mateMoves.length, 2);
});

test('mate-in-two searches only its first turn and resolves its last turn exactly', async () => {
  const { rules } = fixture(), seen = [], scanner = createTacticalScanner({ rules });
  const observed = { stats: scanner.stats, async scan(args) { const r = await scanner.scan(args); seen.push('scan:' + args.fen); return r; } };
  const result = await traceMate({ rules, scanner: observed, fen: 'root', lichessSolution: ['a1a2', 'h8h7', 'a2a4'],
    analyze: async request => { seen.push('engine:' + request.fen); assert.equal(request.legalMoveCount, 2); return receipt('a1a2', 'h8h7', 2); } });
  assert.deepEqual(seen, ['scan:root', 'engine:root', 'scan:d1', 'scan:s2']);
  assert.equal(result.status, 'unique-mate-line-candidate'); assert.equal(result.engineSearches, 1);
  assert.equal(result.mateMoves, 2); assert.equal(result.rootMateDistance, 2); assert.equal(result.actualSolverMoves, 2);
  assert.equal(result.exactMateFinishes, 1); assert.equal(result.sameFullLine, true);
  assert.equal(result.steps[1].source, 'all-legal-mate-one');
});

test('a three-move line searches its longer turns but not its exact final mate', async () => {
  const { rules } = fixture({ three: true }), calls = [];
  const result = await traceMate({ rules, fen: 'root', analyze: async q => {
    calls.push(q.fen); return q.fen === 'root' ? receipt('a1a2', 'h8h7', 3) : receipt('a2a4', 'h7h6', 2, 'a2a5');
  } });
  assert.deepEqual(calls, ['root', 's2']); assert.equal(result.status, 'unique-mate-line-candidate');
  assert.equal(result.mateMoves, 3); assert.equal(result.exactMateFinishes, 1);
});

test('the root mate bound cannot drift from mate in two into a three-move line', async () => {
  const { rules } = fixture({ three: true }); let calls = 0;
  const r = await traceMate({ rules, fen: 'root', analyze: async () => { calls++; return receipt('a1a2', 'h8h7', 2); } });
  assert.equal(r.status, 'inconclusive'); assert.equal(r.failure, 'mate-distance-exceeded');
  assert.equal(r.verifiedMate, false); assert.equal(calls, 1);
});

test('a shorter displayed defense records the actual length separately from the root score', async () => {
  const { rules } = fixture();
  const r = await traceMate({ rules, fen: 'root', analyze: async () => receipt('a1a2', 'h8h7', 3) });
  assert.equal(r.status, 'unique-mate-line-candidate'); assert.equal(r.rootMateDistance, 3);
  assert.equal(r.actualSolverMoves, 2); assert.equal(r.mateMoves, 2);
});

test('a tail with two immediate mates is marked nonunique without another search', async () => {
  const { rules } = fixture({ tailAmbiguous: true });
  const r = await traceMate({ rules, fen: 'root', analyze: async () => receipt('a1a2', 'h8h7', 2) });
  assert.equal(r.status, 'nonunique-continuation'); assert.equal(r.verifiedMate, true); assert.equal(r.uniqueEveryStep, false);
  assert.equal(r.engineSearches, 1);
});

test('defender searches receive a completed preflight and immediate enemy mates stop the line', async () => {
  const { rules } = fixture(), calls = [];
  const r = await traceMate({ rules, fen: 'root', analyze: async q => {
    calls.push([q.fen, q.multipv, q.legalMoveCount]);
    return q.fen === 'root' ? receipt('a1a2', null, 2) : { complete: true,
      lines: [{ multipv: 1, depth: 14, score: { type: 'mate', value: -1 }, pv: ['h8h7'] }] };
  } });
  assert.equal(r.status, 'unique-mate-line-candidate'); assert.deepEqual(calls, [['root', 2, 2], ['d1', 1, 2]]);
  const lost = fixture({ defenderMate: true }); let searches = 0;
  const fail = await traceMate({ rules: lost.rules, fen: 'root', analyze: async () => { searches++; return receipt('a1a2', 'h8g8', 2); } });
  assert.equal(fail.status, 'inconclusive'); assert.equal(fail.failure, 'defender-has-immediate-mate'); assert.equal(searches, 1);
});

test('raw incomplete pairs are preserved with a specific diagnostic', async () => {
  const { rules } = fixture(), raw = { complete: true, rawLines: ['bounded incomplete info'],
    lines: [{ multipv: 1, depth: 14, score: { type: 'mate', value: 2 }, pv: ['a1a2'] }] };
  const r = await traceMate({ rules, fen: 'root', analyze: async () => raw });
  assert.equal(r.status, 'inconclusive'); assert.equal(r.steps[0].diagnostic, 'missing-multipv-pair');
  assert.deepEqual(r.steps[0].search, raw);
});

test('an immediate drawing defense refutes the sampled mate line even when its PV chooses another reply', async () => {
  const { rules } = fixture({ defenderDraw: true }); let calls = 0;
  const result = await traceMate({ rules, fen: 'root', analyze: async () => {
    calls++; return receipt('a1a2', 'h8h7', 2);
  } });
  assert.equal(result.status, 'inconclusive'); assert.equal(result.failure, 'defender-has-immediate-draw');
  assert.deepEqual(result.steps[0].defenderDraws, ['h8g8']); assert.equal(calls, 1);
});

test('an illegal runner-up cannot establish a unique engine mate', async () => {
  const { rules } = fixture(), raw = receipt('a1a2', 'h8h7', 2, 'b1c3');
  const r = await traceMate({ rules, fen: 'root', analyze: async () => raw });
  assert.equal(r.status, 'inconclusive');
  assert.equal(r.steps[0].reason, 'illegal-engine-alternative-move');
  assert.deepEqual(r.steps[0].search, raw);
  assert.deepEqual(r.played, []);
});

test('an exact mate-one question with no immediate mate needs no engine search', async () => {
  const { rules } = fixture(); let calls = 0;
  const result = await screenMate({ rules, fen: 'root', exactMateMoves: 1,
    analyze: async () => { calls++; throw new Error('Exact legal scan already answers this goal'); } });
  assert.equal(result.status, 'no-mate'); assert.equal(result.reason, 'no-mate-in-one-within-limit');
  assert.equal(result.engineSearches, 0); assert.equal(calls, 0);
  await assert.rejects(screenMate({ rules, fen: 'root', maxMateMoves: 2, exactMateMoves: 3,
    analyze: async () => null }), /bounds/);
});

test('native Pegasus A jumps and real Seirawan gate suffixes use the same preflight', async () => {
  const { getPlayableProfile } = require('../src/design-options');
  const { createGatedRules } = require('../scripts/balance/grant-gating');
  const profile = getPlayableProfile('levelup-gated-aa42fefbdca54126f693');
  const native = await createGatedRules({ profile });
  const rules = { ...native, createBoard(fen) {
    const actual = native.createBoard(fen); live++;
    return { ...actual, dispose() { actual.dispose(); live--; } };
  } };
  const pegasus = await traceMate({ rules, fen: '7k/5K1p/5P2/8/4F3/8/8/7R[] w - - 0 1',
    analyze: async () => { throw new Error('The A-jump mate is resolved by legal moves'); } });
  assert.equal(pegasus.status, 'unique-mate-line-candidate');
  assert.deepEqual(pegasus.played, ['e4g6']); assert.equal(pegasus.engineSearches, 0);
  const scan = await createTacticalScanner({ rules }).scan({
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR[A] w KQBCDFGkq - 0 1'
  });
  const gate = scan.moves.find(row => row.move === 'b1c3a');
  assert(gate, 'the native legal inventory retains an optional gate');
  assert.equal(gate.capture, false); assert.equal(gate.promotion, false);
  assert.equal(scan.complete, true);
});

test('draws, incomplete scans, cancellation and side mismatches do not start unnecessary searches', async () => {
  let calls = 0; const analyze = async () => { calls++; throw new Error('No search expected'); };
  const draw = await screenMate({ rules: chessRules, fen: '7k/8/8/8/8/8/8/K7 w - - 0 1', analyze });
  assert.equal(draw.reason, 'terminal-root');
  const cap = await screenMate({ rules: chessRules, fen: UNIQUE, analyze, preflightNodeLimit: 2 });
  assert.equal(cap.status, 'inconclusive'); assert.equal(cap.reason, 'tactical-preflight-incomplete');
  await assert.rejects(screenMate({ rules: chessRules, fen: UNIQUE, solverColor: 'b', analyze }), /solver color/);
  const stopped = new AbortController(); stopped.abort();
  await assert.rejects(traceMate({ rules: chessRules, fen: UNIQUE, analyze, signal: stopped.signal }), { name: 'AbortError' });
  assert.equal(calls, 0);
  const { rules } = fixture(), active = new AbortController();
  await assert.rejects(traceMate({ rules, fen: 'root', signal: active.signal,
    analyze: async () => { active.abort(); return receipt('a1a2', 'h8h7', 2); } }), { name: 'AbortError' });
});
