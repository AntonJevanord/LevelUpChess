'use strict';

// Standalone INI role and move-generation checks. No strength games/searches.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { UciEngine } = require('../scripts/balance/uci');
const { pieceMap, pocketLetters, placementFromMap } = require('../src/profile-fen');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'prototypes/roster-sandbox/variants.ini');
const NAMES = ['LevelupChess', 'Expanded', 'Experimental', 'Grants'];
const fixtures = new Map();
const reflect = square => square[0] + (9 - Number(square[1]));
const swap = piece => piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase();
const letters = value => String(value || '').replace(/\s/g, '');
let raw, sections;

function declarations(source) {
  const result = {}; let current;
  for (const input of source.split(/\r?\n/)) {
    const line = input.replace(/#.*/, '').trim(); if (!line) continue;
    const header = line.match(/^\[([^:\]]+):([^\]]+)\]$/);
    if (header) {
      assert.ok(header[2] === 'chess' || result[header[2]], 'parents must precede children');
      current = { ...(result[header[2]] || {}) }; result[header[1]] = current; continue;
    }
    const setting = line.match(/^([^=]+?)\s*=\s*(.*)$/);
    assert.ok(current && setting, `Expected a configuration setting: ${line}`);
    current[setting[1].trim()] = setting[2].trim();
  }
  return result;
}
function customs(name) {
  return Object.entries(sections[name]).filter(([key]) => /^customPiece\d+$/.test(key))
    .filter(([, value]) => value !== '-').map(([slot, value]) => {
      const match = value.match(/^([a-z]):(.+)$/); assert.ok(match, `${name}: ${slot}`);
      return { slot, letter: match[1], movement: match[2] };
    });
}
function position(pieces, black = false, { rights = '-', ep = '-', pocket } = {}) {
  const map = new Map(Object.entries(pieces).map(([square, piece]) => black
    ? [reflect(square), swap(piece)] : [square, piece]));
  if (pocket !== undefined) map.pocket = black ? [...pocket].map(swap).join('') : pocket;
  return `${placementFromMap(map)} ${black ? 'b' : 'w'} ${black ? [...rights].map(swap).join('') : rights} ${black && ep !== '-' ? reflect(ep) : ep} 0 1`;
}
function remember(name, board, label) {
  const fen = board.fen(); fixtures.set(name + '\n' + fen, { variant: name, fen, label });
}
function boardAt(name, fen, label, verify) {
  const board = new raw.Board(name, fen, false);
  try { remember(name, board, label); return verify(board, board.legalMoves().split(' ').filter(Boolean)); }
  finally { board.delete(); }
}
function pawnTypes(name) { return [...letters(sections[name].pawnTypes)].filter(letter => letter !== 'p'); }
function rookTypes(name) { return [...letters(sections[name].castlingRookPiece || sections[name].castlingRookPieces)].filter(letter => letter !== 'r'); }

test.before(async () => {
  const config = fs.readFileSync(FILE, 'utf8'); sections = declarations(config);
  const file = require.resolve('ffish-es6');
  const { default: Module } = await import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
  raw = await Module({ wasmBinary: fs.readFileSync(path.join(path.dirname(file), 'ffish.wasm')) });
  raw.loadVariantConfig(config);
});

test('all four standalone sections load with unique custom letters and valid ordinary royal kings', () => {
  for (const name of NAMES) {
    assert.ok(raw.variants().split(' ').includes(name), name);
    const bodies = customs(name);
    assert.ok(bodies.length > 0 && bodies.length <= 20);
    assert.equal(new Set(bodies.map(body => body.letter)).size, bodies.length, `${name}: inherited duplicate letters`);
    assert.ok(bodies.every(body => !'pnbrqk'.includes(body.letter)));
    assert.equal(sections[name].pieceToCharTable, '-');
    boardAt(name, '', 'default start', (board, moves) => {
      assert.equal(raw.validateFen(board.fen(), name), 1, name);
      const pieces = [...pieceMap(board.fen()).values()];
      assert.equal(pieces.filter(piece => piece === 'K').length, 1);
      assert.equal(pieces.filter(piece => piece === 'k').length, 1);
      assert.ok(moves.length > 0); assert.equal(board.isCheck(), false);
    });
  }
  for (const name of ['LevelupChess', 'Expanded']) {
    assert.deepEqual(pawnTypes(name).sort(), ['a', 'c', 'd']);
    assert.deepEqual(rookTypes(name).sort(), ['l', 'm', 'o']);
  }
  assert.equal(pawnTypes('Experimental').length, 2);
  assert.equal(rookTypes('Experimental').length, 2);
  assert.equal(letters(sections.Grants.pawnTypes), 'p');
  assert.equal(letters(sections.Grants.enPassantTypes), 'p');
  assert.equal(letters(sections.Grants.castlingRookPiece || sections.Grants.castlingRookPieces), 'r');
});

