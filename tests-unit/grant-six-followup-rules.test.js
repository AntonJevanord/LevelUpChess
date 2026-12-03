'use strict';

// Geometry and gating fixtures only. No searches or balance games run here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { UciEngine } = require('../scripts/balance/uci');
const { placementFromMap, pieceMap, pocketLetters } = require('../src/profile-fen');

const ROOT = path.resolve(__dirname, '..');
const forms = ['NHW', 'KfBbR', 'FsWvNvC', 'FvWsNsCsH', 'FvW2sNsC', 'FvWsNsC'];
const selected = forms.slice(0, 5);
const prefix = 'grant-six-followup-rules';
const variant = (index, gated = false) => `${prefix}-${gated ? 'gate-' : ''}${index}`;
const config = forms.map((movement, index) => `[${variant(index)}:chess]\ncustomPiece1 = a:${movement}\npieceToCharTable = -\n`
  + `[${variant(index, true)}:${variant(index)}]\npieceDrops = false\ncapturesToHand = false\ngating = true\nseirawanGating = true\n`).join('\n');
const ring = { c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' };
const reflect = square => square[0] + (9 - Number(square[1]));
const swap = piece => piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase();
const mirrorMove = move => reflect(move.slice(0, 2)) + reflect(move.slice(2, 4)) + move.slice(4);
const expected = [
  'a4 b3 b5 c2 c4 c6 d1 d3 d5 d7 e2 e4 e6 f3 f5 g4',
  'a7 b6 c3 c4 c5 d1 d2 d3 d5 e3 e4 e5 f6 g7 h8',
  'c1 c2 c3 c4 c5 c6 c7 e1 e2 e3 e4 e5 e6 e7',
  'a3 a4 a5 b3 b5 c3 c5 d3 d5 e3 e5 f3 f5 g3 g4 g5',
  'a3 a5 b3 b5 c3 c5 d2 d3 d5 d6 e3 e5 f3 f5 g3 g5',
  'a3 a5 b3 b5 c3 c5 d3 d5 e3 e5 f3 f5 g3 g5',
].map(value => value.split(' ').sort());
const expectedBlocked = [
  'a4 b3 b5 c2 c6 d1 d7 e2 e6 f3 f5 g4', '',
  'c1 c2 c6 c7 e1 e2 e6 e7',
  'a3 a4 a5 b3 b5 f3 f5 g3 g4 g5',
  'a3 a5 b3 b5 f3 f5 g3 g5',
].map(value => value ? value.split(' ').sort() : []);
let raw;

function position(black = false, extra = {}) {
  const pieces = { a1: 'K', h7: 'k', d4: 'A', ...extra };
  const map = new Map(Object.entries(pieces).map(([square, piece]) => black
    ? [reflect(square), swap(piece)] : [square, piece]));
  return placementFromMap(map) + ` ${black ? 'b' : 'w'} - - 0 1`;
}
function legal(index, fen, gated = false) {
  const board = new raw.Board(variant(index, gated), fen, false);
  try { return board.legalMoves().split(' ').filter(Boolean).sort(); }
  finally { board.delete(); }
}
function targets(index, black = false, extra = {}) {
  return legal(index, position(black, extra)).filter(move => move.startsWith(black ? 'd5' : 'd4'))
    .map(move => black ? reflect(move.slice(2, 4)) : move.slice(2, 4)).sort();
}
function gatedPosition(black = false) {
  const white = '4k3/8/8/8/8/8/8/1N2K3[A] w B - 0 1';
  if (!black) return white;
  const map = new Map([...pieceMap(white)].map(([square, piece]) => [reflect(square), swap(piece)]));
  return placementFromMap(map) + '[a] b b - 0 1';
}
test.before(async () => {
  const file = require.resolve('ffish-es6');
  const { default: Module } = await import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
  raw = await Module({ wasmBinary: fs.readFileSync(path.join(path.dirname(file), 'ffish.wasm')) });
  raw.loadVariantConfig(config);
});

test('the follow-up tests four new full-move/full-capture shapes and preserves the Rank 2 identity', () => {
  const { TRIALS } = require('../src/balance-designs-grant-six-followup');
  assert.deepEqual(TRIALS.map(row => row.movement).sort(), [...selected].sort());
  assert.ok(TRIALS.every(row => row.family === 'king' && row.level === 6));
  assert.equal(TRIALS.find(row => row.movement === 'FvW2sNsC').id, 'king.roster-revision-rank2@1');
});

test('all five shapes have independently specified destinations with ordinary royal kings present', () => {
  for (let index = 0; index < selected.length; index++) for (const black of [false, true]) {
    assert.deepEqual(targets(index, black), expected[index], selected[index]);
    assert.deepEqual(targets(index, black, ring), expectedBlocked[index], selected[index] + ' blockers');
    for (const target of expected[index]) {
      assert.ok(targets(index, black, { [target]: 'p' }).includes(target), `${selected[index]} captures ${target}`);
      assert.ok(!targets(index, black, { [target]: 'P' }).includes(target), `${selected[index]} cannot capture friendly ${target}`);
    }
  }
});

test('NHW has three-square orthogonal jumps, while the directional slider retains blocking and orientation', () => {
  for (const black of [false, true]) {
    for (const target of ['a4', 'd1', 'd7', 'g4']) assert.ok(targets(0, black, ring).includes(target));
    assert.ok(!targets(0, black).includes('d6'), 'H is a three-square jump, not a two-square jump or a slide');
    assert.ok(!targets(0, black, ring).includes('d5'), 'W still needs an empty or enemy destination');
    assert.ok(targets(1, black).includes('h8'), 'fB includes the full forward diagonal');
    assert.ok(targets(1, black).includes('d1'), 'bR includes the full straight-backward ray');
    assert.ok(!targets(1, black).includes('b2'), 'the backward diagonal has only the ordinary king step');
    assert.ok(!targets(1, black).includes('b4'), 'the sideways line has only the ordinary king step');
    for (const [blocker, beyond] of [['c5', 'b6'], ['e5', 'h8'], ['d3', 'd1']]) {
      assert.ok(!targets(1, black, { [blocker]: 'P' }).includes(beyond));
      const captures = targets(1, black, { [blocker]: 'p' });
      assert.ok(captures.includes(blocker)); assert.ok(!captures.includes(beyond));
    }
  }
});

test('rotated Rank jumps change file by one, while the side-hop and vertical-range revisions add different abilities', () => {
  for (const black of [false, true]) {
    assert.ok(targets(2, black).every(square => ['c', 'e'].includes(square[0])));
    assert.deepEqual(targets(2, black, ring), expectedBlocked[2], 'tall N/C jumps cross adjacent blockers');
    assert.ok(!targets(2, black).includes('d5'), 'the rotated shape has no vertical W step');
    assert.deepEqual(targets(3, black).filter(square => !targets(5, black).includes(square)), ['a4', 'g4']);
    assert.deepEqual(targets(4, black).filter(square => !targets(5, black).includes(square)), ['d2', 'd6']);
    assert.ok(targets(3, black, { c4: 'P', b4: 'P', g4: 'p' }).includes('g4'), 'sH can capture after jumping');
    assert.ok(!targets(4, black, { d5: 'P' }).includes('d6'), 'W2 needs a clear intermediate square');
    assert.ok(!targets(4, black, { d5: 'p' }).includes('d6'), 'W2 cannot pass an enemy piece');
    assert.ok(targets(4, black, { d6: 'p' }).includes('d6'), 'W2 can capture at its second clear square');
  }
});

test('every candidate gates optionally with development and leaves the ordinary king in place', () => {
  for (let index = 0; index < selected.length; index++) for (const black of [false, true]) {
    const start = gatedPosition(black), ordinary = black ? mirrorMove('b1c3') : 'b1c3';
    const gated = ordinary + 'a';
    assert.ok(legal(index, start, true).includes(ordinary));
    assert.ok(legal(index, start, true).includes(gated));
    assert.ok(!legal(index, start, true).some(move => move.includes('@')), 'standalone drops stay disabled');
    for (const move of [ordinary, gated]) {
      const board = new raw.Board(variant(index, true), start, false);
      try {
        assert.ok(board.push(move));
        const pieces = pieceMap(board.fen());
        assert.equal(pieces.get(black ? 'e8' : 'e1'), black ? 'k' : 'K');
        assert.equal(pieces.get(black ? 'b8' : 'b1'), move === gated ? (black ? 'a' : 'A') : undefined);
        assert.equal(pocketLetters(board.fen()), move === gated ? '' : (black ? 'a' : 'A'));
        assert.equal(board.fen().split(' ')[2], '-', 'the original knight gate right is consumed');
      } finally { board.delete(); }
    }
  }
});

test('native and private browser rules agree on movement, captures, blockers and development gates', { timeout: 120000 }, async t => {
  const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, process.platform === 'win32'
    ? 'stockfish/fairy-stockfish-levelup_x86-64.exe' : 'node_modules/.cache/levelup-native-values/stockfish');
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for native grant-six geometry checks.'); return; }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'grant-six-followup-rules-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'geometry.ini'); fs.writeFileSync(file, config);
  let checked = 0;
  for (let index = 0; index < selected.length; index++) {
    const engine = new UciEngine({ path: executable, variantPath: file, variant: variant(index), options: { threads: 1, hash: 16 } });
    try {
      await engine.start();
      for (const black of [false, true]) {
        const frames = [{}, ring, { d5: 'P' }, { d3: 'P' }, { c5: 'P' }, { e5: 'P' },
          { d5: 'p' }, { d3: 'p' }, ...expected[index].map(target => ({ [target]: 'p' }))];
        for (const frame of frames) {
          const fen = position(black, frame);
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(index, fen), selected[index]); checked++;
        }
      }
    } finally { await engine.close(); }
    const gatedEngine = new UciEngine({ path: executable, variantPath: file, variant: variant(index, true), options: { threads: 1, hash: 16 } });
    try {
      await gatedEngine.start();
      for (const black of [false, true]) {
        const fen = gatedPosition(black);
        assert.deepEqual((await gatedEngine.perft({ fen })).sort(), legal(index, fen, true), selected[index] + ' development gate'); checked++;
      }
    } finally { await gatedEngine.close(); }
  }
  console.log(`${checked} native/private-browser grant-six movement and gating positions agree. No searches or games collected.`);
});
