'use strict';

// Geometry/perft only. No games, engine searches or purchase-level assignment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DESIGNS, ALIASES, NOTATION_PROBES, OPENING_CASES, getDesign, geometryConfig } = require('../scripts/balance/grant-designs');
const { UciEngine } = require('../scripts/balance/uci');
const { placementFromMap } = require('../src/profile-fen');
const ROOT = path.resolve(__dirname, '..');
const rows = [...DESIGNS, ...NOTATION_PROBES.map(row => ({ ...row, id: 'notation-' + row.id }))];
const prefix = 'grant-design-test', config = geometryConfig(rows, prefix);
const variant = row => prefix + '-' + row.id;
const reflect = square => square[0] + (9 - Number(square[1]));
let raw;
function position(source = 'd4', black = false, extra = {}) {
  const pieces = { [source]: 'A', ...extra };
  const map = new Map(Object.entries(pieces).map(([square, piece]) => black
    ? [reflect(square), piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase()] : [square, piece]));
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

test('the proposed movement catalogue leaves costs, prices and the active registry untouched', () => {
  assert.equal(DESIGNS.length, 18);
  assert.ok(Object.isFrozen(DESIGNS));
  assert.ok(DESIGNS.every(row => Object.isFrozen(row) && row.royal === false
    && !Object.hasOwn(row, 'level') && !Object.hasOwn(row, 'prior')));
  assert.equal(getDesign('fsNbN'), getDesign('bNfsN'));
  assert.equal(ALIASES.fsNbN, 'alternating-half-knight');
  assert.equal(getDesign('sfNbB'), undefined, 'an ignored component must not be silently normalized');
  assert.throws(() => geometryConfig([{ id: 'x', movement: 'N' }, { id: 'x', movement: 'F' }]));
});

test('knight direction prefixes and all three half-bishop compounds have their exact accepted meanings', () => {
  const expected = {
    fN: ['c6', 'e6'], bN: ['c2', 'e2'], fhN: ['b5', 'c6', 'e6', 'f5'],
    bhN: ['b3', 'c2', 'e2', 'f3'], sN: ['b3', 'b5', 'f3', 'f5'],
    fsN: ['b5', 'f5'], sfN: [], bNfsN: ['b5', 'c2', 'e2', 'f5'],
    sfNbB: ['a1', 'b2', 'c3', 'e3', 'f2', 'g1'],
    fsNbB: ['a1', 'b2', 'b5', 'c3', 'e3', 'f2', 'f5', 'g1'],
    fhNbB: ['a1', 'b2', 'b5', 'c3', 'c6', 'e3', 'e6', 'f2', 'f5', 'g1'],
    sNbB: ['a1', 'b2', 'b3', 'b5', 'c3', 'e3', 'f2', 'f3', 'f5', 'g1'],
  };
  for (const black of [false, true]) for (const [movement, squares] of Object.entries(expected)) {
    assert.deepEqual(targets(movement, black), squares, movement);
  }
});

test('the same central counts conceal different board mobility and color restrictions', () => {
  const expected = { F: [4, 3.0625], W: [4, 3.5], D: [4, 3], N: [8, 5.25], B: [13, 8.75],
    R: [14, 14], Q: [27, 22.75], K: [8, 6.5625], C: [8, 4.375], fFfW: [3, 2.40625],
    fhN: [4, 2.625], bNfsN: [4, 2.625], FsW: [6, 4.8125], KN: [16, 11.8125],
    vWFsN: [10, 7.4375], fsNbB: [8, 5.6875], fhNbB: [10, 7], sNbB: [10, 7] };
  for (const row of DESIGNS) {
    assert.equal(targets(row.movement).length, expected[row.movement][0]);
    for (const black of [false, true]) {
      let total = 0;
      for (let rank = 1; rank <= 8; rank++) for (const file of 'abcdefgh') total += legal(row, position(file + rank, black)).length;
      assert.equal(total / 64, expected[row.movement][1], row.movement);
    }
  }
  assert.ok(targets('D').every(square => Number(square[1]) % 2 === 0 && square.charCodeAt(0) % 2 === 'd'.charCodeAt(0) % 2));
  assert.ok(targets('C').every(square => (square.charCodeAt(0) + Number(square[1])) % 2 === ('d'.charCodeAt(0) + 4) % 2));
});

test('native and WASM agree on candidate moves, captures, blockers and direction parser behavior', { timeout: 120000 }, async t => {
  const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, 'node_modules/.cache/levelup-native-values/stockfish');
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for native geometry checks.'); return; }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-designs-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'geometry.ini'); fs.writeFileSync(file, config);
  const blockers = { c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' };
  let checked = 0;
  for (const row of rows) {
    const engine = new UciEngine({ path: executable, variantPath: file, variant: variant(row), options: { threads: 1, hash: 16 } });
    try {
      await engine.start();
      for (const black of [false, true]) {
        for (const fen of [position('d4', black), position('d4', black, blockers)]) {
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(row, fen), row.movement); checked++;
        }
        if (!DESIGNS.includes(row)) continue;
        for (const target of targets(row.movement)) {
          const fen = position('d4', black, { [target]: 'p' });
          assert.deepEqual((await engine.perft({ fen })).sort(), legal(row, fen), `${row.movement} capture ${target}`); checked++;
          assert.ok(legal(row, fen).includes((black ? 'd5' + reflect(target) : 'd4' + target)));
        }
      }
    } finally { await engine.close(); }
  }
  console.log(`${checked} native/WASM grant movement positions agree. No games or searches collected.`);
});

test('proposed pawn-only opening cases preserve pockets and every back-rank gate for all pilot armies', async () => {
  const { buildPlan } = require('../scripts/balance/gated-grants-plan');
  const { createGatedRules } = require('../scripts/balance/grant-gating');
  const { pocketLetters } = require('../src/profile-fen');
  const plan = buildPlan(); let checked = 0;
  for (const group of plan.groups) {
    const rules = await createGatedRules({ profile: group.profile });
    for (const comparison of group.comparisons) for (const aColor of ['w', 'b']) {
      const armies = aColor === 'w' ? [comparison.grantArmy, comparison.boardArmy]
        : [comparison.boardArmy, comparison.grantArmy];
      const startFen = rules.startingFen(...armies);
      for (const opening of OPENING_CASES) {
        const board = rules.createBoard(startFen);
        try {
          for (const move of opening.moves) assert.ok(board.push(move), `${comparison.id}: ${opening.id}: ${move}`);
          assert.equal(board.outcome(), null);
          assert.equal(board.fen().split(' ')[2], startFen.split(' ')[2]);
          assert.equal(pocketLetters(board.fen()), pocketLetters(startFen));
          assert.equal(require('../src/profile-fen').pieceMap(board.fen()).size, 32);
          checked++;
        } finally { board.dispose(); }
      }
    }
  }
  assert.equal(checked, 258 * 4);
});
