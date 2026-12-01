'use strict';

// Exact geometry/perft fixtures. These are not scored games or search tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TRIALS } = require('../src/balance-designs-grant-screen');
const { geometryConfig } = require('../scripts/balance/grant-designs');
const { UciEngine } = require('../scripts/balance/uci');
const { placementFromMap } = require('../src/profile-fen');

const ROOT = path.resolve(__dirname, '..');
const rows = TRIALS.map(row => ({ ...row, id: row.key }));
const prefix = 'grant-screen-geometry', config = geometryConfig(rows, prefix);
const variant = row => prefix + '-' + row.id;
const reflect = square => square[0] + (9 - Number(square[1]));
const EXPECTED = {
  fFfW: [2.40625, 'c5 d5 e5'], F: [3.0625, 'c3 c5 e3 e5'],
  fsNbN: [2.625, 'b5 c2 e2 f5'], FsW: [4.8125, 'c3 c4 c5 e3 e4 e5'],
  sWsnN: [4.375, 'b3 b5 c4 e4 f3 f5'], fhNbF: [4.15625, 'b5 c3 c6 e3 e6 f5'],
  WD: [6.5, 'b4 c4 d2 d3 d5 d6 e4 f4'], K: [6.5625, 'c3 c4 c5 d3 d5 e3 e4 e5'],
  C: [4.375, 'a3 a5 c1 c7 e1 e7 g3 g5'],
  FvWsN: [7.4375, 'b3 b5 c3 c5 d3 d5 e3 e5 f3 f5'],
  fhNbK2: [6.90625, 'b2 b5 c3 c6 d2 d3 e3 e6 f2 f5'],
  nNnD: [8.25, 'b3 b4 b5 c2 c6 d2 d6 e2 e6 f3 f4 f5'],
  ND: [8.25, 'b3 b4 b5 c2 c6 d2 d6 e2 e6 f3 f4 f5'],
  NA: [7.5, 'b2 b3 b5 b6 c2 c6 e2 e6 f2 f3 f5 f6'],
  KD: [9.5625, 'b4 c3 c4 c5 d2 d3 d5 d6 e3 e4 e5 f4'],
  KN: [11.8125, 'b3 b5 c2 c3 c4 c5 c6 d3 d5 e2 e3 e4 e5 e6 f3 f5'],
  KDA: [11.8125, 'b2 b4 b6 c3 c4 c5 d2 d3 d5 d6 e3 e4 e5 f2 f4 f6'],
  NFA: [10.5625, 'b2 b3 b5 b6 c2 c3 c5 c6 e2 e3 e5 e6 f2 f3 f5 f6'],
};
const cardinal = { c4: 'P', d3: 'P', d5: 'P', e4: 'P' };
const ring = { ...cardinal, c3: 'P', c5: 'P', e3: 'P', e5: 'P' };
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
function targets(movement, black = false, extra = {}) {
  const row = rows.find(row => row.movement === movement);
  return legal(row, position('d4', black, extra)).filter(move => move.startsWith(black ? 'd5' : 'd4'))
    .map(move => black ? reflect(move.slice(2, 4)) : move.slice(2, 4)).sort();
}
test.before(async () => {
  const file = require.resolve('ffish-es6');
  const { default: Module } = await import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
  raw = await Module({ wasmBinary: fs.readFileSync(path.join(path.dirname(file), 'ffish.wasm')) });
  raw.loadVariantConfig(config);
});

test('all eighteen grant patterns have their exact central destinations and both-color board means', () => {
  assert.deepEqual(rows.map(row => row.movement).sort(), Object.keys(EXPECTED).sort());
  for (const row of rows) for (const black of [false, true]) {
    assert.deepEqual(targets(row.movement, black), EXPECTED[row.movement][1].split(' '), row.movement);
    let total = 0;
    for (let rank = 1; rank <= 8; rank++) for (const file of 'abcdefgh') total += legal(row, position(file + rank, black)).length;
    assert.equal(total / 64, EXPECTED[row.movement][0], `${row.movement}: ${black ? 'Black' : 'White'}`);
  }
});

test('blocked knight legs and backward king rays differ from unrestricted jumps', () => {
  for (const black of [false, true]) {
    assert.deepEqual(targets('sWsnN', black, { e4: 'P' }), ['b3', 'b5', 'c4']);
    assert.deepEqual(targets('sWsnN', black, { f4: 'P' }), EXPECTED.sWsnN[1].split(' '));
    assert.deepEqual(targets('nNnD', black, cardinal), []);
    assert.deepEqual(targets('ND', black, cardinal), EXPECTED.ND[1].split(' '));
    assert.deepEqual(targets('nNnD', black, { e4: 'P' }), ['b3', 'b4', 'b5', 'c2', 'c6', 'd2', 'd6', 'e2', 'e6']);
    assert.deepEqual(targets('fhNbK2', black, ring), ['b5', 'c6', 'e6', 'f5']);
    assert.ok(!targets('fhNbK2', black, { d3: 'P' }).includes('d2'));
    assert.ok(!targets('fhNbK2', black, { c3: 'P' }).includes('b2'));
    assert.ok(!targets('fhNbK2', black).some(square => ['b4', 'c4', 'e4', 'f4'].includes(square)));
  }
});

test('native and browser engines agree on every pattern, blocker frame and central capture', { timeout: 120000 }, async t => {
  const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, process.platform === 'win32'
    ? 'stockfish/fairy-stockfish-levelup_x86-64.exe' : 'node_modules/.cache/levelup-native-values/stockfish');
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for native grant movement checks.'); return; }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-screen-rules-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'geometry.ini'); fs.writeFileSync(file, config);
  const blockers = [{}, cardinal, ring, { e4: 'P' }, { f4: 'P' }, { d3: 'P' }];
  let checked = 0;
  for (const row of rows) {
    const engine = new UciEngine({ path: executable, variantPath: file, variant: variant(row), options: { threads: 1, hash: 16 } });
    try {
      await engine.start();
      for (const black of [false, true]) {
        for (const extra of blockers) {
          const fen = position('d4', black, extra);
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(row, fen), `${row.movement}: blockers`); checked++;
        }
        for (const target of EXPECTED[row.movement][1].split(' ')) {
          const fen = position('d4', black, { [target]: 'p' });
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(row, fen), `${row.movement}: capture ${target}`); checked++;
          assert.ok(legal(row, fen).includes(black ? 'd5' + reflect(target) : 'd4' + target));
        }
      }
    } finally { await engine.close(); }
  }
  console.log(`${checked} native/browser grant movement positions agree. No games or searches collected.`);
});