test('declared custom pawns promote to standard pieces and preserve their actual en-passant behavior', () => {
  for (const name of ['LevelupChess', 'Expanded', 'Experimental']) {
    assert.equal(letters(sections[name].promotionPieceTypes).split('').sort().join(''), 'bnqr');
    assert.ok(pawnTypes(name).every(type => letters(sections[name].enPassantTypes).includes(type)));
    for (const type of ['p', ...pawnTypes(name)]) for (const black of [false, true]) {
      const s = black ? reflect : square => square;
      boardAt(name, position({ h1: 'K', h6: 'k', b7: type.toUpperCase() }, black), `promotion ${type}`, (_board, moves) => {
        const prefix = s('b7') + s('b8');
        assert.deepEqual(moves.filter(move => move.startsWith(prefix)).sort(), ['b', 'n', 'q', 'r'].map(piece => prefix + piece));
      });
      boardAt(name, position({ h1: 'K', h8: 'k', c5: type.toUpperCase(), d5: 'p' }, black, { ep: 'd6' }), `EP ${type}`, (board, moves) => {
        assert.ok(moves.includes(s('c5') + s('d6')), `${name}: ${type}`);
        const epCapture = board.isCapture(s('c5') + s('d6'));
        assert.ok(board.push(s('c5') + s('d6')));
        assert.equal(pieceMap(board.fen()).has(s('d5')), !epCapture, `${name}: ${type}: quiet visits retain victims`);
        const quietDiagonal = name === 'Expanded' && type === 'a' || name === 'Experimental' && type === 'a';
        assert.equal(epCapture, !quietDiagonal, `${name}: ${type}: only overlapping quiet diagonals retain the victim`);
        remember(name, board, `after EP ${type}`);
      });
    }
  }
  // A normal initial double-step must create a real EP target in every section.
  for (const name of NAMES) for (const black of [false, true]) {
    const s = black ? reflect : square => square;
    boardAt(name, position({ h1: 'K', h8: 'k', d2: 'P', c4: 'p' }, black), 'ordinary initial double', board => {
      assert.ok(board.push(s('d2') + s('d4')));
      assert.equal(board.fen().split(' ')[3], s('d3'));
      const capture = s('c4') + s('d3');
      assert.ok(board.legalMoves().split(' ').includes(capture));
      assert.ok(board.push(capture)); assert.equal(pieceMap(board.fen()).has(s('d4')), false);
      remember(name, board, 'after ordinary initial EP');
    });
  }
});

test('all declared upgraded rooks keep ordinary castling and their custom identity after castling', () => {
  for (const name of ['LevelupChess', 'Expanded', 'Experimental']) for (const type of ['r', ...rookTypes(name)]) {
    for (const black of [false, true]) for (const target of ['c1', 'g1']) {
      const s = black ? reflect : square => square;
      boardAt(name, position({ a1: type.toUpperCase(), e1: 'K', h1: type.toUpperCase(), e8: 'k' }, black, { rights: 'KQ' }), `castle ${type}`, (board, moves) => {
        assert.ok(moves.includes(s('e1') + s(target)), `${name}: ${type}`);
        assert.ok(board.push(s('e1') + s(target)));
        assert.equal(pieceMap(board.fen()).get(s(target)), black ? 'k' : 'K');
        assert.equal(pieceMap(board.fen()).get(s(target === 'g1' ? 'f1' : 'd1')), black ? type : type.toUpperCase());
        remember(name, board, `after castle ${type}`);
      });
    }
  }
});

test('Wayfarer keeps its one-square quiet diagonal jump without gaining diagonal captures', () => {
  for (const black of [false, true]) {
    const s = black ? reflect : square => square;
    boardAt('LevelupChess', position({ a1: 'K', h7: 'k', d4: 'M' }, black), 'Wayfarer quiet diagonals', (_board, moves) => {
      assert.ok(moves.includes(s('d4') + s('c5'))); assert.ok(moves.includes(s('d4') + s('g7')));
    });
    boardAt('LevelupChess', position({ a1: 'K', h7: 'k', d4: 'M', c5: 'p', g7: 'p', d6: 'p' }, black), 'Wayfarer capture limits', (_board, moves) => {
      assert.ok(!moves.includes(s('d4') + s('c5'))); assert.ok(!moves.includes(s('d4') + s('g7')));
      assert.ok(moves.includes(s('d4') + s('d6')));
    });
  }
});

