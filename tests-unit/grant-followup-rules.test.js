'use strict';

// Movement/perft fixtures only. No game or engine search is collected here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TRIALS } = require('../src/balance-designs-grant-followup');
const { geometryConfig } = require('../scripts/balance/grant-designs');
const { UciEngine } = require('../scripts/balance/uci');
const { placementFromMap } = require('../src/profile-fen');

const ROOT = path.resolve(__dirname, '..');
const selected = ['FimfnD', 'FimfW2', 'fsNbNfD', 'fhNfF', 'bhNfK2'];
const aliases = ['FifmnD', 'FifmW2'];
const rows = [...selected, ...aliases].map((movement, index) => ({ id: `form-${index}`, movement }));
const prefix = 'grant-followup-geometry';
const config = geometryConfig(rows, prefix).replace(/pieceToCharTable = -\n/g,
  'pieceToCharTable = -\ndoubleStepRegionWhite = *1 *2\ndoubleStepRegionBlack = *7 *8\n');
const variant = row => prefix + '-' + row.id;
const reflect = square => square[0] + (9 - Number(square[1]));
const mirrorMove = move => reflect(move.slice(0, 2)) + reflect(move.slice(2, 4));
const EXPECTED = {
  FimfnD: ['c3', 'c5', 'e3', 'e5'],
  FimfW2: ['c3', 'c5', 'e3', 'e5'],
  fsNbNfD: ['b5', 'c2', 'd6', 'e2', 'f5'],
  fhNfF: ['b5', 'c5', 'c6', 'e5', 'e6', 'f5'],
  bhNfK2: ['b3', 'b6', 'c2', 'c5', 'd5', 'd6', 'e2', 'e5', 'f3', 'f6'],
};
let raw;
function position(source = 'd4', black = false, extra = {}) {
  const map = new Map(Object.entries({ [source]: 'A', ...extra }).map(([square, piece]) => black
    ? [reflect(square), piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase()]
    : [square, piece]));
  return placementFromMap(map) + ` ${black ? 'b' : 'w'} - - 0 1`;
}
function legal(row, fen) {
  const board = new raw.Board(variant(row), fen, false);
  try { return board.legalMoves().split(' ').filter(Boolean).sort(); }
  finally { board.delete(); }
}
function targets(movement, source = 'd4', black = false, extra = {}) {
  const row = rows.find(row => row.movement === movement);
  return legal(row, position(source, black, extra)).filter(move => move.startsWith(black ? reflect(source) : source))
    .map(move => black ? reflect(move.slice(2, 4)) : move.slice(2, 4)).sort();
}
test.before(async () => {
  const file = require.resolve('ffish-es6');
  const { default: Module } = await import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
  raw = await Module({ wasmBinary: fs.readFileSync(path.join(path.dirname(file), 'ffish.wasm')) });
  raw.loadVariantConfig(config);
});

test('initial quiet additions work on either home rank, retain their clear path and never capture', () => {
  assert.deepEqual(TRIALS.map(row => row.movement), selected);
  for (const black of [false, true]) {
    assert.deepEqual(targets('FimfnD', 'd1', black), ['c2', 'd3', 'e2']);
    assert.deepEqual(targets('FimfnD', 'd2', black), ['c1', 'c3', 'd4', 'e1', 'e3']);
    assert.deepEqual(targets('FimfW2', 'd1', black), ['c2', 'd2', 'd3', 'e2']);
    assert.deepEqual(targets('FimfW2', 'd2', black), ['c1', 'c3', 'd3', 'd4', 'e1', 'e3']);
    for (const movement of selected.slice(0, 2)) {
      assert.deepEqual(targets(movement, 'd3', black), ['c2', 'c4', 'e2', 'e4']);
      assert.deepEqual(targets(movement, 'd4', black), EXPECTED[movement]);
      assert.deepEqual(targets(movement, 'd1', black, { d2: 'P' }), ['c2', 'e2']);
      assert.deepEqual(targets(movement, 'd1', black, { d2: 'p' }), ['c2', 'e2']);
      assert.ok(!targets(movement, 'd1', black, { d3: 'p' }).includes('d3'));
      assert.ok(targets(movement, 'd1', black, { c2: 'p' }).includes('c2'));
    }
    assert.deepEqual(targets('FimfW2', 'd1', black, { d3: 'p' }), ['c2', 'd2', 'e2']);
    for (const rank of [1, 2, 3, 4]) {
      assert.deepEqual(targets('FimfnD', 'd' + rank, black), targets('FifmnD', 'd' + rank, black));
      assert.deepEqual(targets('FimfW2', 'd' + rank, black), targets('FifmW2', 'd' + rank, black));
    }
  }
});

