'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
const { TRIALS, NEW_DEFINITIONS } = require('../src/balance-designs-grant-screen');
const release = require('../src/release-roster-v19');
const { getDesign } = require('../src/design-catalog');
const ROOT = path.resolve(__dirname, '..');
let directory, overlayDirectory, isolated, plan;
test.before(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-screen-plan-'));
  const overlay = ensureGatedOverlay({ root: ROOT, cacheDirectory: path.join(directory, 'cache'),
    name: 'grant-design-screen-v19-001', entryFile: 'scripts/grant-design-screen.js',
    definitionFile: 'src/balance-designs-grant-screen.js' });
  overlayDirectory = overlay.directory;
  isolated = require(path.join(overlayDirectory, 'scripts/balance/grant-design-screen-plan'));
  plan = isolated.buildPlan();
});
test.after(() => { if (directory) fs.rmSync(directory, { recursive: true, force: true }); });

test('eighteen full-move/capture grant hypotheses remain separate from the active catalog', () => {
  assert.equal(TRIALS.length, 18);
  assert.equal(NEW_DEFINITIONS.length, 18);
  assert.deepEqual(TRIALS.map(trial => trial.movement), [
    'fFfW', 'F', 'fsNbN', 'FsW', 'sWsnN', 'fhNbF', 'WD', 'K', 'C',
    'FvWsN', 'fhNbK2', 'nNnD', 'ND', 'NA', 'KD', 'KN', 'KDA', 'NFA',
  ]);
  for (const trial of TRIALS) {
    assert.equal(getDesign(trial.id), undefined);
    assert.ok(!/[mc]/.test(trial.movement), 'full moves and captures are a deliberate constraint');
    assert.equal(NEW_DEFINITIONS.find(body => body.id === trial.id).placement, 'reserve');
  }
  assert.ok(Object.isFrozen(TRIALS) && Object.isFrozen(NEW_DEFINITIONS));
});

test('the screen has ninety comparisons and 360 distinct opening/color pairs without repeated games', () => {
  assert.equal(plan.format, 'levelup-grant-design-screen-plan-001');
  assert.equal(plan.comparisonCount, 90); assert.equal(plan.scheduledGames, 720);
  assert.equal(new Set(plan.schedule.map(game => game.id)).size, 720);
  assert.equal(new Set(plan.schedule.map(game => game.pairId)).size, 360);
  assert.deepEqual(plan.settings, { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
  assert.deepEqual(plan.openingProtocol.forcedPliesByCase, { start: 0, 'open-e-pawns': 2, 'open-d-pawns': 2, 'open-g-pawns': 2 });
  for (let cost = 1; cost <= 6; cost++) {
    const groups = plan.groups.filter(group => group.grant.cost === cost);
    assert.equal(groups.length, 3);
    const basket = group => group.comparisons.map(row => ({ kind: row.kind, boardArmy: row.boardArmy }));
    groups.forEach(group => assert.deepEqual(basket(group), basket(groups[0])));
    for (const group of groups) {
      assert.equal(group.comparisons.length, 5); assert.equal(group.schedule.length, 40);
      for (const comparison of group.comparisons) {
        assert.equal(comparison.boardPieces.reduce((sum, body) => sum + body.level, 0), cost);
        assert.equal(comparison.boardPieces.filter(body => body.family === 'queen').length <= 1, true);
        assert.ok(comparison.boardPieces.every(body => release.includes(body.id, body.level)));
        assert.equal(comparison.grantArmy.reserve[0].count, 1);
        assert.equal(Object.keys(comparison.grantArmy.upgrades).length, 0);
        assert.deepEqual(comparison.boardArmy.reserve, []);
        for (const opening of plan.openings) {
          const games = group.schedule.filter(game => game.comparisonId === comparison.id && game.openingId === opening.id);
          assert.deepEqual(games.map(game => game.aColor), ['w', 'b']);
          assert.equal(games[0].pairId, games[1].pairId);
          games.forEach(game => assert.deepEqual(game.openingMoves, opening.moves));
        }
      }
    }
    if (cost >= 4) {
      const families = groups[0].comparisons.flatMap(row => row.boardPieces.map(body => body.family));
      for (const family of isolated.FAMILIES) assert.equal(families.filter(value => value === family).length, 2);
    }
  }
});

test('private sixteen-type profiles preserve frozen board values and apply receipt-based grant priors', () => {
  const { priors, source } = isolated.readPriors();
  assert.equal(source.sha256, isolated.VALUE_SHA256);
  for (const group of plan.groups) {
    assert.equal(group.registry.definitions.length, 16);
    assert.equal(group.registry.allocations.length, 16);
    assert.equal(group.registry.definitions.filter(body => body.placement === 'reserve').length, 1);
    assert.deepEqual(group.profile.evaluation.pieceValues[group.grant.id], priors[group.grant.id]);
    assert.equal(group.grant.priorStatus, 'frozen-native-movement-heuristic');
    assert.match(group.profile.config, /^pieceDrops = false$/m);
    assert.match(group.profile.config, /^gating = true$/m);
    assert.match(group.profile.config, /^seirawanGating = true$/m);
    assert.ok(group.profile.capabilityProbes.some(probe => probe.name.includes('knight-home activation')));
    for (const body of plan.roster.bodies) assert.deepEqual(group.profile.evaluation.pieceValues[body.id], body.prior);
  }
  assert.deepEqual(plan.groups.find(group => group.grant.movement === 'WD').grant.searchPrior, { mg: 773, eg: 866 });
  assert.deepEqual(plan.groups.find(group => group.grant.movement === 'fhNbK2').grant.searchPrior, { mg: 717, eg: 772 });
  const { hash, ...declaration } = plan;
  assert.equal(hash, createHash('sha256').update(JSON.stringify(declaration)).digest('hex'));
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.groups[0].profile.capabilityProbes));
});

test('the new screen leaves the six-group original pilot declaration byte-identical', () => {
  const old = require('../scripts/balance/gated-grants-plan').buildPlan();
  const oldInOverlay = require(path.join(overlayDirectory, 'scripts/balance/gated-grants-plan.js')).buildPlan();
  assert.equal(old.hash, oldInOverlay.hash);
  assert.deepEqual(old.groups.map(group => group.grant.searchPrior), [
    { mg: 152, eg: 183 }, { mg: 373, eg: 416 }, { mg: 563, eg: 635 },
    { mg: 751, eg: 847 }, { mg: 938, eg: 1058 }, { mg: 1126, eg: 1270 },
  ]);
  assert.equal(old.scheduledGames, 258);
});
