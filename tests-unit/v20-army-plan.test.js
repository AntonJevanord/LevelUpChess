'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
let directory, plan, plans;
test.before(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-v20-army-plan-'));
  const overlay = ensureGatedOverlay({ root: path.resolve(__dirname, '..'), cacheDirectory: path.join(directory, 'cache'),
    name: 'army-panel-v20-001', entryFile: 'scripts/v20-armies.js', definitionFile: 'src/balance-designs-v20-armies.js' });
  plans = require(path.join(overlay.directory, 'scripts/balance/v20-army-plan'));
  plan = plans.buildPlan();
});
test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

test('the exact six-point recipe has 192 capacity-valid armies and 18,336 nonduplicated opponent pairs', () => {
  assert.equal(plan.armies.length, 192); assert.equal(plan.pairs.length, 18336); assert.equal(plan.gamesPerCase, 36672);
  assert.deepEqual(plan.compositionCounts, { 'one-each-level': 181, 'king4-plus-level2': 5, 'king5-plus-level1': 5, king6: 1 });
  const keys = new Set();
  for (const army of plan.armies) {
    assert.equal(army.points, 6); assert.equal(army.purchases.reduce((sum, row) => sum + row.level, 0), 6);
    assert.ok(army.army.reserve.length <= 1); assert.deepEqual(army.army.remove, []);
    assert.equal(Object.keys(army.army.upgrades).length + army.army.reserve.length, army.purchases.length);
    assert.ok(!Object.hasOwn(army.army.upgrades, 'e1'));
  }
  for (const pair of plan.pairs) {
    assert.ok(pair.a < pair.b); const key = pair.a + ':' + pair.b; assert.ok(!keys.has(key)); keys.add(key);
  }
  assert.equal(plan.groups.length, 22);
  for (const group of plan.groups) {
    assert.ok(group.grantIds.length <= 2); assert.ok(group.registry.definitions.length <= 17);
    assert.deepEqual(group.profile.roles.royalTypes, ['k']);
    assert.match(group.profile.config, /^seirawanGating = true$/m);
  }
  const { hash, ...declaration } = plan;
  assert.equal(hash, createHash('sha256').update(JSON.stringify(declaration)).digest('hex'));
  assert.ok(Object.isFrozen(plan));
});

test('duplicate-family purchases use existing homes with the largest purchase first', () => {
  const pawns = plan.armies.find(army => army.purchases.length === 3 && army.purchases.every(row => row.family === 'pawn'));
  assert.deepEqual(Object.keys(pawns.army.upgrades), ['c2', 'e2', 'g2']);
  const selected = new Map(pawns.purchases.map(row => [row.id, row.level]));
  assert.deepEqual(Object.values(pawns.army.upgrades).map(id => selected.get(id)), [3, 2, 1]);
  assert.ok(!plan.armies.some(army => army.purchases.filter(row => row.family === 'queen').length > 1));
  assert.ok(!plan.armies.some(army => army.purchases.filter(row => row.family === 'king').length > 1));
  const noGrant = plan.groups.find(row => row.id === 'g-none');
  assert.equal(noGrant.grantIds.length, 0); assert.equal(noGrant.profileGrantIds.length, 1);
  for (const pair of plan.pairs.filter(row => row.groupId === 'g-none')) {
    assert.equal(plan.armies[pair.a].army.reserve.length, 0); assert.equal(plan.armies[pair.b].army.reserve.length, 0);
  }
});

test('all 64 shared cases preserve the untouched start and avoid every possible upgraded pawn file', () => {
  assert.deepEqual(plan.openings[0].moves, []); assert.equal(plan.openings.length, 64);
  assert.deepEqual(plans.TARGETS, [1, 8, 16, 32, 64]);
  for (const opening of plan.openings) for (const move of opening.moves) assert.match(move, /^[abdfh][27][abdfh][3-6]$/);
  const pair = plan.pairs.at(-1);
  for (const caseIndex of [0, 7, 15, 31, 63]) for (const color of ['w', 'b']) {
    const game = plans.describeGame(plan, pair.index, caseIndex, color);
    assert.deepEqual(plans.getGame(plan, game.id), game);
    assert.equal(game.armyAindex, pair.a); assert.equal(game.armyBindex, pair.b);
  }
  for (const bad of ['p18336-o00-w', 'p00000-o64-w', 'p0-o0-w', 'p00000-o00-x']) assert.throws(() => plans.getGame(plan, bad));
  assert.equal(plan.pairs.length * 64 * 2, 2347008);
});
