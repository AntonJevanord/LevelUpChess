'use strict';

// Rules/preflight fixtures only. No scored engine games or live profile edits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDesignRegistry } = require('../scripts/balance/design-registry');
const { compileDesignProfile } = require('../scripts/balance/design-profile');
const { requireManualValues } = require('../scripts/balance/evaluation');
const { UciEngine } = require('../scripts/balance/uci');
const { pieceMap, pocketLetters } = require('../src/profile-fen');
const { POLICY, GRANTS, compileGatedProfile, createGatedRules } = require('../scripts/balance/grant-gating');
const ROOT = path.resolve(__dirname, '..');
const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, 'node_modules/.cache/levelup-native-values/stockfish');
const army = id => ({ reserve: [{ id, count: 1 }] });
const config = { schemaVersion: 3, comparisons: GRANTS.map(({ id }) => ({ armyA: army(id), armyB: army(id) })) };
const registry = createDesignRegistry(config);
// The unresolved L4-L6 priors below are visibly synthetic validation values.
// They check all six table overrides, not a proposed balance experiment.
const evaluation = { pieceValues: Object.fromEntries(GRANTS.map(grant => [grant.id,
  grant.knownSearchPrior || { mg: grant.cost * 100 + 7, eg: grant.cost * 100 + 9 }])) };
const profile = compileGatedProfile(registry, evaluation);
const type = id => registry.allocations.find(row => row.id === id).letter;
let rules;
test.before(async () => { rules = await createGatedRules({ profile }); });

test('gated compilation keeps six immutable movement bodies, explicit policy and historical drop profiles distinct', () => {
  assert.deepEqual(GRANTS.map(row => [row.cost, row.movement]), [[1, 'fWmfF'], [2, 'F'], [3, 'WD'], [4, 'K'], [5, 'KmN'], [6, 'K2']]);
  const ordinary = compileDesignProfile(registry, evaluation);
  assert.notEqual(profile.hash, ordinary.hash); assert.notEqual(profile.variant, ordinary.variant);
  assert.equal(profile.registryHash, ordinary.registryHash);
  assert.deepEqual(profile.evaluation, ordinary.evaluation);
  assert.deepEqual(profile.registry, ordinary.registry);
  assert.equal(profile.deployment.id, POLICY.id);
  assert.match(ordinary.config, /^pieceDrops = true$/m);
  assert.match(profile.config, /^pieceDrops = false$/m);
  assert.match(profile.config, /^gating = true$/m); assert.match(profile.config, /^seirawanGating = true$/m);
  assert.match(profile.config, /^capturesToHand = false$/m);
  assert.ok(!profile.capabilityProbes.some(row => /finite [wb] reserve deployment$/.test(row.name)));
  assert.equal(profile.capabilityProbes.filter(row => /development gate$/.test(row.name)).length, 12);
});

test('each numbered purchase keeps the royal king and one finite nonroyal grant, with optional same-turn gates', () => {
  for (const grant of GRANTS) {
    const letter = type(grant.id), upper = letter.toUpperCase();
    const fen = rules.startingFen(army(grant.id), army(grant.id));
    const board = rules.createBoard(fen);
    try {
      assert.equal(pieceMap(fen).size, 32); assert.equal(pieceMap(fen).get('e1'), 'K'); assert.equal(pieceMap(fen).get('e8'), 'k');
      assert.equal(pocketLetters(fen), upper + letter);
      assert.equal(fen.split(' ')[2], 'KQBCDFGkqbcdfg');
      assert.equal(board.moves().length, 24); assert.ok(!board.moves().some(move => move.includes('@')));
      assert.ok(board.moves().includes('b1c3')); assert.ok(board.moves().includes(`b1c3${letter}`));
      assert.ok(board.push(`b1c3${letter}`));
      assert.equal(board.turn(), 'b'); assert.equal(pieceMap(board.fen()).get('c3'), 'N');
      assert.equal(pieceMap(board.fen()).get('b1'), upper); assert.equal(pocketLetters(board.fen()), letter);
      assert.equal(pieceMap(board.fen()).get('e1'), 'K'); assert.equal(pieceMap(board.fen()).size, 33);
    } finally { board.dispose(); }
    const whiteOnly = rules.startingFen(army(grant.id), {});
    assert.equal(whiteOnly.split(' ')[2], 'KQBCDFGkq');
  }
  assert.throws(() => rules.startingFen({ reserve: [{ id: GRANTS[0].id, count: 2 }] }, {}), /at most one/);
  assert.throws(() => rules.startingFen({ reserve: [{ id: GRANTS[0].id, count: 1 }, { id: GRANTS[1].id, count: 1 }] }, {}), /at most one/);
  assert.throws(() => rules.startingFen({ upgrades: { e1: GRANTS[0].id }, reserve: [{ id: GRANTS[1].id, count: 1 }] }, {}), /at most one/);
});

