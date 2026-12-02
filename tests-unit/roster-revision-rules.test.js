'use strict';

// Movement/perft checks only. These fixtures do not search or collect games.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { UciEngine } = require('../scripts/balance/uci');
const { placementFromMap, pieceMap } = require('../src/profile-fen');
const ROOT = path.resolve(__dirname, '..');
const movements = ['FvW0sNsC', 'FvW1sNsC', 'FvW2sNsC',
  'mWmHmNceFceAceDceCifmnD', 'NCZA', 'BWAGNZ', 'RNAZ', 'QNCZ'];
const forms = [...movements, 'FvWsNsC'];
const prefix = 'roster-revision-geometry';
const config = forms.map((movement, index) => `[${prefix}-${index}:chess]\ncustomPiece1 = a:${movement}\nking = -\npieceToCharTable = -\ndoubleStepRegionWhite = *1 *2\ndoubleStepRegionBlack = *7 *8\n${index === 3 ? 'pawnTypes = pa\nenPassantTypes = pa\npromotionPieceTypes = nbrq\n' : ''}`).join('\n');
const reflect = square => square[0] + (9 - Number(square[1]));
const swap = value => value === value.toUpperCase() ? value.toLowerCase() : value.toUpperCase();
const variant = index => `${prefix}-${index}`;
const ring = { c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' };
const knight = 'b3 b5 c2 c6 e2 e6 f3 f5'.split(' ');
const wide = 'a3 a5 b3 b5 f3 f5 g3 g5'.split(' ');
let raw;

function position(source = 'd4', black = false, extra = {}, ep = '-') {
  const map = new Map(Object.entries({ [source]: 'A', ...extra }).map(([square, piece]) => black
    ? [reflect(square), swap(piece)] : [square, piece]));
  return placementFromMap(map) + ` ${black ? 'b' : 'w'} - ${black && ep !== '-' ? reflect(ep) : ep} 0 1`;
}
function legal(index, fen) {
  const board = new raw.Board(variant(index), fen, false);
  try { return board.legalMoves().split(' ').filter(Boolean).sort(); }
  finally { board.delete(); }
}
function targets(index, black = false, extra = {}, source = 'd4') {
  return legal(index, position(source, black, extra)).filter(move => move.startsWith(black ? reflect(source) : source))
    .map(move => black ? reflect(move.slice(2, 4)) : move.slice(2, 4)).sort();
}
function captures(index) {
  const result = [];
  for (let rank = 1; rank <= 8; rank++) for (const file of 'abcdefgh') {
    const target = file + rank;
    if (target !== 'd4' && legal(index, position('d4', false, { [target]: 'p' })).includes('d4' + target)) result.push(target);
  }
  return result.sort();
}
test.before(async () => {
  const file = require.resolve('ffish-es6');
  const { default: Module } = await import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
  raw = await Module({ wasmBinary: fs.readFileSync(path.join(path.dirname(file), 'ffish.wasm')) });
  raw.loadVariantConfig(config);
});

test('the new catalog retains exactly the requested Rank and gold movement forms', () => {
  const { RANK_TRIALS, GOLD_TRIALS } = require('../src/balance-designs-roster-revision');
  assert.deepEqual(RANK_TRIALS.map(row => row.movement), movements.slice(0, 3));
  assert.deepEqual(GOLD_TRIALS.map(row => row.movement), movements.slice(3));
});

test('Rank zero is unlimited vertical sliding; one and two are bounded clear paths', () => {
  const common = [...wide, 'c3', 'c5', 'e3', 'e5'];
  const expected = [
    [...common, 'd1', 'd2', 'd3', 'd5', 'd6', 'd7', 'd8'].sort(),
    [...common, 'd3', 'd5'].sort(),
    [...common, 'd2', 'd3', 'd5', 'd6'].sort(),
  ];
  for (const black of [false, true]) for (let index = 0; index < 3; index++) {
    assert.deepEqual(targets(index, black), expected[index]);
    assert.deepEqual(targets(index, black, ring), wide);
    const blocked = targets(index, black, { d5: 'P' });
    assert.ok(!blocked.some(square => square[0] === 'd' && Number(square[1]) > 4));
    const capture = targets(index, black, { d5: 'p' });
    assert.ok(capture.includes('d5'));
    assert.ok(!capture.some(square => square[0] === 'd' && Number(square[1]) > 5));
    assert.ok(targets(index, black, ring).includes('g5'), 'wide camel jumps cross adjacent blockers');
  }
  for (const black of [false, true]) assert.deepEqual(targets(1, black, ring), targets(8, black, ring));
  assert.deepEqual(targets(1), targets(8), 'explicit W1 equals the ordinary W step');
});

test('the revised God pawn separates quiet W/H/N from capture F/A/D/C and retains initial/EP/promotion roles', () => {
  assert.equal(targets(3).length, 16);
  assert.equal(captures(3).length, 20);
  for (const black of [false, true]) {
    assert.ok(!targets(3, black).includes('b1'), 'quiet zebra jumps were removed');
    assert.ok(!targets(3, black, { g7: 'p' }).includes('g7'), 'three-square diagonal captures were removed');
    assert.ok(targets(3, black, {}, 'd2').includes('d4'));
    assert.ok(!targets(3, black, { d3: 'P' }, 'd2').includes('d4'), 'quiet initial advance needs a clear intermediate square');
    assert.ok(targets(3, black, { d3: 'P', d4: 'p' }, 'd2').includes('d4'), 'capture-only D still jumps over blockers');
    assert.ok(!targets(3, black, {}, 'd3').includes('d5'), 'the initial quiet addition ends outside the home region');
    for (const target of ['c4', 'd7', 'b3']) assert.ok(!targets(3, black, { [target]: 'p' }).includes(target), 'quiet components cannot capture');
    for (const target of ['e5', 'f6', 'd6', 'g5']) {
      assert.ok(!targets(3, black).includes(target));
      assert.ok(targets(3, black, { [target]: 'p' }).includes(target));
    }
    const source = black ? 'c4' : 'c5', destination = black ? 'd3' : 'd6';
    const board = new raw.Board(variant(3), position('c5', black, { d5: 'p' }, 'd6'), false);
    try {
      assert.ok(board.push(source + destination));
      assert.equal(pieceMap(board.fen()).has(black ? 'd4' : 'd5'), false);
    } finally { board.delete(); }
    const from = black ? 'b2' : 'b7', to = black ? 'b1' : 'b8';
    const promotions = legal(3, position('b7', black)).filter(move => move.startsWith(from + to));
    assert.deepEqual(promotions, ['b', 'n', 'q', 'r'].map(type => from + to + type));
  }
});

test('revised gold compounds add and remove the intended jump/contact components', () => {
  for (const black of [false, true]) {
    assert.equal(targets(4, black).length, 28);
    assert.deepEqual(targets(4, black, ring), targets(4, black), 'NCZA consists entirely of jumps');
    assert.ok(!targets(4, black).includes('d7'), 'straight H jump was removed');
    assert.ok(!targets(4, black).includes('g7'), 'diagonal G jump was removed');
    assert.ok(targets(5, black, ring).includes('f6'), 'bishop A jumps cross adjacent diagonal blockers');
    assert.ok(targets(5, black, ring).includes('g7'), 'bishop G jumps cross adjacent diagonal blockers');
    assert.ok(!targets(6, black).includes('e5'), 'rook no longer has adjacent F contact');
    assert.ok(targets(6, black, ring).includes('b1'), 'rook gains zebra jumps');
    assert.ok(knight.every(target => targets(7, black, ring).includes(target)), 'queen gains every knight jump');
  }
});

test('native and browser rules agree for every revised movement, blocker and quiet/capture destination', { timeout: 120000 }, async t => {
  const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, process.platform === 'win32'
    ? 'stockfish/fairy-stockfish-levelup_x86-64.exe' : 'node_modules/.cache/levelup-native-values/stockfish');
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for native revised-rule checks.'); return; }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'roster-revision-rules-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'rules.ini'); fs.writeFileSync(file, config);
  let checked = 0;
  for (let index = 0; index < movements.length; index++) {
    const engine = new UciEngine({ path: executable, variantPath: file, variant: variant(index), options: { threads: 1, hash: 16 } });
    try {
      await engine.start();
      const destinations = [...new Set([...targets(index), ...captures(index)])];
      for (const black of [false, true]) {
        const frames = [{}, ring, { d5: 'P' }, { d3: 'P' }, { d5: 'p' }, { d3: 'p' }, ...destinations.map(target => ({ [target]: 'p' }))];
        for (const extra of frames) {
          const fen = position('d4', black, extra);
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(index, fen), movements[index]); checked++;
        }
        if (index === 3) for (const fen of [position('d2', black), position('d2', black, { d3: 'P' }), position('d2', black, { d3: 'P', d4: 'p' }), position('c5', black, { d5: 'p' }, 'd6'), position('b7', black)]) {
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(index, fen), 'God special role'); checked++;
        }
      }
    } finally { await engine.close(); }
  }
  console.log(`${checked} revised movement native/browser positions agree. No searches or games collected.`);
});
