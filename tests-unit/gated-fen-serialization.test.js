'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { canonicalGatedFen, canonicalGatedRules } = require('../src/gated-fen');
const { createGatedRules } = require('../scripts/balance/grant-gating');
const { proveMate } = require('../scripts/puzzles/mate-proof');
const { pieceMap, placementFromMap } = require('../src/profile-fen');
const profile = require('../src/playable-v19-gated-launch-profile.json');

// Recorded failing Pegasus source position: mixed-4-20_d-e_b, after 58 plies.
// The proof branch g2g3 b7h1 captures White's last castling rook.
const ROOT = '1k1b4/rb3Q2/1p4p1/pF5p/3P3P/8/PP3PP1/2R1K2R[] w K - 0 30';
const NATIVE_EMPTY = '1k1b4/r4Q2/1p4p1/pF5p/3P3P/6P1/PP3P2/2R1K2b[] w  - 0 31';
const CAPTURED = NATIVE_EMPTY.replace(' w  - ', ' w - - ');
const executable = process.env.FAIRY_STOCKFISH_PATH || path.resolve(__dirname, '../node_modules/.cache/levelup-native-values/stockfish');
let rules;
test.before(async () => { rules = await createGatedRules({ profile }); });

function mirrorFen(fen) {
  const fields = fen.split(' '), pieces = new Map();
  for (const [square, type] of pieceMap(fen)) pieces.set(square[0] + (9 - Number(square[1])), type === type.toUpperCase() ? type.toLowerCase() : type.toUpperCase());
  fields[0] = placementFromMap(pieces) + '[]';
  fields[1] = fields[1] === 'w' ? 'b' : 'w';
  fields[2] = fields[2].split('').map(char => char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase()).join('');
  return fields.join(' ');
}

test('only the native empty-rights serialization is repaired, preserving EP and clocks', () => {
  assert.equal(canonicalGatedFen(NATIVE_EMPTY), CAPTURED);
  assert.equal(canonicalGatedFen(ROOT), ROOT);
  assert.equal(canonicalGatedFen(CAPTURED), CAPTURED);
  const ep = NATIVE_EMPTY.replace(' w  - 0 31', ' b  e3 7 42');
  assert.equal(canonicalGatedFen(ep), ep.replace(' b  e3 ', ' b - e3 '));
  const foreignRights = ROOT.replace(' w K ', ' w KK ');
  assert.equal(canonicalGatedFen(foreignRights), foreignRights, 'serialization repair does not invent legitimate rights');
});

test('a last-home-rook capture serializes six fields and reloads with identical legal moves for either color', () => {
  for (const mirrored of [false, true]) {
    const board = rules.createBoard(mirrored ? mirrorFen(ROOT) : ROOT);
    try {
      for (const move of mirrored ? ['g7g6', 'b2h8'] : ['g2g3', 'b7h1']) assert.ok(board.push(move), move);
      const serialized = board.fen();
      assert.equal(serialized.trim().split(/\s+/).length, 6);
      assert.equal(serialized.split(' ')[2], '-');
      if (!mirrored) assert.equal(serialized, CAPTURED);
      const reloaded = rules.createBoard(serialized);
      try { assert.deepEqual(reloaded.moves().sort(), board.moves().sort()); assert.equal(reloaded.fen(), serialized); }
      finally { reloaded.dispose(); }
    } finally { board.dispose(); }
  }
});

test('strict gated input validation still rejects malformed and forged rights', () => {
  for (const fen of [NATIVE_EMPTY, ROOT.replace(' w K ', ' w KK '), ROOT.replace(' w K ', ' w z ')]) {
    assert.throws(() => rules.createBoard(fen), /Invalid gated starting FEN rights/);
  }
  assert.throws(() => rules.createBoard(ROOT.replace(' w K ', ' w B ')), /original home-family/);
});

test('empty native rights do not move clocks into the repetition-position key', () => {
  const board = rules.createBoard(ROOT);
  try {
    for (const move of ['g2g3', 'b7h1']) assert.ok(board.push(move));
    for (let cycle = 0; cycle < 2; cycle++) for (const move of ['c1c2', 'h1g2', 'c2c1', 'g2h1']) assert.ok(board.push(move), move);
    assert.deepEqual(board.outcome(), { result: '1/2-1/2', reason: 'threefold-repetition' });
  } finally { board.dispose(); }
});

