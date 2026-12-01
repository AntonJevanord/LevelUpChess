'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CAPACITIES, enumerateSixPointArmies, matchupCounts } = require('../scripts/balance/six-point-armies');

test('the requested six-point recipes contain 192 compositions and exclude both double-king additions', () => {
  const plan = enumerateSixPointArmies();
  assert.equal(plan.armies.length, 192);
  assert.deepEqual(plan.counts, { 'one-each-level': 181, 'king4-plus-level2': 5, 'king5-plus-level1': 5, king6: 1 });
  assert.equal(plan.unavailable.length, 37);
  assert.equal(plan.unavailable.filter(row => row.recipe === 'one-each-level').length, 35);
  assert.deepEqual(plan.unavailable.filter(row => row.recipe !== 'one-each-level').map(row => row.key).sort(), ['k1-k5', 'k2-k4']);
  assert.equal(new Set(plan.armies.map(row => row.key)).size, plan.armies.length);
  for (const army of plan.armies) {
    assert.equal(army.points, 6);
    const count = {};
    for (const purchase of army.purchases) count[purchase.family] = (count[purchase.family] || 0) + 1;
    for (const [family, total] of Object.entries(count)) assert.ok(total <= CAPACITIES[family]);
  }
  assert.ok(plan.armies.some(row => row.key === 'p1-p2-p3'), 'three different pawn upgrades have starting homes');
  for (const family of ['n', 'b', 'r', 'q', 'k']) assert.ok(!plan.armies.some(row => row.key === `${family}1-${family}2-${family}3`));
  assert.ok(!plan.armies.some(row => row.purchases.length === 2 && row.purchases.every(purchase => purchase.level === 3)),
    'two L3 purchases are outside this specifically requested recipe');
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.armies) && Object.isFrozen(plan.armies[0].purchases));
});

test('color-swapped legs fill both reciprocal matrix cells without playing ordered matchups twice', () => {
  assert.deepEqual(matchupCounts(192), { armies: 192, cases: 1, competitivePairings: 18336,
    competitiveGames: 36672, selfControlGames: 0, totalGames: 36672 });
  assert.equal(matchupCounts(192, { selfControls: 1 }).totalGames, 36864);
  assert.equal(matchupCounts(192, { selfControls: 2 }).totalGames, 37056);
  for (const cases of [8, 16, 32, 64]) assert.equal(matchupCounts(192, { cases }).competitiveGames, 36672 * cases);
  assert.deepEqual(matchupCounts(1), { armies: 1, cases: 1, competitivePairings: 0,
    competitiveGames: 0, selfControlGames: 0, totalGames: 0 });
  for (const [n, options] of [[0, {}], [1.5, {}], [192, { cases: 0 }], [192, { selfControls: 3 }], [Number.MAX_SAFE_INTEGER, {}]]) {
    assert.throws(() => matchupCounts(n, options));
  }
});
