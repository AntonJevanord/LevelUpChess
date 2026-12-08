'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { analyzeRescue, analyzeRescueAsync, compareRescueMovement, validateRescueCertificate,
  validateRescueCertificateAsync, METHOD } = require('../src/puzzle-rescue');
const { createGatedRules } = require('../scripts/balance/grant-gating');
const { createOrdinaryRules } = require('../scripts/puzzles/variant-relevance');
const { getPlayableProfile } = require('../src/design-options');

let alive = 0;
const createGame = fen => new Chess(fen);
const request = uci => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
const rules = { createBoard(fen) {
  const game = new Chess(fen); alive++;
  return {
    fen: () => game.fen(), turn: () => game.turn(), moves: () => game.moves({ verbose: true }).map(move => move.lan),
    san(uci) { const move = game.move(request(uci)); game.undo(); return move.san; },
    push(uci) { try { return Boolean(game.move(request(uci))); } catch { return false; } },
    outcome() {
      if (game.isCheckmate()) return { result: game.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
      if (game.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
      if (game.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient-material' };
      if (game.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'threefold-repetition' };
      if (Number(game.fen().split(' ')[4]) >= 100) return { result: '1/2-1/2', reason: 'fifty-move-rule' };
      if (game.isDraw()) return { result: '1/2-1/2', reason: 'draw' };
      return null;
    },
    dispose() { alive--; },
  };
} };
test.afterEach(() => assert.equal(alive, 0, 'every native-style board is disposed'));

const EP = 'k7/8/8/8/3p4/8/4P3/7K w - - 0 1';
const RESCUE = '6R1/6pk/2f5/8/P2p2pP/3P2P1/1PPBB3/2K5[] w - - 1 40';
const VARIANT = 'levelup-gated-aa42fefbdca54126f693';

test('complete immediate enumeration catches en-passant without confusing its target square', async () => {
  const input = { fen: EP, square: 'e2' };
  const proof = analyzeRescue({ ...input, rules });
  assert.equal(proof.status, 'ambiguous');
  const twoStep = proof.branches.find(row => row.move === 'e2e4');
  assert.equal(twoStep.trackedSquare, 'e4');
  assert.equal(twoStep.safeFromImmediateCapture, false);
  assert(twoStep.captures.some(row => row.move === 'd4e3' && row.san === 'dxe3'));
  assert.equal(twoStep.captures.find(row => row.move === 'd4e3').attacker, 'p');
  assert.deepEqual(await analyzeRescueAsync({ ...input, variant: 'chess', createGame }), proof,
    'the browser driver and native-style driver produce identical certificates');
});

test('terminal solver alternatives and unsupported tracking withhold rather than create uniqueness', async () => {
  const mate = analyzeRescue({ rules, fen: '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1', square: 'g6' });
  assert.equal(mate.status, 'ineligible'); assert.equal(mate.reason, 'terminal-alternative');
  assert(mate.branches.some(row => row.outcomeAfterSolverMove?.reason === 'checkmate'));
  const promotion = analyzeRescue({ rules, fen: 'k7/4P3/8/8/8/8/8/7K w - - 0 1', square: 'e7' });
  assert.equal(promotion.status, 'ineligible'); assert.equal(promotion.reason, 'piece-transformation-or-castling');
  const castle = analyzeRescue({ rules, fen: 'k7/8/8/8/8/8/8/R3K2R w KQ - 0 1', square: 'h1' });
  assert.equal(castle.status, 'ineligible'); assert.equal(castle.reason, 'piece-transformation-or-castling');
  assert(castle.branches.find(row => row.move === 'e1g1').unsupportedTracking);
  const draw = analyzeRescue({ rules, fen: EP.replace('0 1', '99 1'), square: 'e2' });
  assert.equal(draw.status, 'ineligible'); assert.equal(draw.reason, 'terminal-alternative');
  assert(draw.branches.some(row => row.outcomeAfterSolverMove?.reason === 'fifty-move-rule'));
});

test('source history preserves repetition outcomes and rejects changed roots before enumeration', async () => {
  const fen = 'k7/8/8/8/8/8/4P3/7K w - - 0 1';
  const cycle = ['h1h2', 'a8a7', 'h2h1', 'a7a8'];
  const history = [...cycle, ...cycle], game = new Chess(fen);
  history.forEach(move => game.move(request(move)));
  const input = { initialFen: fen, initialMoves: history, fen: game.fen(), square: 'e2' };
  assert.equal(analyzeRescue({ ...input, rules }).reason, 'terminal-root');
  assert.deepEqual(await analyzeRescueAsync({ ...input, variant: 'chess', createGame }), analyzeRescue({ ...input, rules }));
  assert.throws(() => analyzeRescue({ ...input, fen, rules }), /differs from/);
  assert.throws(() => analyzeRescue({ rules, fen, square: 'e2', initialMoves: ['h1h2'] }), /initial position/);
  // The root itself is live, but one candidate solver move completes the
  // third occurrence. That alternative must also prevent a rescue export.
  const initialFen = 'k7/5p2/8/8/8/8/4P3/7K w - - 0 1';
  const beforeDraw = [...cycle, ...cycle.slice(0, 3)], blackRoot = new Chess(initialFen);
  beforeDraw.forEach(move => blackRoot.move(request(move)));
  const branchHistory = { rules, initialFen, initialMoves: beforeDraw, fen: blackRoot.fen(), square: 'f7' };
  const remembered = analyzeRescue(branchHistory);
  assert.equal(remembered.status, 'ineligible'); assert.equal(remembered.reason, 'terminal-alternative');
  assert.equal(remembered.branches.find(row => row.move === 'a7a8').outcomeAfterSolverMove.reason, 'threefold-repetition');
  assert.deepEqual(await analyzeRescueAsync({ ...branchHistory, variant: 'chess', createGame }), remembered);
});

test('caps, cancellation and malformed inputs never produce a proved goal', async () => {
  assert.equal(analyzeRescue({ rules, fen: EP, square: 'e2', nodeLimit: 1 }).status, 'unproven');
  assert.equal((await analyzeRescueAsync({ createGame, variant: 'chess', fen: EP, square: 'e2', nodeLimit: 1 })).status, 'unproven');
  const controller = new AbortController(); controller.abort();
  assert.throws(() => analyzeRescue({ rules, fen: EP, square: 'e2', signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(analyzeRescueAsync({ createGame, variant: 'chess', fen: EP, square: 'e2', signal: controller.signal }), { name: 'AbortError' });
  for (const edit of [{ square: 'a1' }, { square: 'h1' }, { solverColor: 'b' }, { nodeLimit: 0 }]) {
    assert.throws(() => analyzeRescue({ rules, fen: EP, square: 'e2', ...edit }));
  }
  assert.equal(compareRescueMovement({ status: 'unproven' }, { status: 'ambiguous', safeMoves: ['a1a2'] }).classification, 'unknown');
});

test('saving the tracked rook cannot become a puzzle answer when it permits immediate checkmate', async () => {
  // Rxa8 is the sole move preventing an immediate capture of Ra1, but it
  // ignores ...Qc2#. Capturing the rook is no substitute for saving the king.
  const fen = 'r7/7k/8/8/8/4n3/1P5q/RRKN4 w - - 0 1';
  const proof = analyzeRescue({ rules, fen, square: 'a1' });
  assert.deepEqual(proof.safeMoves, ['a1a8']);
  assert.equal(proof.status, 'ineligible'); assert.equal(proof.reason, 'immediate-opponent-mate-after-save');
  assert.deepEqual(proof.branches.find(row => row.move === 'a1a8').matingReplies, [{ move: 'h2c2', san: 'Qc2#' }]);
  assert.equal(proof.solution, undefined);
  assert.deepEqual(await analyzeRescueAsync({ createGame, variant: 'chess', fen, square: 'a1' }), proof);
});

test('a stationary enemy Pegasus makes exactly one rook save unique, and certificates replay independently', async () => {
  const profile = getPlayableProfile(VARIANT), native = await createGatedRules({ profile });
  const input = { rules: native, fen: RESCUE, square: 'g8' }, proof = analyzeRescue(input);
  assert.equal(proof.status, 'proved'); assert.equal(proof.method, METHOD);
  assert.deepEqual(proof.goal, { type: 'rescue', moves: 1, square: 'g8', scope: 'immediate-capture' });
  assert.deepEqual(proof.safeMoves, ['g8f8']); assert.deepEqual(proof.solution, { move: 'g8f8', replies: [] });
  assert.equal(proof.legalSolverMoves, 28); assert.equal(proof.replyMoves, 501);
  assert.equal(proof.branches.filter(row => row.captures.length).length, 27);
  const ordinaryRules = await createOrdinaryRules(profile), ordinary = analyzeRescue({ ...input, rules: ordinaryRules });
  assert.deepEqual(ordinary.safeMoves, ['g8a8', 'g8c8', 'g8e8', 'g8f8']);
  const relevance = compareRescueMovement(proof, ordinary);
  assert.equal(relevance.classification, 'ordinary'); assert.equal(relevance.uniquenessDependsOnVariant, true);
  assert.deepEqual(validateRescueCertificate(input, proof), proof);
  const changed = JSON.parse(JSON.stringify(proof)); changed.branches.find(row => row.move === 'g8a8').captures = [];
  assert.throws(() => validateRescueCertificate(input, changed), /does not match/);
  const facade = require('../dist/rules-node.cjs'); await facade.initVariantRules(VARIANT);
  const asynchronous = { fen: RESCUE, square: 'g8', variant: VARIANT, createGame: fen => new facade.VariantGame(fen, VARIANT) };
  assert.deepEqual(await analyzeRescueAsync(asynchronous), proof);
  assert.deepEqual(await validateRescueCertificateAsync(asynchronous, proof), proof);
  await assert.rejects(validateRescueCertificateAsync(asynchronous, changed), /does not match/);
});
