'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { build } = require('esbuild');
const { rulesBuildOptions } = require('../scripts/rules-build');
const options = require('../src/design-options');
const setup = require('../src/design-setup');
const { pieceMap, pocketLetters } = require('../src/profile-fen');
const { GRANTS, LIBRARIES } = require('../src/gated-roster-v19');
const { UciEngine } = require('../scripts/balance/uci');
const profiles = options.PLAYABLE_PROFILES.filter(options.isGatedProfile);
let api, directory;
test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-gated-playable-'));
  const outfile = path.join(directory, 'api.cjs');
  await build({ ...rulesBuildOptions(), bundle: true, platform: 'node', format: 'cjs', outfile,
    stdin: { contents: "export * from './src/variant-game.js'; export * from './src/saved-games.js';",
      resolveDir: path.resolve(__dirname, '..'), loader: 'js' } });
  api = require(outfile);
  for (const profile of profiles) await api.initVariantRules(profile.variant);
});
test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
const grantLetter = (profile, level = 6) => profile.registry.allocations.find(row => row.id === GRANTS.find(row => row.cost === level).id).letter;
function game(t, profile = profiles[0], fen) {
  const value = new api.VariantGame(fen, profile.variant); t.after(() => value.dispose()); return value;
}
function configured(profile, white = 1, black = 6) {
  const choices = setup.defaultDesignChoices(profile);
  choices.e1 = GRANTS.find(row => row.cost === white).id; choices.e8 = GRANTS.find(row => row.cost === black).id;
  return setup.designSetupFromChoices(choices, 9, profile);
}

test('the launch roster and three workshops expose every named grant within the custom-type limit', () => {
  assert.equal(profiles.length, 4); assert.deepEqual(profiles.map(row => row.libraryId), LIBRARIES.map(row => row.id));
  assert.equal(profiles[0].registry.definitions.length, 18);
  assert.deepEqual(profiles[0].registry.definitions.filter(row => row.family === 'king').map(row => row.level).sort((a, b) => a - b), [1, 4, 6]);
  for (const profile of profiles.slice(1)) {
    assert.equal(profile.registry.definitions.length, 14);
    const grants = options.getDesignOptions(profile.variant).filter(row => row.family === 'king').sort((a, b) => a.level - b.level);
    assert.deepEqual(grants.map(row => row.name), ['Vizier', 'Harrier', 'Warden', 'Manticore', 'Bastion', 'Chimera', 'Centaur', 'Archbishop', 'Queen']);
    assert.ok(grants.every(row => /original back-rank/.test(row.description) && !/drop it/.test(row.description)));
  }
  const catalogue = require('../src/design-catalog');
  assert.ok(GRANTS.every(row => catalogue.getDesign(row.id) === undefined), 'private selected grants do not rewrite historical catalogues');
});

test('setup keeps both royal kings and one named finite grant, all gates and exact recoverable choices', t => {
  for (const profile of profiles.slice(1)) for (const grant of GRANTS) {
    const initial = configured(profile, grant.cost, grant.cost), value = game(t, profile, initial.fen);
    assert.equal(value.get('e1').type, 'k'); assert.equal(value.get('e8').type, 'k');
    assert.equal(pocketLetters(initial.fen).length, 2); assert.match(initial.fen, / KQBCDFGkqbcdfg /);
    assert.deepEqual(setup.loadDesignSetup(initial.fen, profile), initial.choices);
    assert.equal(initial.costs.w, grant.cost); assert.equal(initial.costs.b, grant.cost);
    assert.equal(value.moves({ drop: grantLetter(profile, grant.cost), verbose: true }).length, 0);
  }
  const choices = setup.defaultDesignChoices(profiles[0]);
  choices.e1 = GRANTS.find(row => row.cost === 6).id; choices.a2 = 'pawn.blue@5';
  assert.throws(() => setup.designSetupFromChoices(choices, 6, profiles[0]), /Budget exceeded/);
});

test('development gates preserve exact UCI, consume the reserve and undo transactionally; declined gates stay lost', t => {
  const profile = profiles[0], initial = configured(profile), value = game(t, profile, initial.fen);
  const type = grantLetter(profile, 1), gate = value.moves({ square: 'b1', verbose: true }).find(row => row.to === 'c3' && row.gate === type);
  assert.ok(gate); assert.equal(gate.promotion, undefined); assert.equal(gate.gateSquare, 'b1');
  const before = value.fen(); value.move({ uci: gate.uci });
  assert.equal(value.get('b1').type, type); assert.equal(value.get('e1').type, 'k');
  assert.equal(pocketLetters(value.fen()).length, 1); assert.equal(value.history({ verbose: true })[0].gate, type);
  const restored = game(t, profile, value.fen()); assert.equal(restored.fen(), value.fen());
  assert.equal(value.undo().uci, gate.uci); assert.equal(value.fen(), before);
  for (const uci of ['b1c3', 'g8f6', 'c3b1', 'f6g8']) value.move({ uci });
  assert.ok(value.moves({ square: 'b1', verbose: true }).every(row => !row.gate));
  assert.equal(pocketLetters(value.fen()).length, 2);
});