test('declined gates disappear, checking gates stay legal, castling has both gate forms and captures never refill a pocket', () => {
  const warden = GRANTS[2].id, letter = type(warden), upper = letter.toUpperCase();
  const board = rules.createBoard(rules.startingFen(army(warden), army(warden)));
  try {
    for (const move of ['b1c3', 'g8f6', 'c3b1', 'f6g8']) assert.ok(board.push(move));
    assert.ok(board.moves().includes('b1c3')); assert.ok(!board.moves().includes(`b1c3${letter}`));
    assert.ok(!board.fen().split(' ')[2].includes('B')); assert.equal(pocketLetters(board.fen()), upper + letter);
  } finally { board.dispose(); }
  const checking = rules.createBoard(`8/8/8/8/8/8/8/1N1k3K[${upper}] w B - 0 1`);
  try {
    assert.ok(checking.moves().includes(`b1a3${letter}`));
    assert.match(checking.san(`b1a3${letter}`), /\+$/);
    assert.ok(checking.push(`b1a3${letter}`));
  } finally { checking.dispose(); }
  for (const move of [`e1g1${letter}`, `h1e1${letter}`]) {
    const castle = rules.createBoard(`r3k2r/8/8/8/8/8/8/R3K2R[${upper}${letter}] w KQkq - 0 1`);
    try {
      assert.ok(castle.moves().includes('e1g1')); assert.ok(castle.moves().includes('e1c1')); assert.ok(castle.moves().includes(move));
      assert.ok(castle.push(move)); assert.equal(pieceMap(castle.fen()).get('g1'), 'K');
      assert.equal(pieceMap(castle.fen()).get('f1'), 'R'); assert.equal(pocketLetters(castle.fen()), letter);
      assert.equal(pieceMap(castle.fen()).get(move.startsWith('e1') ? 'e1' : 'h1'), upper);
    } finally { castle.dispose(); }
  }
  const captured = rules.createBoard(`4k3/8/8/8/8/4r3/4${upper}3/4K3[] b - - 0 1`);
  try { assert.ok(captured.push('e3e2')); assert.equal(pocketLetters(captured.fen()), ''); assert.ok(!pieceMap(captured.fen()).has('e3')); }
  finally { captured.dispose(); }
  const lostHome = rules.createBoard(`1r2k3/8/8/8/8/8/8/1N2K3[${upper}] b B - 0 1`);
  try {
    assert.ok(lostHome.push('b8b1')); assert.equal(lostHome.fen().split(' ')[2], '-');
    assert.equal(pocketLetters(lostHome.fen()), upper);
    assert.ok(lostHome.moves().every(move => move.length === 4));
  } finally { lostHome.dispose(); }
});