test('a compatibility wrapper canonicalizes old owned outputs without editing their rules or accepting bad input', () => {
  const calls = [], board = { fen() { return NATIVE_EMPTY; }, moves() { return ['e1d1']; }, dispose() { calls.push('disposed'); } };
  const old = { marker: 'frozen-owned-rules', createBoard(fen) {
    calls.push(fen); if (fen === NATIVE_EMPTY) throw new Error('Invalid gated starting FEN rights.'); return board;
  }, startingFen(...args) { calls.push(args); return NATIVE_EMPTY; } };
  const wrapped = canonicalGatedRules(old), adapted = wrapped.createBoard(ROOT);
  assert.equal(adapted.fen(), CAPTURED); assert.deepEqual(adapted.moves(), ['e1d1']);
  assert.equal(wrapped.startingFen('white', 'black'), CAPTURED);
  assert.equal(board.fen(), NATIVE_EMPTY, 'the captured implementation stays unchanged');
  assert.equal(wrapped.marker, old.marker);
  assert.throws(() => wrapped.createBoard(NATIVE_EMPTY), /Invalid gated starting/);
  adapted.dispose(); assert.ok(calls.includes('disposed'));
});

test('bounded mate proof visits the failing capture branch without malformed-FEN exceptions', { timeout: 20000 }, async () => {
  let capturedPositions = 0;
  const observed = { ...rules, createBoard(fen) { if (fen === CAPTURED) capturedPositions++; return rules.createBoard(fen); } };
  const proof = await proveMate({ rules: observed, initialFen: ROOT, solverColor: 'w', minMoves: 2, maxMoves: 2,
    preferredMoves: ['g2g3'], nodeLimit: 3000, timeLimitMs: 10000 });
  assert.ok(['proved', 'ambiguous', 'too-short', 'no-forced-mate', 'unproven'].includes(proof.status));
  assert.ok(capturedPositions > 0, 'the previously crashing child is actually cloned during the proof');
});

test('the playable facade serializes and round-trips the same last-rook capture', async () => {
  const { VariantGame, initVariantRules } = require('../dist/rules-node.cjs');
  await initVariantRules(profile.variant);
  const game = new VariantGame(ROOT, profile.variant), loaded = new VariantGame(undefined, profile.variant);
  try {
    assert.ok(game.move({ from: 'g2', to: 'g3' })); assert.ok(game.move({ from: 'b7', to: 'h1' }));
    assert.equal(game.fen(), CAPTURED);
    loaded.loadPgn(game.pgn()); assert.equal(loaded.fen(), CAPTURED);
    assert.deepEqual(loaded.moves().sort(), game.moves().sort());
  } finally { game.dispose(); loaded.dispose(); }
});

test('ordinary-movement relevance comparisons also retain canonical rights after a capture', async () => {
  const comparison = await require('../scripts/puzzles/variant-relevance').createOrdinaryRules(profile);
  const board = comparison.createBoard(ROOT);
  try {
    assert.ok(board.push('g2g3')); assert.ok(board.push('b7h1')); assert.equal(board.fen(), CAPTURED);
    const clone = comparison.createBoard(board.fen());
    try { assert.deepEqual(clone.moves().sort(), board.moves().sort()); } finally { clone.dispose(); }
  } finally { board.dispose(); }
});

test('native and WASM legal moves agree after normalizing the captured-rook position', { skip: !fs.existsSync(executable) }, async t => {
  const { UciEngine } = require('../scripts/balance/uci');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-gated-fen-parity-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const ini = path.join(directory, 'profile.ini'); fs.writeFileSync(ini, profile.config);
  const engine = new UciEngine({ path: executable, variantPath: ini, variant: profile.variant, options: { threads: 1, hash: 16 } });
  const board = rules.createBoard(CAPTURED);
  try {
    await engine.start(); assert.deepEqual((await engine.perft({ fen: CAPTURED })).sort(), board.moves().sort());
  } finally { board.dispose(); await engine.close(); }
});