test('the starfish, forward-only alternative and flipped king-line grant have their exact jump/path rules', () => {
  const ring = { c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' };
  for (const black of [false, true]) {
    for (const movement of selected) assert.deepEqual(targets(movement, 'd4', black), EXPECTED[movement]);
    assert.deepEqual(targets('fsNbNfD', 'd4', black, ring), EXPECTED.fsNbNfD);
    assert.ok(targets('fsNbNfD', 'd1', black, { d2: 'P', d3: 'p' }).includes('d3'));
    assert.deepEqual(targets('fhNfF', 'd4', black, ring), ['b5', 'c6', 'e6', 'f5']);
    assert.ok(targets('fhNfF', 'd4', black).every(square => Number(square[1]) > 4));
    assert.deepEqual(targets('bhNfK2', 'd4', black, ring), ['b3', 'c2', 'e2', 'f3']);
    assert.ok(!targets('bhNfK2', 'd4', black, { d5: 'P' }).includes('d6'));
    assert.ok(!targets('bhNfK2', 'd4', black, { c5: 'P' }).includes('b6'));
    assert.ok(!targets('bhNfK2', 'd4', black).some(square => ['b4', 'c4', 'e4', 'f4'].includes(square)));
  }
});

test('i follows the home region rather than a once-per-piece flag after a grant returns home', () => {
  for (const movement of selected.slice(0, 2)) for (const black of [false, true]) {
    const row = rows.find(row => row.movement === movement);
    const board = new raw.Board(variant(row), position('d2', black, { h7: 'p' }), false);
    try {
      for (const move of ['d2c3', 'h7h6', 'c3d2', 'h6h5']) assert.ok(board.push(black ? mirrorMove(move) : move));
      assert.ok(board.legalMoves().split(' ').includes(black ? 'd7d5' : 'd2d4'));
    } finally { board.delete(); }
  }
});

test('native and browser agree on home ranks, blockers, quiet targets and full captures', { timeout: 120000 }, async t => {
  const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, process.platform === 'win32'
    ? 'stockfish/fairy-stockfish-levelup_x86-64.exe' : 'node_modules/.cache/levelup-native-values/stockfish');
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for native grant movement checks.'); return; }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-followup-rules-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'geometry.ini'); fs.writeFileSync(file, config);
  let checked = 0;
  for (const row of rows) {
    const engine = new UciEngine({ path: executable, variantPath: file, variant: variant(row), options: { threads: 1, hash: 16 } });
    try {
      await engine.start();
      for (const black of [false, true]) {
        for (const rank of [1, 2, 3, 4]) {
          const frames = [{}, { ['d' + (rank + 1)]: 'P' }, { ['d' + (rank + 2)]: 'p' },
            { ['c' + (rank + 1)]: 'p', ['e' + (rank + 1)]: 'p' }];
          for (const extra of frames) {
            const fen = position('d' + rank, black, extra);
            assert.deepEqual((await engine.perft({ fen })).sort(), legal(row, fen), `${row.movement}: home/block/capture`); checked++;
          }
        }
        if (!selected.includes(row.movement)) continue;
        for (const target of EXPECTED[row.movement]) {
          const fen = position('d4', black, { [target]: 'p' });
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(row, fen), `${row.movement}: capture ${target}`); checked++;
          assert.ok(legal(row, fen).includes(black ? 'd5' + reflect(target) : 'd4' + target));
        }
      }
    } finally { await engine.close(); }
  }
  console.log(`${checked} native/browser follow-up movement positions agree. No games or searches collected.`);
});