test('a moved royal king can round-trip with other surviving gates while malformed home rights are rejected', () => {
  const letter = type(GRANTS[2].id), upper = letter.toUpperCase();
  const board = rules.createBoard(`rnbqk2r/pppppppp/8/8/8/8/PPPPPPPP/RNBQK2R[${upper}${letter}] w KQBCDkqbcd - 0 1`);
  try {
    assert.ok(board.push('e1g1')); assert.equal(pieceMap(board.fen()).get('g1'), 'K');
    assert.match(board.fen().split(' ')[2], /BCD/);
    const roundTrip = rules.createBoard(board.fen());
    try { assert.deepEqual(roundTrip.moves().sort(), board.moves().sort()); }
    finally { roundTrip.dispose(); }
  } finally { board.dispose(); }
  for (const fen of [
    `4k3/8/8/8/8/8/8/4K3[${upper}] w B - 0 1`,
    `4k3/8/8/8/8/8/8/1B2K3[${upper}] w B - 0 1`,
    `4k3/8/8/8/8/8/8/1n2K3[${upper}] w B - 0 1`,
    `4k3/8/8/8/8/8/8/1N2K3[${upper}] w BB - 0 1`,
    `4k3/8/8/8/8/8/8/4${type(GRANTS[3].id).toUpperCase()}2K[] w E - 0 1`,
  ]) assert.throws(() => rules.createBoard(fen), /gate|gated/i);
});

test('native and browser legal inventories agree on all grant movements, gate transitions, castling forms and all six value tables', { timeout: 120000 }, async t => {
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for native gated-rule validation.'); return; }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-gated-grants-'));
  const variantPath = path.join(directory, 'gated.ini'); fs.writeFileSync(variantPath, profile.config);
  const engine = new UciEngine({ path: executable, variantPath, variant: profile.variant, options: { skill: 20, threads: 1, hash: 16 } });
  let checked = 0;
  const parity = async board => {
    const moves = board.moves().sort(); assert.ok(moves.every(move => /^(?:[a-h][1-8][a-h][1-8][a-z]?)$/.test(move)));
    assert.deepEqual(await engine.perft({ fen: board.fen() }), moves); checked++;
  };
  try {
    await engine.start(); await requireManualValues(engine, profile);
    for (const grant of GRANTS) {
      const letter = type(grant.id), upper = letter.toUpperCase();
      const board = rules.createBoard(rules.startingFen(army(grant.id), army(grant.id)));
      try {
        await parity(board);
        assert.ok(board.push(`b1c3${letter}`)); await parity(board);
        assert.ok(board.push(`g8f6${letter}`)); await parity(board);
        const roundTrip = rules.createBoard(board.fen());
        try { assert.deepEqual(roundTrip.moves().sort(), board.moves().sort()); await parity(roundTrip); }
        finally { roundTrip.dispose(); }
      } finally { board.dispose(); }
      for (const side of ['w', 'b']) {
        const castle = rules.createBoard(`r3k2r/8/8/8/8/8/8/R3K2R[${upper}${letter}] ${side} KQkq - 0 1`);
        try { await parity(castle); }
        finally { castle.dispose(); }
      }
    }
    for (const probe of profile.capabilityProbes) {
      const board = rules.createBoard(probe.fen);
      try { await parity(board); } finally { board.dispose(); }
    }
    const letter = type(GRANTS[2].id), upper = letter.toUpperCase();
    for (const fen of [
      `8/8/8/8/8/8/8/1N1k3K[${upper}] w B - 0 1`,
      `1r2k3/8/8/8/8/8/8/1N2K3[${upper}] b B - 0 1`,
    ]) {
      const board = rules.createBoard(fen);
      try { await parity(board); }
      finally { board.dispose(); }
    }
    const movedKing = rules.createBoard(`rnbqk2r/pppppppp/8/8/8/8/PPPPPPPP/RNBQK2R[${upper}${letter}] w KQBCDkqbcd - 0 1`);
    try { assert.ok(movedKing.push('e1g1')); await parity(movedKing); }
    finally { movedKing.dispose(); }
    assert.ok(checked >= 60);
    console.log(`${checked} native/WASM gated-grant positions agreed. No games collected.`);
  } finally { await engine.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});
