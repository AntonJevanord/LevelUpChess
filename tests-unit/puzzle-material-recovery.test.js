'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const material = require('../src/puzzle-data');
const replay = require('../scripts/puzzles/material-recovery-replay');
const { proveMaterialRecovery, METHOD, POLICY } = require('../scripts/puzzles/material-recovery-proof');
const { getPlayableProfile } = require('../src/design-options');
const native = require('../dist/rules-node.cjs');
const clone = value => JSON.parse(JSON.stringify(value));
const goal = (moves = 1, settlePlies = 4) => ({ type: 'material', moves, minimumGain: 200,
  valuePolicy: 'base-plus-level-v1', settlePlies, settlingPolicy: POLICY });
const FREE = '7k/q7/8/8/8/8/1P6/R6K w - - 0 1';
let live = 0, profile;
function chessBoard(fen) {
  const game = new Chess(fen); live++;
  return { fen: () => game.fen(), turn: () => game.turn(), isCheck: () => game.isCheck(),
    moves: () => material.legalUcis(game), san: uci => game.moves({ verbose: true }).find(row => material.uciOf(row) === uci)?.san,
    push(uci) { try { return Boolean(material.playUci(game, uci)); } catch { return false; } },
    outcome: () => game.isGameOver() ? { reason: game.isCheckmate() ? 'checkmate' : 'draw',
      result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
    dispose() { live--; } };
}
const chessRules = { createBoard: chessBoard };
const createChess = fen => new Chess(fen);
const createVariant = (fen, variant) => new native.VariantGame(fen, variant);
const play = (game, uci) => {
  const row = game.moves({ verbose: true }).find(record => material.uciOf(record) === uci);
  assert(row, `legal witness move ${uci}`); return game.move(row);
};
test.before(async () => {
  profile = getPlayableProfile('levelup-gated-aa42fefbdca54126f693');
  await native.initVariantRules(profile.variant);
});
test.afterEach(() => assert.equal(live, 0, 'every prover board is disposed'));

function puzzle(fen, proof, initialMoves = [], initialFen = fen) {
  return { variant: 'chess', initialFen, initialMoves, fen, solverColor: fen.split(' ')[1], goal: proof.goal, solution: proof.solution };
}
function leaf(game, baseline, color = 'w', selectedProfile) {
  return { fen: game.fen(), gain: material.materialBalance(game.fen(), color, selectedProfile) - baseline, kind: 'settled' };
}

test('ordinary material positive retains full-root scope and independently replays', async () => {
  const proof = await proveMaterialRecovery({ rules: chessRules, initialFen: FREE, moves: 1, nodeLimit: 10000, timeLimitMs: 0 });
  assert.equal(proof.status, 'proved'); assert.equal(proof.method, METHOD); assert.equal(proof.settlingPolicy, POLICY);
  assert.equal(proof.solution.move, 'a1a7'); assert.equal(proof.rootUniquenessAudited, true);
  const result = await replay.replayMaterialRecovery(puzzle(FREE, proof), { createGame: createChess, expectedGoal: goal() });
  assert.equal(result.moves, 1); assert(result.leaves > 0); assert.equal(result.settlingPolicy, POLICY);
});

test('prover finds a quiet queen save that the capture-only settling policy leaves unresolved', async () => {
  const fen = '7k/8/2n5/8/8/8/rP6/Q6K w - - 0 1';
  const question = { rules: chessRules, initialFen: fen, moves: 1,
    rootMoves: ['a1a2'], nodeLimit: 3000, timeLimitMs: 0 };
  const old = await require('../scripts/puzzles/material-bound-probe').proveMaterialBound(question);
  assert.equal(old.status, 'unproven');
  const proof = await proveMaterialRecovery(question);
  assert.equal(proof.status, 'proved'); assert(proof.metrics.recoveryMovesTried > 0);
  const result = await replay.replayMaterialRecovery(puzzle(fen, proof), { createGame: createChess, expectedGoal: goal() });
  assert(result.recoveries > 0, 'certificate contains an actual quiet save, not only a static probe');
  assert.equal(proof.rootUniquenessAudited, false);
});

test('multiple winning core moves stay ambiguous; a restricted strategy never claims root uniqueness', async () => {
  const fen = '7k/q1R5/8/8/8/8/1P6/R6K w - - 0 1';
  const full = await proveMaterialRecovery({ rules: chessRules, initialFen: fen, moves: 1, nodeLimit: 10000 });
  assert.equal(full.status, 'ambiguous');
  const fixed = await proveMaterialRecovery({ rules: chessRules, initialFen: fen, moves: 1, rootMoves: ['a1a7'], nodeLimit: 10000 });
  assert.equal(fixed.status, 'proved'); assert.equal(fixed.candidateOnly, true); assert.equal(fixed.rootUniquenessAudited, false);
  await replay.replayMaterialRecovery(puzzle(fen, fixed), { createGame: createChess, expectedGoal: goal() });
});

test('immediate recapture refutes the queen-for-rook illusion and caps remain unknown', async () => {
  const fen = 'r6k/8/8/8/8/8/rP6/Q6K w - - 0 1';
  const proof = await proveMaterialRecovery({ rules: chessRules, initialFen: fen, moves: 1, rootMoves: ['a1a2'], nodeLimit: 10000 });
  assert.notEqual(proof.status, 'proved');
  const limited = await proveMaterialRecovery({ rules: chessRules, initialFen: FREE, moves: 1, nodeLimit: 1 });
  assert.equal(limited.status, 'unproven'); assert.equal(limited.reason, 'proof-node-limit');
  const stopped = new AbortController(); stopped.abort();
  await assert.rejects(proveMaterialRecovery({ rules: chessRules, initialFen: FREE, signal: stopped.signal }), { name: 'AbortError' });
});

function quietEscapeWitness(escape) {
  // A local witness with the White king on h1, so the six subsequent king
  // replies have no further Pegasus checking defense. This is not the full
  // authored puzzle or a claim of uniqueness over its first moves.
  const initial = '8/1Q4p1/f6p/2p5/2k5/7P/r6P/7K[] w - - 0 1';
  const game = createVariant(initial, profile.variant), baseline = material.materialBalance(initial, 'w', profile);
  for (const uci of ['b7f7', 'c4d4', 'f7a2', 'a6b4']) play(game, uci);
  const keys = [replay.facadePositionKey(game)], certificate = { ...leaf(game, baseline, 'w', profile), kind: 'recovery', move: escape };
  play(game, escape);
  if (!game.isCheck()) certificate.next = leaf(game, baseline, 'w', profile);
  else {
    certificate.next = { ...leaf(game, baseline, 'w', profile), kind: 'defenses', replies: [] };
    for (const record of game.moves({ verbose: true })) {
      const uci = material.uciOf(record); play(game, uci);
      const next = { ...leaf(game, baseline, 'w', profile), kind: 'probe' };
      const probe = createVariant(material.passProbeFen(game.fen()), profile.variant);
      try { next.next = leaf(probe, baseline, 'w', profile); } finally { probe.dispose(); }
      certificate.next.replies.push({ move: uci, next }); game.undo();
    }
  }
  game.undo();
  return { game, baseline, keys, certificate };
}

test('non-capturing escapes including checks are accepted without requiring unique settling choices', async () => {
  for (const escape of ['a2f2', 'a2a3']) {
    const witness = quietEscapeWitness(escape);
    try {
      const result = await replay.inspectSettlement(witness.game, witness.certificate, { goal: goal(2), solverColor: 'w',
        baseline: witness.baseline, keys: witness.keys, profile, variant: profile.variant, createGame: createVariant });
      assert.equal(result.recoveries, 1); assert.equal(witness.certificate.gain, 500);
      if (escape === 'a2f2') assert.equal(witness.certificate.next.replies.length, 6);
    } finally { witness.game.dispose(); }
  }
});

test('recovery kind, remaining plies and every checking defense are independently checked', async () => {
  const witness = quietEscapeWitness('a2f2'), options = { goal: goal(2), solverColor: 'w', baseline: witness.baseline,
    keys: witness.keys, profile, variant: profile.variant, createGame: createVariant };
  try {
    const wrong = clone(witness.certificate); wrong.kind = 'choice';
    await assert.rejects(replay.inspectSettlement(witness.game, wrong, options), /kind differs/);
    const omitted = clone(witness.certificate); omitted.next.replies.pop();
    await assert.rejects(replay.inspectSettlement(witness.game, omitted, options), /omits or invents/);
    await assert.rejects(replay.inspectSettlement(witness.game, witness.certificate, { ...options, remaining: 0 }), /remaining plies/);
  } finally { witness.game.dispose(); }
});

test('a recovery allowing a non-capturing mate-in-one cannot be called settled', async () => {
  const initial = '8/8/8/5n2/5k2/8/r4q1P/R6K w - - 0 1', game = new Chess(initial);
  const baseline = material.materialBalance(initial, 'w');
  play(game, 'a1a2'); play(game, 'f5e3');
  const certificate = { ...leaf(game, baseline), kind: 'recovery', move: 'a2a3' };
  play(game, 'a2a3'); certificate.next = leaf(game, baseline);
  assert(replay.requiredDefenses(game).includes('f2g2')); play(game, 'f2g2'); assert(game.isCheckmate()); game.undo(); game.undo();
  await assert.rejects(replay.inspectSettlement(game, certificate, { goal: goal(), solverColor: 'w', baseline, createGame: createChess }), /terminal|end the game|checking defense/);
});

test('checking recovery is permitted after material has temporarily fallen below the target', async () => {
  const initial = '8/7k/8/3N4/6q1/8/1P6/K7 w - - 0 1', game = new Chess(initial);
  const baseline = material.materialBalance(initial, 'w'), certificate = { ...leaf(game, baseline), kind: 'recovery', move: 'd5f6' };
  play(game, 'd5f6'); certificate.next = { ...leaf(game, baseline), kind: 'defenses', replies: [] };
  for (const row of game.moves({ verbose: true })) {
    const uci = material.uciOf(row); play(game, uci);
    const next = { ...leaf(game, baseline), kind: 'choice', move: 'f6g4' };
    play(game, 'f6g4');
    function safeAudit(current, remaining) {
      if (current.turn() === 'w') {
        assert(!current.isCheck());
        const node = { ...leaf(current, baseline), kind: 'probe' }, probe = new Chess(material.passProbeFen(current.fen()));
        node.next = safeAudit(probe, remaining); return node;
      }
      const replies = current.moves({ verbose: true }).filter(record => current.isCheck() || record.captured || record.promotion || /[+#]$/.test(record.san));
      if (!replies.length) return leaf(current, baseline);
      assert(remaining > 0);
      const node = { ...leaf(current, baseline), kind: 'defenses', replies: [] };
      for (const record of replies) {
        const move = material.uciOf(record); play(current, move);
        node.replies.push({ move, next: safeAudit(current, remaining - 1) }); current.undo();
      }
      return node;
    }
    next.next = safeAudit(game, 5); game.undo();
    certificate.next.replies.push({ move: uci, next }); game.undo();
  }
  game.undo();
  assert.equal(certificate.gain, 0);
  const result = await replay.inspectSettlement(game, certificate, { goal: goal(1, 8), solverColor: 'w', baseline, createGame: createChess });
  assert.equal(result.recoveries, 1);
});

test('nonchecking immediate draw defenses cannot be omitted at a settled leaf', async () => {
  const game = new Chess('7k/8/8/8/8/8/1P6/R6K b - - 99 1'), baseline = 100;
  const certificate = leaf(game, baseline);
  await assert.rejects(replay.inspectSettlement(game, certificate, { goal: goal(), solverColor: 'w', baseline, createGame: createChess }), /end the game/);
});

test('full replay rejects easier goals, missing defenses, altered clocks and repeated source roots', async () => {
  const proof = await proveMaterialRecovery({ rules: chessRules, initialFen: FREE, moves: 1, nodeLimit: 10000 });
  const easier = puzzle(FREE, clone(proof)); easier.goal.minimumGain = 100;
  await assert.rejects(replay.replayMaterialRecovery(easier, { createGame: createChess, expectedGoal: goal() }), /requested question/);
  const missing = puzzle(FREE, clone(proof)); missing.solution.replies.pop();
  await assert.rejects(replay.replayMaterialRecovery(missing, { createGame: createChess }), /omits or invents|invalid core defenses/);
  const clock = puzzle(FREE, clone(proof)); clock.solution.replies[0].leaf.fen = clock.solution.replies[0].leaf.fen.replace(/ \d+ \d+$/, ' 88 99');
  await assert.rejects(replay.replayMaterialRecovery(clock, { createGame: createChess }), /leaf differs/);
  const cycle = ['a1a2', 'h8h7', 'a2a1', 'h7h8'];
  const cycled = new Chess(FREE); for (const move of [...cycle, ...cycle]) play(cycled, move);
  await assert.rejects(replay.replayMaterialRecovery(puzzle(cycled.fen(), proof, [...cycle, ...cycle], FREE), { createGame: createChess }), /mate or a draw/);
});

test('en-passant repetition keys retain only legal rights and castling rights remain part of the key', () => {
  const ep = new Chess('4k3/8/8/2KpP3/8/8/8/8 w - d6 0 1');
  assert(replay.facadePositionKey(ep).endsWith(' d6'));
  const pinned = new Chess('k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  assert(replay.facadePositionKey(pinned).endsWith(' -'));
  const castle = new Chess('r3k2r/8/8/8/8/8/1P6/R3K2R w KQkq - 0 1');
  assert(replay.facadePositionKey(castle).includes(' KQkq '));
});

test('non-capturing promotion is a tactical choice, not a quiet recovery', async () => {
  const initial = '7k/P6p/8/8/8/8/8/K7 w - - 0 1', game = new Chess(initial), baseline = material.materialBalance(initial, 'w') - 500;
  const certificate = { ...leaf(game, baseline), kind: 'choice', move: 'a7a8q' };
  play(game, 'a7a8q'); certificate.next = { ...leaf(game, baseline), kind: 'defenses', replies: [] };
  for (const row of game.moves({ verbose: true })) {
    const uci = material.uciOf(row); play(game, uci);
    const next = { ...leaf(game, baseline), kind: 'probe' }, probe = new Chess(material.passProbeFen(game.fen()));
    next.next = leaf(probe, baseline); certificate.next.replies.push({ move: uci, next }); game.undo();
  }
  game.undo();
  await replay.inspectSettlement(game, certificate, { goal: goal(), solverColor: 'w', baseline, createGame: createChess });
  const wrong = clone(certificate); wrong.kind = 'recovery';
  await assert.rejects(replay.inspectSettlement(game, wrong, { goal: goal(), solverColor: 'w', baseline, createGame: createChess }), /kind differs/);
});

test('source replay retains native gate suffixes instead of interpreting them as promotions', async () => {
  const initial = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR[A] w KQBCDFGkq - 0 1';
  const game = createVariant(initial, profile.variant);
  let fen;
  try {
    const made = play(game, 'b1c3a'); assert.equal(made.gate, 'a'); assert.equal(made.promotion, undefined);
    fen = game.fen(); assert(!replay.facadePositionKey(game).split(' ')[2].includes('B'));
    play(game, 'a7a6'); play(game, 'a2a3');
    const fake = { variant: profile.variant, initialFen: initial, initialMoves: ['b1c3a'], fen, solverColor: 'b', goal: goal(),
      solution: { move: 'a7a6', replies: [{ move: 'a2a3', leaf: { fen: game.fen(), gain: 200,
        settlement: { fen: game.fen(), gain: 200, kind: 'settled' } } }] } };
    await assert.rejects(replay.replayMaterialRecovery(fake, { createGame: createVariant, profile }), /omits or invents/);
  } finally { game.dispose(); }
});
