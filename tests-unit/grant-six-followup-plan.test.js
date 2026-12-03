'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
const { openResearchOverlay } = require('../scripts/balance/research-overlay');
const ROOT = path.resolve(__dirname, '..');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
let directory, overlay, plan, context, confirmation, oldFocus;
test.before(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-six-plan-'));
  overlay = ensureGatedOverlay({ root: ROOT, cacheDirectory: path.join(directory, 'cache'),
    name: 'grant-six-followup-v19-001', entryFile: 'scripts/grant-six-followup.js', definitionFile: 'src/balance-designs-grant-six-followup.js' });
  plan = require(path.join(overlay.directory, 'scripts/balance/grant-six-followup-plan')).buildPlan();
  context = require(path.join(overlay.directory, 'scripts/balance/grant-six-followup-context')).readContext();
  confirmation = require(path.join(overlay.directory, 'scripts/balance/grant-confirmation-plan'));
  oldFocus = require(path.join(overlay.directory, 'scripts/balance/rank-grant-study-plan')).buildPlan();
});
test.after(() => { if (directory) fs.rmSync(directory, { recursive: true, force: true }); });

test('five L6 candidates cover the same opponents and confirmation cases in 800 new games', () => {
  assert.equal(plan.id, 'grant-six-followup-001');
  assert.deepEqual(plan.groups.map(group => group.grant.movement), ['NHW', 'KfBbR', 'FsWvNvC', 'FvWsNsCsH', 'FvW2sNsC']);
  assert.deepEqual(plan.settings, { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
  assert.equal(plan.scheduledGames, 800); assert.equal(plan.schedule.length, 800);
  assert.equal(new Set(plan.schedule.map(row => row.id)).size, 800);
  assert.equal(new Set(plan.schedule.map(row => row.pairId)).size, 400);
  assert.deepEqual(plan.openings, confirmation.buildPlan(1).openings);
  assert.deepEqual(plan.groups[0].comparisons.map(row => row.boardLabel), [
    'Ranger + Pegasus', 'Pegasus + Crusader', 'Crusader + Vanguard', 'Vanguard + Amazon', 'Amazon + Ranger',
  ]);
  const basket = group => group.comparisons.map(row => ({ kind: row.kind, army: row.boardArmy, pieces: row.boardPieces }));
  for (const group of plan.groups) {
    assert.equal(group.grant.cost, 6); assert.equal(group.schedule.length, 160);
    assert.equal(group.comparisons.length, 5); assert.deepEqual(basket(group), basket(plan.groups[0]));
    assert.equal(group.registry.definitions.length, 16);
    assert.equal(group.registry.definitions.filter(body => body.placement === 'reserve').length, 1);
    assert.deepEqual(group.profile.roles.royalTypes, ['k']);
    for (const opponent of group.comparisons) {
      assert.equal(opponent.boardPieces.length, 2);
      assert.ok(opponent.boardPieces.every(body => body.level === 3));
      assert.deepEqual(opponent.boardArmy.reserve, []);
      assert.deepEqual(opponent.grantArmy.reserve, [{ id: group.grant.id, count: 1 }]);
      for (const opening of plan.openings) {
        const pair = group.schedule.filter(row => row.comparisonId === opponent.id && row.openingId === opening.id);
        assert.equal(pair.length, 2); assert.deepEqual(pair.map(row => row.aColor), ['w', 'b']);
        assert.equal(pair[0].pairId, pair[1].pairId);
        pair.forEach(row => assert.deepEqual(row.openingMoves, opening.moves));
      }
    }
  }
  const { hash, ...declaration } = plan;
  assert.equal(hash, sha(declaration)); assert.ok(Object.isFrozen(plan));
});

test('unchanged Rank 2 retains its prior, definition, mapping and exact gated profile', () => {
  const next = plan.groups.find(group => group.grant.rankRange === 2);
  const before = confirmation.buildPlan(2).groups.find(group => group.grant.cost === 6);
  assert.deepEqual(next.grant, before.grant);
  assert.deepEqual(next.registry, before.registry);
  assert.deepEqual(next.profile, before.profile);
  assert.deepEqual(next.grant.searchPrior, { mg: 1539, eg: 1741 });
  for (const group of plan.groups) {
    assert.deepEqual(group.profile.evaluation.pieceValues[group.grant.id], context.priors[group.grant.id]);
    for (const body of plan.roster.bodies) assert.deepEqual(group.profile.evaluation.pieceValues[body.id], body.prior);
    assert.match(group.profile.config, /^gating = true$/m);
    assert.match(group.profile.config, /^seirawanGating = true$/m);
    assert.match(group.profile.config, /^pieceDrops = false$/m);
    assert.match(group.profile.config, /^capturesToHand = false$/m);
    const own = group.profile.capabilityProbes.filter(probe => probe.name.startsWith(group.grant.id + ':'));
    assert.equal(own.filter(probe => probe.name.endsWith(' clear movement')).length, 2);
    assert.equal(own.filter(probe => probe.name.endsWith(' adjacent blockers')).length, 2);
  }
});

test('Rank 1 is archived context and old declarations and public catalogue stay unchanged', () => {
  const source = JSON.parse(fs.readFileSync(path.join(ROOT, 'experiments/balance/results/rank-confirmation-001.audit.json'), 'utf8'));
  assert.equal(sha(oldFocus), source.results[0].planHash);
  assert.equal(sha(confirmation.buildPlan(1)), source.results[1].planHash);
  assert.deepEqual(plan.historicalComparison.source, context.baselineSource);
  assert.equal(plan.historicalComparison.games, 160);
  assert.equal(plan.historicalComparison.includedInNewSchedule, false);
  assert.ok(!plan.groups.some(group => group.grant.movement === 'FvW1sNsC'));
  assert.ok(plan.sources.some(row => row.file === context.baselineSource.file && row.sha256 === context.baselineSource.sha256));
  const baseCatalog = require('../src/design-catalog');
  assert.equal(baseCatalog.getDesign('king.grant-six-nhw@1'), undefined);
  assert.equal(baseCatalog.getDesign('king.roster-revision-rank2@1'), undefined);
});

test('fixed owned command keeps the established check/resume/report and paired stop interface', () => {
  const command = require('../scripts/grant-six-followup');
  assert.equal(command.FORMAT, 'levelup-grant-six-followup-001');
  assert.equal(command.OVERLAY.definitionFile, 'src/balance-designs-grant-six-followup.js');
  assert.equal(command.REPORT_EVERY_GAMES, 10);
  assert.equal(command.parseArgs(['--out', 'new-run']).jobs, 3);
  assert.equal(command.parseArgs(['--out', 'new-run', '--jobs', '2']).jobs, 2);
  assert.equal(command.parseArgs(['--resume', 'saved-run']).resume, 'saved-run');
  assert.equal(command.parseArgs(['--report', 'saved-run']).report, 'saved-run');
  assert.equal(command.parseArgs(['--check']).check, true);
  assert.throws(() => command.parseArgs(['--out', 'x', '--rank', '1']));
});

test('owned runtime keeps the Rank 1 baseline available through stop, resume and offline report', async () => {
  // Stop the real queue at engine startup. This exercises ownership and the
  // report adapter without a native process, search or synthetic game result.
  const command = require('../scripts/grant-six-followup');
  const output = path.join(directory, 'owned-run'), fakeEngine = path.join(directory, 'fake-engine');
  fs.writeFileSync(fakeEngine, 'ownership fixture only');
  const signals = new EventEmitter(), input = new EventEmitter();
  let starts = 0, closes = 0, searches = 0;
  class Engine {
    async start() { starts++; signals.emit('SIGINT'); }
    async close() { closes++; }
    async search() { searches++; throw new Error('The ownership smoke must not search.'); }
  }
  const execute = async (args, dependencies) => {
    const owner = JSON.parse(fs.readFileSync(path.join(output, command.OWNER), 'utf8'));
    const owned = openResearchOverlay({ directory: path.join(output, owner.directory), manifestSha256: owner.manifestSha256 });
    assert.equal(fs.readFileSync(path.join(owned.directory, context.baselineSource.file), 'utf8'),
      fs.readFileSync(path.join(ROOT, context.baselineSource.file), 'utf8'));
    return require(owned.entry).runStudy(args, { ...dependencies, signals, input, Engine,
      preflight: async () => {} });
  };
  const collected = await command.main(['--out', output, '--jobs', '2'], { enginePath: fakeEngine, execute, log() {} });
  assert.equal(collected.stopped, true); assert.equal(collected.report.finalizedGames, 0);
  assert.equal(collected.report.historicalComparison.historicalGames, 160);
  const manifest = fs.readFileSync(path.join(output, command.MANIFEST));
  const owner = fs.readFileSync(path.join(output, command.OWNER));
  const missingSource = path.join(directory, 'unavailable-live-checkout');
  const resumed = await command.main(['--resume', output], { sourceRoot: missingSource,
    enginePath: fakeEngine, execute, log() {} });
  assert.equal(resumed.stopped, true); assert.equal(resumed.report.scoredGames, 0);
  const beforeReport = starts;
  const reported = await command.main(['--report', output], { sourceRoot: missingSource, execute, log() {} });
  assert.equal(reported.report.historicalComparison.historicalGames, 160);
  assert.equal(starts, beforeReport); assert.equal(searches, 0); assert.equal(starts, closes);
  assert.deepEqual(fs.readFileSync(path.join(output, command.MANIFEST)), manifest);
  assert.deepEqual(fs.readFileSync(path.join(output, command.OWNER)), owner);
  assert.equal(signals.listenerCount('SIGINT'), 0);
});
