'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build } = require('esbuild');
const { Chess } = require('chess.js');
const { rulesBuildOptions } = require('../scripts/rules-build');
const { tryMatingFinisher } = require('../src/puzzle-finishers');
const data = require('../src/puzzle-data');
const fixtures = require('./fixtures/mating-finishers-pack.json');
let api, directory;

test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-finishers-'));
  const outfile = path.join(directory, 'session.cjs');
  await build({ ...rulesBuildOptions(), bundle: true, platform: 'node', format: 'cjs', outfile,
    stdin: { contents: "export * from './src/puzzle-session.js';", resolveDir: path.resolve(__dirname, '..'), loader: 'js' } });
  api = require(outfile);
});
test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

test('only a final mate node can accept an independently checked alternative', () => {
  const puzzle = fixtures.puzzles[0], board = new Chess(puzzle.fen), before = board.fen();
  const options = { game: board, solverColor: 'w', uci: 'e6f4', play: data.playUci };
  for (const [goal, node] of [
    [{ type: 'material' }, puzzle.solution],
    [{ type: 'rescue' }, puzzle.solution],
    [puzzle.goal, { ...puzzle.solution, replies: [{ move: 'a8a7' }] }],
  ]) {
    assert.equal(tryMatingFinisher({ ...options, goal, node }), null);
    assert.equal(board.fen(), before);
    assert.deepEqual(board.history(), []);
  }
  assert.equal(tryMatingFinisher({ ...options, goal: puzzle.goal, node: puzzle.solution, solverColor: 'b' }), null);
  assert.equal(board.fen(), before);
});

test('a legal nonmate attempt is undone without changing FEN or history', () => {
  const puzzle = fixtures.puzzles.find(p => p.id === 'lxM1A'), game = new Chess(puzzle.fen);
  const before = game.fen(), history = game.history();
  assert.equal(tryMatingFinisher({ game, node: puzzle.solution, goal: puzzle.goal, solverColor: puzzle.solverColor,
    uci: 'g7g8n', play: data.playUci }), null);
  assert.equal(game.fen(), before); assert.deepEqual(game.history(), history);
});

for (const [id, prefix, finisher] of [
  ['3XeWL', [], 'e6f4'],
  ['hT6RC', [], 'e4e5'],
  ['lxM1A', [], 'g7g8b'],
  ['x1P5P', ['d4e3'], 'g3f4'],
  ['Yj6XS', ['d6d1', 'd8d1'], 'd1f1'],
]) test(`${id}: accepts another exact mating finisher and records the actual move`, async () => {
  const session = await api.createPuzzleSession(fixtures, id);
  try {
    for (const move of prefix) {
      const response = session.tryMove(move);
      assert.equal(response.accepted, true); assert.equal(response.state.status, 'playing');
    }
    const canonicalHint = session.hint().hint, before = session.game.fen();
    const canonicalFinish = (() => {
      let node = session.puzzle.solution;
      for (const move of prefix) {
        assert.equal(node.move, move);
        const reply = [...node.replies].sort((a, b) => {
          const length = n => n ? 1 + Math.max(0, ...n.replies.map(r => length(r.next))) : 0;
          return length(b.next) - length(a.next) || a.move.localeCompare(b.move);
        })[0];
        node = reply.next;
      }
      return node.move;
    })();
    assert.notEqual(finisher, canonicalFinish);
    const expected = new Chess(before); const made = data.playUci(expected, finisher);
    assert.equal(expected.isCheckmate(), true);
    const result = session.tryMove(finisher);
    assert.equal(result.accepted, true); assert.equal(result.state.status, 'solved');
    assert.equal(result.state.solverMovesPlayed, prefix.length + 1);
    assert.equal(result.moves.length, 1); assert.equal(data.uciOf(result.moves[0]), finisher);
    assert.equal(result.state.solution.at(-1), made.san);
    assert.equal(result.state.hint, ''); assert.equal(session.game.isCheckmate(), true);
    assert.equal(session.game.fen(), expected.fen());
    assert.equal(session.tryMove(finisher).accepted, false);
    await session.retry();
    for (const move of prefix) assert.equal(session.tryMove(move).accepted, true);
    assert.equal(session.hint().hint, canonicalHint, 'hints retain the canonical recorded answer');
    const revealed = session.reveal();
    assert.equal(revealed.state.status, 'revealed'); assert.equal(session.game.isCheckmate(), true);
    assert.equal(data.uciOf(revealed.moves.at(-1)), canonicalFinish);
  } finally { session.dispose(); }
});

test('earlier legal alternatives stay rejected and failed final promotions are transactional', async () => {
  const session = await api.createPuzzleSession(fixtures, 'x1P5P');
  try {
    const before = session.game.fen(), history = session.game.history();
    const wrong = session.game.moves({ verbose: true }).find(m => data.uciOf(m) !== 'd4e3');
    assert.equal(session.tryMove(data.uciOf(wrong)).accepted, false);
    assert.equal(session.game.fen(), before); assert.deepEqual(session.game.history(), history);
    assert.equal(session.state().solverMovesPlayed, 0);
  } finally { session.dispose(); }
  const promotion = await api.createPuzzleSession(fixtures, 'lxM1A');
  try {
    const before = promotion.game.fen();
    assert.equal(promotion.tryMove({ from: 'g7', to: 'g8', promotion: 'n' }).accepted, false);
    assert.equal(promotion.game.fen(), before); assert.deepEqual(promotion.game.history(), []);
    assert.equal(promotion.state().status, 'playing');
    assert.equal(promotion.tryMove({ from: 'g7', to: 'g8', promotion: 'b' }).state.status, 'solved');
  } finally { promotion.dispose(); }
});

test('alternative mate checks use the archived variant rules facade as well as standard chess', async () => {
  const examples = require('../src/puzzle-examples.json'), variant = Object.keys(examples.profiles)[0];
  const puzzle = structuredClone(fixtures.puzzles[0]);
  puzzle.id = 'variant-alternative-finisher'; puzzle.variant = variant;
  const source = await api.puzzleGameFactory(puzzle.initialFen, variant);
  puzzle.initialFen = puzzle.fen = source.fen(); source.dispose?.();
  puzzle.pieces = await data.derivePuzzlePieces(puzzle, { createGame: api.puzzleGameFactory });
  const pack = { schemaVersion: 1, format: data.FORMAT, profiles: { [variant]: examples.profiles[variant] }, puzzles: [puzzle] };
  const session = await api.createPuzzleSession(pack, puzzle.id);
  try {
    const before = session.game.fen();
    assert.equal(session.tryMove('e6c7').accepted, false);
    assert.equal(session.game.fen(), before);
    assert.equal(session.tryMove('e6f4').state.status, 'solved');
    assert.equal(session.game.isCheckmate(), true);
    await session.retry(); assert.equal(session.game.fen(), before);
    assert.equal(session.tryMove('e6f8').state.status, 'solved');
  } finally { session.dispose(); }
});
