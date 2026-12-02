'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const tools = require('../scripts/balance/grant-roster-study-plan');
const release = require('../src/release-roster-v19');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
const { getDesign } = require('../src/design-catalog');
const ROOT = path.resolve(__dirname, '..');
let temporary, plan, context, trials;
test.before(() => {
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-roster-plan-'));
  const overlay = ensureGatedOverlay({ root: ROOT, cacheDirectory: path.join(temporary, 'cache'),
    name: 'grant-roster-study-v19-001', entryFile: 'scripts/grant-roster-study.js',
    definitionFile: 'src/balance-designs-roster-study.js' });
  const load = file => require(path.join(overlay.directory, file));
  context = load('scripts/balance/roster-study-context.js').readContext();
  trials = load('src/balance-designs-roster-study.js').GRANT_TRIALS;
  plan = load('scripts/balance/grant-roster-study-plan.js').buildPlan();
});
test.after(() => { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); });

test('one-to-nine baskets have five equal-cost legal standard-army packages with balanced family coverage', () => {
  for (let cost = 1; cost <= 9; cost++) {
    const packages = tools.packages(cost);
    assert.equal(packages.length, 5);
    const families = [];
    for (const row of packages) {
      assert.equal(row.pieces.reduce((sum, body) => sum + body.level, 0), cost);
      assert.equal(new Set(row.pieces.map(body => body.family)).size, row.pieces.length);
      assert.ok(row.pieces.every(body => release.includes(body.id, body.level)));
      assert.equal(Object.keys(tools.boardArmy(row.pieces).upgrades).length, row.pieces.length);
      families.push(...row.pieces.map(body => body.family));
    }
    for (const family of tools.FAMILIES) assert.equal(families.filter(value => value === family).length, cost <= 3 ? 1 : cost <= 6 ? 2 : 3);
  }
  assert.throws(() => tools.packages(0)); assert.throws(() => tools.packages(10));
  assert.throws(() => tools.boardArmy([]));
  assert.throws(() => tools.boardArmy([release.tier(1)[0], release.tier(3)[0]]));
  assert.throws(() => tools.boardArmy([release.tier(1).at(-1), release.tier(3).at(-1)]));
});

test('seventeen corrected INI grant hypotheses use seventeen private sixteen-type profiles', () => {
  assert.equal(trials.length, 17); assert.equal(plan.groups.length, 17);
  assert.deepEqual(Array.from({ length: 9 }, (_, index) => trials.filter(row => row.level === index + 1).length), [2, 2, 2, 2, 2, 2, 2, 2, 1]);
  for (const group of plan.groups) {
    assert.equal(getDesign(group.grant.id), undefined, 'the live catalog remains unmodified');
    assert.ok(group.grant.id.startsWith('king.roster-study-'));
    assert.equal(group.registry.definitions.length, 16);
    assert.equal(group.registry.allocations.length, 16);
    assert.equal(group.registry.definitions.filter(body => body.placement === 'reserve').length, 1);
    assert.deepEqual(group.profile.evaluation.pieceValues[group.grant.id], context.priors[group.grant.id]);
    assert.equal(group.grant.priorStatus, 'frozen-native-movement-heuristic');
    assert.deepEqual(group.profile.roles.royalTypes, ['k']);
    assert.equal(group.profile.deployment.oneGrantPerArmy, true);
    assert.match(group.profile.config, /^pieceDrops = false$/m);
    assert.match(group.profile.config, /^gating = true$/m);
    assert.match(group.profile.config, /^seirawanGating = true$/m);
    for (const body of plan.roster.bodies) assert.deepEqual(group.profile.evaluation.pieceValues[body.id], body.prior);
  }
  assert.equal(plan.groups.find(group => group.grant.movement === 'fsNbNfD').grant.cost, 2);
  assert.equal(plan.groups.find(group => group.grant.movement === 'KN').grant.cost, 7);
  assert.equal(plan.groups.find(group => group.grant.movement === 'Q').grant.cost, 9);
});

test('the fresh shared sixteen-case book schedules 2,720 games in 1,360 complete physical-color pairs', () => {
  assert.equal(plan.format, tools.FORMAT); assert.equal(plan.id, tools.ID);
  assert.equal(plan.comparisonCount, 85); assert.equal(plan.scheduledGames, 2720);
  assert.equal(plan.schedule.length, 2720);
  assert.equal(new Set(plan.schedule.map(game => game.id)).size, 2720);
  assert.equal(new Set(plan.schedule.map(game => game.pairId)).size, 1360);
  assert.equal(plan.openings.length, 16);
  const old = new Set(require('../scripts/balance/grant-designs').OPENING_CASES.map(row => row.moves.join(' ')));
  assert.ok(plan.openings.every(row => !old.has(row.moves.join(' '))), 'old deterministic cases are not recollected as fresh evidence');
  for (const group of plan.groups) {
    assert.equal(group.comparisons.length, 5); assert.equal(group.schedule.length, 160);
    for (const comparison of group.comparisons) {
      assert.equal(comparison.upgradePoints, group.grant.cost);
      assert.deepEqual(comparison.grantArmy, { upgrades: {}, remove: [], reserve: [{ id: group.grant.id, count: 1 }] });
      assert.equal(comparison.boardPieces.reduce((sum, body) => sum + body.level, 0), group.grant.cost);
      assert.deepEqual(comparison.boardArmy.reserve, []);
      for (const opening of plan.openings) {
        const rows = group.schedule.filter(game => game.comparisonId === comparison.id && game.openingId === opening.id);
        assert.deepEqual(rows.map(game => game.aColor), ['w', 'b']);
        assert.equal(rows[0].pairId, rows[1].pairId);
        rows.forEach(game => assert.deepEqual(game.openingMoves, opening.moves));
      }
    }
  }
  assert.deepEqual(plan.settings, { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
  const { hash, ...declaration } = plan;
  assert.equal(hash, createHash('sha256').update(JSON.stringify(declaration)).digest('hex'));
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.groups[0].schedule));
});