test('king- and rook-square castling gates normalize the king move while preserving their distinct UCI aliases', t => {
  const profile = profiles[0], type = grantLetter(profile);
  for (const black of [false, true]) {
    const rank = black ? '8' : '1', turn = black ? 'b' : 'w', pocket = black ? type : type.toUpperCase();
    const fen = `r3k2r/8/8/8/8/8/8/R3K2R[${pocket}] ${turn} KQkq - 0 1`;
    for (const [raw, destination, gateFile] of [['eg', 'g', 'e'], ['he', 'g', 'h'], ['ec', 'c', 'e'], ['ae', 'c', 'a']]) {
      const value = game(t, profile, fen), uci = raw[0] + rank + raw[1] + rank + type;
      const move = value.moves({ square: 'e' + rank, verbose: true }).find(row => row.uci === uci);
      assert.ok(move, uci); assert.equal(move.from, 'e' + rank); assert.equal(move.to, destination + rank);
      assert.equal(move.gateSquare, gateFile + rank); assert.equal(move.promotion, undefined); assert.equal(move.captured, undefined);
      assert.ok(!value.moves({ square: 'h' + rank, verbose: true }).some(row => row.uci === uci && raw[0] === 'h'));
      value.move({ uci }); assert.equal(value.get(destination + rank).type, 'k');
      assert.equal(value.get(gateFile + rank).type, type); assert.equal(pocketLetters(value.fen()), '');
      assert.equal(value.undo().uci, uci); assert.equal(value.fen(), fen);
    }
  }
});

test('saved games and PGN retain gated histories, castling aliases and setup without treating gates as promotions', async t => {
  const profile = profiles[0], initial = configured(profile), value = game(t, profile, initial.fen);
  const gate = value.moves({ square: 'b1', verbose: true }).find(row => row.to === 'c3' && row.gate);
  value.move({ uci: gate.uci }); value.move({ from: 'e7', to: 'e5' });
  const saved = api.makeSave(value, { opponent: 'local', humanSide: 'w', difficulty: 'medium', flipped: false, upgradeBudget: 9 });
  assert.deepEqual(saved.setup.choices, initial.choices); assert.match(saved.pgn, /Nc3\//);
  const restored = await api.parseSave(JSON.stringify(saved)); t.after(() => restored.game.dispose());
  assert.equal(restored.game.fen(), value.fen()); assert.equal(restored.game.history({ verbose: true })[0].uci, gate.uci);
  const pgn = await api.parsePgn(value.pgn()); t.after(() => pgn.dispose()); assert.equal(pgn.fen(), value.fen());
  const type = grantLetter(profile), castled = game(t, profile, `r3k2r/8/8/8/8/8/8/R3K2R[${type.toUpperCase()}] w KQkq - 0 1`);
  castled.move({ uci: 'h1e1' + type });
  const castlePgn = await api.parsePgn(castled.pgn()); t.after(() => castlePgn.dispose());
  assert.equal(castlePgn.fen(), castled.fen()); assert.equal(castlePgn.history({ verbose: true })[0].uci, 'h1e1' + type);
});

test('gating FEN guards reject forged home rights and duplicate grants but preserve genuine partially spent rights', t => {
  const profile = profiles[0], type = grantLetter(profile), start = configured(profile).fen;
  assert.throws(() => new api.VariantGame(start.replace('BCDFG', 'BBCDFG'), profile.variant), /home-family|rights|Invalid/);
  assert.throws(() => new api.VariantGame(start.replace('RNBQKBNR[', 'R1BQKBNR['), profile.variant), /home-family|Invalid/);
  assert.throws(() => new api.VariantGame(start.replace('[', '[' + type.toUpperCase()), profile.variant), /only one/);
  const value = game(t, profile, start); value.move({ from: 'b1', to: 'c3' });
  const loaded = game(t, profile, value.fen()); assert.equal(loaded.fen(), value.fen());
});

test('native and playable rules agree on all nine grants, starting armies and gated castling', { timeout: 120000 }, async t => {
  const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(__dirname, '../node_modules/.cache/levelup-native-values/stockfish');
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for native gated playable checks.'); return; }
  let checked = 0;
  for (const profile of profiles) {
    const file = path.join(directory, profile.libraryId + '.ini'); fs.writeFileSync(file, profile.config);
    const engine = new UciEngine({ path: executable, variantPath: file, variant: profile.variant, options: { skill: 20, threads: 1, hash: 16 } });
    try {
      await engine.start();
      const initial = configured(profile), cases = [initial.fen];
      for (const allocation of profile.registry.allocations) if (profile.definitionsByLetter[allocation.letter].family === 'king') {
        cases.push(`8/7k/8/8/3${allocation.letter.toUpperCase()}4/8/8/K7 w - - 0 1`,
          `r3k2r/8/8/8/8/8/8/R3K2R[${allocation.letter.toUpperCase()}] w KQkq - 0 1`);
      }
      for (const fen of cases) {
        const value = game(t, profile, fen);
        assert.deepEqual((await engine.perft({ fen })).sort(), value.moves({ verbose: true }).map(row => row.uci).sort()); checked++;
      }
      const values = await engine.pieceValues();
      for (const grant of GRANTS) {
        const allocation = profile.registry.allocations.find(row => row.id === grant.id); if (!allocation) continue;
        for (const letter of [allocation.letter, allocation.letter.toUpperCase()]) {
          assert.equal(values.pieces[letter].evalMg, grant.prior.mg); assert.equal(values.pieces[letter].evalEg, grant.prior.eg);
        }
      }
    } finally { await engine.close(); }
  }
  console.log(`${checked} native/playable gated profile positions agree.`);
});
