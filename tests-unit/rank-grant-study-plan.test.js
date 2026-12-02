'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
const ROOT = path.resolve(__dirname, '..');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
let directory, focus, confirmations, context;
test.before(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-rank-focus-plan-'));
  const overlay = ensureGatedOverlay({ root: ROOT, cacheDirectory: path.join(directory, 'cache'),
    name: 'rank-grant-study-v19-001', entryFile: 'scripts/rank-grant-study.js', definitionFile: 'src/balance-designs-roster-revision.js' });
  focus = require(path.join(overlay.directory, 'scripts/balance/rank-grant-study-plan')).buildPlan();
  const builder = require(path.join(overlay.directory, 'scripts/balance/grant-confirmation-plan'));
  confirmations = [0, 1, 2].map(rank => builder.buildPlan(rank));
  context = require(path.join(overlay.directory, 'scripts/balance/roster-revision-context')).readContext();
});
test.after(() => { if (directory) fs.rmSync(directory, { recursive: true, force: true }); });

function checkCoverage(plan, expectedGroups, expectedGames) {
  assert.equal(plan.groups.length, expectedGroups); assert.equal(plan.scheduledGames, expectedGames);
  assert.equal(plan.schedule.length, expectedGames);
  assert.equal(new Set(plan.schedule.map(game => game.id)).size, expectedGames);
  assert.equal(new Set(plan.schedule.map(game => game.pairId)).size, expectedGames / 2);
  for (const group of plan.groups) {
    assert.equal(group.comparisons.length, 5); assert.equal(group.schedule.length, 160);
    assert.equal(group.registry.definitions.length, 16);
    assert.equal(group.registry.definitions.filter(body => body.placement === 'reserve').length, 1);
    assert.deepEqual(group.profile.evaluation.pieceValues[group.grant.id], context.priors[group.grant.id]);
    assert.deepEqual(group.profile.roles.royalTypes, ['k']);
    assert.match(group.profile.config, /^gating = true$/m);
    assert.match(group.profile.config, /^pieceDrops = false$/m);
    for (const comparison of group.comparisons) {
      assert.equal(comparison.boardPieces.reduce((sum, body) => sum + body.level, 0), group.grant.cost);
      assert.equal(comparison.grantArmy.reserve[0].count, 1);
      assert.deepEqual(comparison.boardArmy.reserve, []);
      for (const opening of plan.openings) {
        const pair = group.schedule.filter(game => game.comparisonId === comparison.id && game.openingId === opening.id);
        assert.deepEqual(pair.map(game => game.aColor), ['w', 'b']);
        assert.equal(pair[0].pairId, pair[1].pairId);
        pair.forEach(game => assert.deepEqual(game.openingMoves, opening.moves));
      }
    }
  }
  const { hash, ...declaration } = plan;
  assert.equal(hash, sha(declaration)); assert.ok(Object.isFrozen(plan));
}

test('focus schedules only three new L6 movements against identical two-L3 baskets over 480 games', () => {
  checkCoverage(focus, 3, 480);
  assert.deepEqual(focus.groups.map(group => group.grant.movement), ['FvW0sNsC', 'FvW1sNsC', 'FvW2sNsC']);
  assert.ok(focus.groups.every(group => group.grant.cost === 6));
  assert.deepEqual(focus.openings, context.focusOpenings);
  const basket = group => group.comparisons.map(row => row.boardArmy);
  focus.groups.forEach(group => assert.deepEqual(basket(group), basket(focus.groups[0])));
  assert.ok(focus.groups.every(group => group.comparisons.every(row => row.boardPieces.length === 2
    && row.boardPieces.every(body => body.level === 3))));
});

test('confirmation has one explicit choice per cost and 1,440 games on a fresh shared casebook', () => {
  const oldCases = new Set(context.focusOpenings.map(opening => opening.moves.join(' ')));
  for (const [rank, plan] of confirmations.entries()) {
    checkCoverage(plan, 9, 1440);
    assert.deepEqual(plan.groups.map(group => group.grant.cost), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(plan.selection.rank, rank); assert.equal(plan.selection.movement, `FvW${rank}sNsC`);
    assert.equal(plan.groups.find(group => group.grant.cost === 6).grant.id, plan.selection.designId);
    assert.ok(plan.openings.every(opening => !oldCases.has(opening.moves.join(' '))));
    assert.deepEqual(plan.openings, context.confirmationOpenings);
    assert.ok(!plan.groups.some(group => ['fhNfW', 'NFA', 'K2', 'RN'].includes(group.grant.movement)));
  }
  const unchanged = plan => plan.groups.filter(group => group.grant.cost !== 6).map(group => ({
    grant: group.grant, registry: group.registry, profile: group.profile,
    opponents: group.comparisons.map(row => ({ kind: row.kind, army: row.boardArmy, pieces: row.boardPieces })),
  }));
  assert.deepEqual(unchanged(confirmations[0]), unchanged(confirmations[1]));
  assert.deepEqual(unchanged(confirmations[1]), unchanged(confirmations[2]));
  assert.equal(new Set(confirmations.map(plan => plan.hash)).size, 3);
});

test('search limits and every unchanged reference search value remain frozen across all declarations', () => {
  assert.deepEqual(focus.settings, { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
  for (const plan of [focus, ...confirmations]) {
    assert.deepEqual(plan.settings, focus.settings);
    for (const group of plan.groups) for (const body of plan.roster.bodies) {
      assert.deepEqual(group.profile.evaluation.pieceValues[body.id], body.prior);
    }
  }
});
