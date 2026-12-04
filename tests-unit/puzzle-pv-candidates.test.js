'use strict';

// These legal prefixes and scripted mate scores test nomination mechanics;
// the fixture scores are not claims that the opening positions force mate.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createGatedRules } = require('../scripts/balance/grant-gating');
const { positionKey } = require('../scripts/puzzles/mate-proof');
const { harvestPvCandidates, distributePvCandidates } = require('../scripts/puzzles/pv-candidates');
const profile = require('../src/playable-v19-gated-launch-profile.json');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
let rules, startFen;
test.before(async () => {
  rules = await createGatedRules({ profile });
  const army = { upgrades: { b1: 'knight.level3-nad@1' }, reserve: [] };
  startFen = rules.startingFen(army, army);
});
function fixture(initialMoves = ['e2e4', 'e7e5']) {
  const game = { id: 'frozen-game', context: { profile }, record: { id: 'source-game', startFen,
    moves: [...initialMoves, 'd2d3'] } };
  const board = rules.createBoard(startFen);
  try {
    for (const move of initialMoves) assert.ok(board.push(move));
    const parent = { id: sha(['parent', initialMoves]), fen: board.fen(), ply: initialMoves.length,
      solverColor: board.turn(), initialMoves: [...initialMoves] };
    return { game, parent, rules };
  } finally { board.dispose(); }
}
const pv = ['g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5'];

test('legal PV roots retain source plus analyzed history, mate-window bounds and deterministic IDs', () => {
  const input = fixture(), original = JSON.stringify([input.game.record, input.parent, pv]);
  const rows = harvestPvCandidates({ ...input, pv, score: { type: 'mate', value: 6 } });
  assert.equal(rows.length, 2); assert.deepEqual(rows.map(row => row.pvPrefix.length), [2, 4]);
  assert.deepEqual(rows.map(row => row.predictedMateMoves), [5, 4]);
  for (const row of rows) {
    assert.equal(row.kind, 'pv'); assert.equal(row.parentId, input.parent.id); assert.equal(row.sourcePly, 2);
    assert.equal(row.game, input.game); assert.equal(row.solverColor, 'w');
    assert.equal(row.ply, row.initialMoves.length);
    assert.deepEqual(row.initialMoves, [...input.parent.initialMoves, ...row.pvPrefix]);
    assert.equal(row.id, sha([input.parent.id, row.pvPrefix, row.fen]));
    const board = rules.createBoard(startFen);
    try {
      for (const move of row.initialMoves) assert.ok(board.push(move));
      assert.equal(row.fen, board.fen()); assert.equal(row.key, `${profile.hash}:${positionKey(board)}`);
    } finally { board.dispose(); }
  }
  assert.equal(JSON.stringify([input.game.record, input.parent, pv]), original);
  assert.deepEqual(harvestPvCandidates({ ...input, pv, score: { type: 'mate', value: 6 } }).map(row => row.id), rows.map(row => row.id));
  assert.equal(harvestPvCandidates({ ...input, pv, score: { type: 'mate', value: 6 }, maxPlies: 1 }).length, 0);
  assert.equal(harvestPvCandidates({ ...input, pv, score: { type: 'mate', value: 6 }, maxCandidates: 1 }).length, 1);
});

test('negative mate scores nominate the other side on its turn, and unknown scores nominate nothing', () => {
  const input = fixture();
  const rows = harvestPvCandidates({ ...input, pv, score: { type: 'mate', value: -5 } });
  assert.deepEqual(rows.map(row => row.pvPrefix.length), [1, 3]);
  assert.ok(rows.every(row => row.solverColor === 'b'));
  assert.deepEqual(rows.map(row => row.predictedMateMoves), [5, 4]);
  for (const score of [undefined, { type: 'cp', value: 500 }, { type: 'mate', value: 0 },
    { type: 'mate', value: 3, bound: 'lowerbound' }, { type: 'mate', value: NaN }]) {
    assert.deepEqual(harvestPvCandidates({ ...input, pv, score }), []);
  }
});