test('grants stay finite, nonroyal, nongrowing reserves with optional development and castling gates', () => {
  assert.equal(sections.Grants.gating, 'true'); assert.equal(sections.Grants.seirawanGating, 'true');
  assert.equal(sections.Grants.pieceDrops, 'false'); assert.equal(sections.Grants.capturesToHand, 'false');
  const grant = customs('Grants')[0].letter;
  for (const black of [false, true]) {
    const s = black ? reflect : square => square;
    boardAt('Grants', position({ b1: 'N', e1: 'K', e8: 'k' }, black, { rights: 'B', pocket: grant.toUpperCase() }), 'finite development gate', (board, moves) => {
      assert.ok(!moves.some(move => move.includes('@')));
      assert.ok(moves.includes(s('b1') + s('c3') + grant));
      assert.ok(board.push(s('b1') + s('c3') + grant));
      assert.equal(pocketLetters(board.fen()), '');
      assert.equal(pieceMap(board.fen()).get(s('b1')), black ? grant : grant.toUpperCase());
      remember('Grants', board, 'after finite gate');
    });
    boardAt('Grants', position({ a1: 'R', e1: 'K', h1: 'R', e8: 'k' }, black, { rights: 'KQ', pocket: grant.toUpperCase() }), 'castling gates', (_board, moves) => {
      assert.ok(moves.includes(s('e1') + s('g1'))); assert.ok(moves.includes(s('e1') + s('c1')));
      assert.ok(moves.some(move => move.startsWith(s('e1') + s('g1') + grant)));
      assert.ok(moves.some(move => move.startsWith(s('h1') + s('e1') + grant)));
    });
    const fields = position({ h1: 'K', h8: 'k', e2: grant.toUpperCase(), e3: 'r' }, black).split(' ');
    fields[1] = black ? 'w' : 'b';
    boardAt('Grants', fields.join(' '), 'captured grants disappear', (board, moves) => {
      const capture = s('e3') + s('e2'); assert.ok(moves.includes(capture)); assert.ok(board.push(capture));
      assert.equal(pieceMap(board.fen()).get(s('e2')), black ? 'R' : 'r');
      assert.equal(pocketLetters(board.fen()), ''); remember('Grants', board, 'after captured grant');
    });
  }
  boardAt('Grants', '', 'declined gate remains lost after a return', board => {
    for (const move of ['b1c3', 'g8f6', 'c3b1', 'f6g8']) assert.ok(board.push(move));
    const moves = board.legalMoves().split(' ');
    assert.ok(moves.includes('b1c3')); assert.ok(!moves.includes('b1c3' + grant));
    remember('Grants', board, 'after declined gate and return');
  });
  boardAt('Grants', position({ h1: 'K', b1: 'N', c2: 'k' }, false, { rights: 'B', pocket: grant.toUpperCase() }), 'checking gate remains legal', (board, moves) => {
    assert.ok(moves.includes('b1a3' + grant)); assert.ok(board.push('b1a3' + grant)); assert.equal(board.isCheck(), true);
    remember('Grants', board, 'after checking gate');
  });
  for (const body of customs('Grants')) {
    boardAt('Grants', position({ h1: 'K', h6: 'k', b7: body.letter.toUpperCase() }), `grant ${body.letter} cannot promote`, (_board, moves) => {
      assert.ok(moves.filter(move => move.startsWith('b7')).every(move => move.length === 4));
    });
  }
  const knightKing = customs('Grants').find(body => body.movement === 'KN');
  assert.ok(knightKing);
  boardAt('Grants', position({ h1: 'K', h8: 'k', d4: knightKing.letter.toUpperCase(), d8: 'r' }), 'nonroyal king grant may remain attacked', (_board, moves) => {
    assert.ok(moves.includes('d4d5'));
  });
});

