'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
const definitions = require('../src/balance-designs-grant-followup');
const { getDesign } = require('../src/design-catalog');
const ROOT = path.resolve(__dirname, '..');
const sha = value => createHash('sha256').update(value).digest('hex');
let directory, isolated, plan, parent;
test.before(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-followup-plan-'));
  const overlay = ensureGatedOverlay({ root: ROOT, cacheDirectory: path.join(directory, 'cache'),
    name: 'grant-design-followup-v19-001', entryFile: 'scripts/grant-design-followup.js',
    definitionFile: 'src/balance-designs-grant-followup.js' });
  isolated = require(path.join(overlay.directory, 'scripts/balance/grant-design-followup-plan'));
  plan = isolated.buildPlan();
  parent = require(path.join(overlay.directory, 'scripts/balance/grant-design-screen-plan')).buildPlan();
});
test.after(() => { if (directory) fs.rmSync(directory, { recursive: true, force: true }); });

test('the five additions keep their nominal levels and baseline identities outside the live catalog', () => {
  assert.deepEqual(definitions.TRIALS.map(row => [row.level, row.movement]), [
    [1, 'FimfnD'], [1, 'FimfW2'], [1, 'fsNbNfD'], [2, 'fhNfF'], [4, 'bhNfK2'],
  ]);
  assert.equal(definitions.ADDED_DEFINITIONS.length, 5);
  assert.equal(definitions.NEW_DEFINITIONS.length, 23);
  for (const row of definitions.TRIALS) {
    assert.equal(getDesign(row.id), undefined);
    assert.ok(row.baselineId.startsWith('king.grant-screen-'));
    const definition = definitions.ADDED_DEFINITIONS.find(body => body.id === row.id);
    assert.equal(definition.placement, 'reserve');
    assert.deepEqual(definition.roles, { pawn: false, castlingRook: false, enPassant: false });
  }
  assert.ok(Object.isFrozen(definitions.TRIALS) && Object.isFrozen(definitions.ADDED_DEFINITIONS));
});

test('only 200 new games are scheduled with exact baseline opponents, openings and allocations', () => {
  assert.equal(plan.scheduledGames, 200); assert.equal(plan.comparisonCount, 25);
  assert.equal(plan.schedule.length, 200);
  assert.equal(new Set(plan.schedule.map(row => row.id)).size, 200);
  assert.equal(new Set(plan.schedule.map(row => row.pairId)).size, 100);
  assert.deepEqual(plan.settings, parent.settings);
  assert.deepEqual(plan.openings, parent.openings);
  const oldIds = new Set(parent.schedule.map(row => row.id));
  assert.ok(plan.schedule.every(row => !oldIds.has(row.id)));
  for (const group of plan.groups) {
    const baseline = parent.groups.find(row => row.grant.id === group.grant.baselineId);
    assert.equal(group.grant.cost, baseline.grant.cost);
    assert.equal(group.schedule.length, 40);
    assert.deepEqual(group.comparisons.map(row => row.boardArmy), baseline.comparisons.map(row => row.boardArmy));
    assert.deepEqual(group.comparisons.map(row => row.boardPieces), baseline.comparisons.map(row => row.boardPieces));
    for (const allocation of baseline.registry.allocations) {
      const current = group.registry.allocations.find(row => row.id === (allocation.id === baseline.grant.id ? group.grant.id : allocation.id));
      assert.deepEqual([current.letter, current.slot], [allocation.letter, allocation.slot]);
    }
    for (const comparison of group.comparisons) for (const opening of plan.openings) {
      const games = group.schedule.filter(row => row.comparisonId === comparison.id && row.openingId === opening.id);
      assert.deepEqual(games.map(row => row.aColor), ['w', 'b']);
      games.forEach(game => assert.deepEqual(game.openingMoves, opening.moves));
    }
  }
});

test('frozen priors, nonroyal roles and the home regions are explicit while KN stays deferred', () => {
  assert.deepEqual(plan.groups.map(group => group.grant.searchPrior), [
    { mg: 373, eg: 416 }, { mg: 373, eg: 416 }, { mg: 470, eg: 525 },
    { mg: 569, eg: 637 }, { mg: 717, eg: 772 },
  ]);
  for (const group of plan.groups) {
    assert.equal(group.registry.definitions.length, 16);
    assert.deepEqual(group.profile.roles.royalTypes, ['k']);
    assert.match(group.profile.config, /^doubleStepRegionWhite = \*1 \*2$/m);
    assert.match(group.profile.config, /^doubleStepRegionBlack = \*7 \*8$/m);
    assert.match(group.profile.config, /^pieceDrops = false$/m);
    assert.deepEqual(group.profile.evaluation.pieceValues[group.grant.id], group.grant.searchPrior);
    if (group.grant.movement.includes('i')) assert.ok(group.profile.capabilityProbes.some(probe => probe.name.includes('rank 3')));
    const baseline = parent.groups.find(row => row.grant.id === group.grant.baselineId);
    for (const body of parent.roster.bodies) assert.deepEqual(group.profile.evaluation.pieceValues[body.id], baseline.profile.evaluation.pieceValues[body.id]);
  }
  assert.equal(plan.parked[0].movement, 'KN'); assert.equal(plan.parked[0].possibleFutureCost, 7);
  assert.ok(plan.groups.every(group => group.grant.cost !== 7));
  assert.equal(sha(JSON.stringify(parent)), 'b73bc08b880b0fdbe925e10250de95120fa974698f404759da0a664b44d8fe22');
  const { hash, ...declaration } = plan;
  assert.equal(hash, sha(JSON.stringify(declaration)));
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.groups[0].profile));
});

test('the archived 720-game upload remains byte-exact with a reproduced report and explicit audit scope', () => {
  const root = path.join(ROOT, 'experiments/balance/results');
  const audit = JSON.parse(fs.readFileSync(path.join(root, 'seirawan-designs-001.audit.json')));
  for (const source of audit.sources) {
    const archive = fs.readFileSync(path.join(root, source.file)), raw = gunzipSync(archive);
    assert.equal(sha(archive), source.archiveSha256); assert.equal(sha(raw), source.rawSha256);
    assert.equal(raw.length, source.rawBytes);
  }
  const games = gunzipSync(fs.readFileSync(path.join(root, 'seirawan-designs-001.games.jsonl.gz'))).toString('utf8');
  assert.equal(games.trim().split('\n').length, 720);
  const original = gunzipSync(fs.readFileSync(path.join(root, 'seirawan-designs-001.uploaded-report.md.gz'))).toString('utf8').replace(/\r\n/g, '\n');
  assert.equal(original, fs.readFileSync(path.join(root, 'seirawan-designs-001.report.md'), 'utf8'));
  assert.equal(audit.missingOriginalRuntimeManifest, true); assert.equal(audit.validatedRecords, 720);
  assert.equal(audit.reportExactAfterNewlineNormalization, true);
});
