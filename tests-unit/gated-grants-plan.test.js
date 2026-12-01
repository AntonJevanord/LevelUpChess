'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const planTools = require('../scripts/balance/gated-grants-plan');
const release = require('../src/release-roster-v19');
const roster = require('../src/designs-v19-expanded');
const { getDesign } = require('../src/design-catalog');

test('six gated grant baskets contain 129 distinct comparisons and 258 disjoint physical-color games', () => {
  const plan = planTools.buildPlan();
  assert.equal(plan.format, 'levelup-gated-grants-pilot-plan-001');
  assert.deepEqual(plan.groups.map(group => group.comparisons.length), [5, 19, 29, 38, 24, 14]);
  assert.equal(plan.comparisonCount, 129); assert.equal(plan.scheduledGames, 258);
  assert.equal(new Set(plan.schedule.map(game => game.id)).size, 258);
  assert.equal(new Set(plan.schedule.map(game => game.pairId)).size, 129);
  for (const group of plan.groups) for (const comparison of group.comparisons) {
    assert.equal(comparison.boardPieces.reduce((sum, body) => sum + body.level, 0), group.grant.cost);
    assert.equal(comparison.upgradePoints, group.grant.cost);
    assert.equal(comparison.grantArmy.reserve.length, 1); assert.equal(comparison.grantArmy.reserve[0].count, 1);
    assert.equal(comparison.grantArmy.reserve[0].id, group.grant.id);
    assert.equal(Object.keys(comparison.grantArmy.upgrades).length, 0);
    assert.deepEqual(comparison.boardArmy.reserve, []); assert.deepEqual(comparison.boardArmy.remove, []);
    assert.equal(Object.keys(comparison.boardArmy.upgrades).length, comparison.boardPieces.length);
    assert.ok(comparison.boardPieces.every(body => release.includes(body.id, body.level)));
    assert.ok(comparison.boardPieces.filter(body => body.family === 'queen').length <= 1);
    const games = group.schedule.filter(game => game.comparisonId === comparison.id);
    assert.deepEqual(games.map(game => game.aColor), ['w', 'b']);
    assert.ok(games.every(game => game.openingId === 'start' && game.openingMoves.length === 0));
  }
  assert.deepEqual(plan.settings, { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
});

test('every group preserves sixteen semantic types and all explicit board/grant search priors', () => {
  const plan = planTools.buildPlan();
  for (const group of plan.groups) {
    assert.equal(group.registry.definitions.length, 16); assert.equal(group.registry.allocations.length, 16);
    assert.equal(Object.keys(group.profile.evaluation.pieceValues).length, 16);
    const bodies = new Map(group.registry.definitions.map(body => [body.id, body]));
    for (const board of release.BODIES) {
      assert.equal(bodies.get(board.id).movement, getDesign(board.id).movement);
      const expected = roster.ALL_BODIES.find(body => body.id === board.id).prior;
      assert.deepEqual(group.profile.evaluation.pieceValues[board.id], expected);
    }
    assert.deepEqual(group.profile.evaluation.pieceValues[group.grant.id], group.grant.searchPrior);
    assert.match(group.profile.config, /^gating = true$/m); assert.match(group.profile.config, /^seirawanGating = true$/m);
    assert.match(group.profile.config, /^pieceDrops = false$/m);
    assert.equal(group.profile.deployment.oneGrantPerArmy, true);
    assert.equal(group.grant.priorStatus, group.grant.cost <= 3 ? 'historical-search-prior' : 'provisional-cost-scaled-warden');
  }
  assert.deepEqual(plan.groups.map(group => group.grant.searchPrior), [
    { mg: 152, eg: 183 }, { mg: 373, eg: 416 }, { mg: 563, eg: 635 },
    { mg: 751, eg: 847 }, { mg: 938, eg: 1058 }, { mg: 1126, eg: 1270 },
  ]);
  const { hash, ...declaration } = plan;
  assert.equal(hash, createHash('sha256').update(JSON.stringify(declaration)).digest('hex'));
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.groups[0].comparisons));
});

test('same-family packages use two ordinary homes with higher-tier purchase first', () => {
  for (const family of ['pawn', 'knight', 'bishop', 'rook']) {
    const one = release.tier(1).find(body => body.family === family), three = release.tier(3).find(body => body.family === family);
    const homes = planTools.HOMES[family], army = planTools.boardArmy([one, three]);
    assert.equal(army.upgrades[homes[0]], three.id); assert.equal(army.upgrades[homes[1]], one.id);
    assert.deepEqual(army, planTools.boardArmy([three, one]));
  }
  assert.throws(() => planTools.boardArmy([release.tier(1).find(body => body.family === 'queen'), release.tier(3).find(body => body.family === 'queen')]));
  assert.throws(() => planTools.boardArmy([]));
});
