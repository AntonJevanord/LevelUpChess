'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { buildPlan } = require('../scripts/puzzles/collection-plan');
const { createRules } = require('../scripts/puzzles/collection-run');
const { replayGame, main } = require('../scripts/examples/replay-puzzle-game');

async function pegasusGame() {
  const plan = buildPlan(), rules = await createRules(plan.profile);
  const board = rules.createBoard(rules.startingFen(plan.army, plan.army));
  try {
    const startFen = board.fen(), moves = [];
    const cycle = ['b1a3', 'b8a6', 'a3b1', 'a6b8'];
    while (!board.outcome()) {
      assert(moves.length < 20); const move = cycle[moves.length % cycle.length];
      assert(board.push(move)); moves.push(move);
    }
    return { id: 'fixture-key', context: { profile: plan.profile, rulesFactory: async () => rules },
      record: { id: 'pegasus-repetition', attempt: 1, status: 'completed', startFen, moves,
        openingMoves: moves.slice(0, 2), finalFen: board.fen(), ...board.outcome() } };
  } finally { board.dispose(); }
}

test('the example exposes every real Pegasus position with original history and terminal repetition', async () => {
  const game = await pegasusGame(), before = JSON.stringify(game.record), seen = [];
  const result = await replayGame(game, p => {
    seen.push({ ply: p.ply, history: p.initialMoves, after: p.afterForcedOpening, terminal: p.terminal, fen: p.board.fen() });
    assert.equal(p.profile, game.context.profile);
    if (p.nextMove) assert.equal(p.board.san(p.nextMove), p.nextSan);
    const probe = p.createProbe();
    try { assert.equal(probe.fen(), p.board.fen()); assert.deepEqual(probe.outcome(), p.terminal); }
    finally { probe.dispose(); }
  });
  assert.equal(result.positions, game.record.moves.length + 1);
  assert.equal(seen[0].fen, game.record.startFen); assert.deepEqual(seen[0].history, []);
  assert.equal(seen.at(-1).fen, game.record.finalFen);
  assert.equal(seen.at(-1).terminal.reason, 'threefold-repetition');
  assert.deepEqual(seen.at(-1).history, game.record.moves);
  assert.equal(seen[2].after, false); assert.equal(seen[3].after, true);
  assert.equal(JSON.stringify(game.record), before);
});

test('the example rejects changed source data and an experimental callback that leaves the board changed', async () => {
  const game = await pegasusGame();
  await assert.rejects(replayGame({ ...game, record: { ...game.record, finalFen: game.record.startFen } }, () => {}), /final position/);
  await assert.rejects(replayGame({ ...game, record: { ...game.record, moves: ['b1b4'] } }, () => {}), /opening prefix/);
  await assert.rejects(replayGame(game, p => { if (p.nextMove) p.board.push(p.nextMove); }), /use createProbe/);
});

test('the example entrypoint selects an exact game and checks its read-only source before and after replay', async () => {
  const game = await pegasusGame(), lines = []; let checks = 0;
  const source = { contexts: [{ ...game.context, records: [game.record], identity: { runId: 'fixture', stageKey: 'fixture' } }],
    verify() { checks++; } };
  const result = await main(['source-folder', game.record.id], { loadSources: () => source, log: line => lines.push(line) });
  assert.equal(result.gameId, game.record.id); assert.equal(checks, 2);
  assert.equal(lines.length, result.positions + 1);
  await assert.rejects(main(['source-folder', 'missing'], { loadSources: () => source, log() {} }), /No matching/);
});