test('castling, en-passant targets and clocks survive the analyzed continuation', () => {
  const input = fixture(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6']);
  const rows = harvestPvCandidates({ ...input, pv: ['e1g1', 'f8c5', 'd2d4', 'e5d4'], score: { type: 'mate', value: -3 } });
  assert.deepEqual(rows.map(row => row.pvPrefix.length), [1, 3]);
  assert.ok(!rows[0].fen.split(' ')[2].includes('K'));
  assert.ok(!rows[0].fen.split(' ')[2].includes('Q'));
  assert.equal(rows[1].fen.split(' ')[3], 'd3');
  assert.equal(rows[1].fen.split(' ')[4], '0');
  const board = rules.createBoard(rows[1].fen);
  try { assert.ok(board.moves().includes('e5d4')); } finally { board.dispose(); }
});

test('stale suffixes, repeated positions, forged roots and histories do not become derived candidates', () => {
  const input = fixture();
  const rows = harvestPvCandidates({ ...input, pv: [...pv.slice(0, 2), 'not-a-move', ...pv], score: { type: 'mate', value: 5 } });
  assert.equal(rows.length, 1); assert.deepEqual(rows[0].pvPrefix, pv.slice(0, 2));
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6'];
  const cyclical = harvestPvCandidates({ ...input, pv: cycle, score: { type: 'mate', value: 5 } });
  assert.equal(cyclical.length, 1, 'a repeated prefix is not reset into a fresh position');
  assert.throws(() => harvestPvCandidates({ ...input, parent: { ...input.parent, fen: startFen }, pv, score: { type: 'mate', value: 5 } }), /frozen source root/);
  assert.throws(() => harvestPvCandidates({ ...input, parent: { ...input.parent, initialMoves: ['a2a3', 'a7a6'] }, pv, score: { type: 'mate', value: 5 } }), /frozen source root/);
  const repeated = fixture(['g1f3', 'g8f6', 'f3g1', 'f6g8']);
  assert.deepEqual(harvestPvCandidates({ ...repeated, pv, score: { type: 'mate', value: 5 } }), []);
});

test('terminal and variant-free children are excluded before further analysis', () => {
  const input = fixture(['f2f3', 'e7e5', 'g2g4']);
  assert.deepEqual(harvestPvCandidates({ ...input, pv: ['d8h4'], score: { type: 'mate', value: 1 } }), []);
  const ordinary = rules.startingFen({}, {}), board = rules.createBoard(ordinary);
  const game = { id: 'ordinary-game', context: { profile }, record: { startFen: ordinary, moves: [] } };
  try {
    const parent = { id: 'ordinary-parent', fen: board.fen(), ply: 0, initialMoves: [], solverColor: 'w' };
    assert.deepEqual(harvestPvCandidates({ rules, game, parent, pv: ['e2e4', 'e7e5'], score: { type: 'mate', value: 3 } }), []);
  } finally { board.dispose(); }
});

function nomination(gameId, parentId, index) {
  return { id: sha([gameId, parentId, index]), key: `${gameId}:${index}`, game: { id: gameId },
    parentId, pvPrefix: Array.from({ length: index + 1 }, () => 'a2a3'), fen: 'fixture-' + index,
    initialMoves: [], sourcePly: 0, solverColor: 'w' };
}
test('derived budgets round-robin across games, deduplicate positions, and remain input-order independent', () => {
  const all = ['c-game', 'a-game', 'b-game'].flatMap(id => Array.from({ length: 6 }, (_, index) => nomination(id, 'parent-' + index, index)));
  const selected = distributePvCandidates(all, 5, 4);
  assert.deepEqual(selected.map(row => row.game.id), ['a-game', 'b-game', 'c-game', 'a-game', 'b-game']);
  assert.deepEqual(distributePvCandidates([...all].reverse(), 5, 4).map(row => row.id), selected.map(row => row.id));
  assert.equal(distributePvCandidates(all, 100, 2).length, 6);
  assert.deepEqual(distributePvCandidates(all, 0, 4), []);
  const duplicate = { ...all[0], id: '0000', game: { id: 'another-game' } };
  const unique = distributePvCandidates([...all, duplicate], 100, 100);
  assert.equal(new Set(unique.map(row => row.key)).size, unique.length);
  assert.equal(unique.length, all.length);
  assert.throws(() => distributePvCandidates([...all, { ...all[0], key: 'changed' }]), /Conflicting/);
  assert.throws(() => distributePvCandidates(all, -1));
});