test('the selected L6 Directional slider keeps its paths, controlled prior and ordinary royal king', () => {
  const selected = customs('Grants').find(body => body.letter === 'c');
  assert.deepEqual(selected, { slot: 'customPiece2', letter: 'c', movement: 'KfBbR' });
  assert.equal(sections.Grants.pieceValueMg, 'c:1722', 'only the selected grant has an explicit MG override');
  assert.equal(sections.Grants.pieceValueEg, 'c:1816', 'only the selected grant has an explicit EG override');
  assert.deepEqual(customs('Grants').filter(body => ['w', 'o', 't'].includes(body.letter))
    .map(body => [body.letter, body.movement]), [['w', 'FvW0sNsC'], ['o', 'FvW1sNsC'], ['t', 'FvW2sNsC']]);
  const expected = 'a7 b6 c3 c4 c5 d1 d2 d3 d5 e3 e4 e5 f6 g7 h8'.split(' ').sort();
  for (const black of [false, true]) {
    const s = black ? reflect : square => square;
    boardAt('Grants', position({ a1: 'K', h7: 'k', d4: 'C' }, black), 'selected L6 directional movement', (_board, moves) => {
      const destinations = moves.filter(move => move.startsWith(s('d4')))
        .map(move => black ? reflect(move.slice(2, 4)) : move.slice(2, 4)).sort();
      assert.deepEqual(destinations, expected);
    });
    for (const occupant of ['P', 'p']) {
      boardAt('Grants', position({ a1: 'K', h7: 'k', d4: 'C', c5: occupant, e5: occupant, d3: occupant }, black),
        `selected L6 ${occupant === 'P' ? 'friendly' : 'enemy'} path blockers`, (_board, moves) => {
          for (const target of ['b6', 'a7', 'f6', 'g7', 'h8', 'd2', 'd1']) assert.ok(!moves.includes(s('d4') + s(target)));
          for (const target of ['c5', 'e5', 'd3']) assert.equal(moves.includes(s('d4') + s(target)), occupant === 'p');
          assert.ok(moves.includes(s('d4') + s('d5')), 'ordinary king steps remain available');
        });
    }
    boardAt('Grants', position({ b1: 'N', e1: 'K', e8: 'k' }, black, { rights: 'B', pocket: 'C' }),
      'selected L6 optional gate', (board, moves) => {
        const develop = s('b1') + s('c3');
        assert.ok(moves.includes(develop)); assert.ok(moves.includes(develop + 'c'));
        assert.ok(!moves.some(move => move.includes('@')));
        assert.ok(board.push(develop + 'c'));
        assert.equal(pieceMap(board.fen()).get(s('b1')), black ? 'c' : 'C');
        assert.equal(pieceMap(board.fen()).get(s('e1')), black ? 'k' : 'K');
        assert.equal(pocketLetters(board.fen()), ''); assert.equal(board.fen().split(' ')[2], '-');
        remember('Grants', board, 'after selected L6 gate');
      });
    const capture = position({ h1: 'K', h8: 'k', e2: 'C', e3: 'r' }, black).split(' ');
    capture[1] = black ? 'w' : 'b';
    boardAt('Grants', capture.join(' '), 'selected L6 remains capturable and nonroyal', (board, moves) => {
      assert.ok(moves.includes(s('e3') + s('e2'))); assert.ok(board.push(s('e3') + s('e2')));
      assert.equal(pieceMap(board.fen()).get(s('h1')), black ? 'k' : 'K');
      assert.equal(pieceMap(board.fen()).get(s('e2')), black ? 'R' : 'r');
      assert.equal(pocketLetters(board.fen()), ''); remember('Grants', board, 'after selected L6 capture');
    });
  }
});

test('native and browser rules agree on all custom shapes and role/gating fixtures', { timeout: 120000 }, async t => {
  const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, process.platform === 'win32'
    ? 'stockfish/fairy-stockfish-levelup_x86-64.exe' : 'node_modules/.cache/levelup-native-values/stockfish');
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH to compare native rules.'); return; }
  let checked = 0;
  for (const name of NAMES) {
    for (const body of customs(name)) for (const black of [false, true]) {
      for (const blocked of [false, true]) boardAt(name, position({ a1: 'K', h7: 'k', d4: body.letter.toUpperCase(),
        ...(blocked ? { c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' } : {}) }, black),
      `custom ${body.letter} ${blocked ? 'blocked' : 'clear'}`, () => {});
    }
    const engine = new UciEngine({ path: executable, variantPath: FILE, variant: name, options: { threads: 1, hash: 16 } });
    try {
      await engine.start();
      if (name === 'Grants') {
        const values = await engine.pieceValues();
        for (const letter of ['C', 'c']) {
          for (const key of ['rawMg', 'captureMg', 'evalMg']) assert.equal(values.pieces[letter][key], 1722);
          for (const key of ['rawEg', 'captureEg', 'evalEg']) assert.equal(values.pieces[letter][key], 1816);
        }
      }
      for (const fixture of fixtures.values()) if (fixture.variant === name) {
        const board = new raw.Board(name, fixture.fen, false);
        try { assert.deepEqual(await engine.perft({ fen: board.fen() }), board.legalMoves().split(' ').filter(Boolean).sort(), `${name}: ${fixture.label}`); checked++; }
        finally { board.delete(); }
      }
    } finally { await engine.close(); }
  }
  console.log(`${checked} standalone sandbox native/browser positions agree. No games or searches collected.`);
});
