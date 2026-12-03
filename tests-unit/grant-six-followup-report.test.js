'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
let directory, plan, manifest, historical, report;
test.before(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-six-report-'));
  const overlay = ensureGatedOverlay({ root: path.resolve(__dirname, '..'), cacheDirectory: path.join(directory, 'cache'),
    name: 'grant-six-followup-v19-001', entryFile: 'scripts/grant-six-followup.js', definitionFile: 'src/balance-designs-grant-six-followup.js' });
  plan = require(path.join(overlay.directory, 'scripts/balance/grant-six-followup-plan')).buildPlan();
  report = require(path.join(overlay.directory, 'scripts/balance/grant-six-followup-report'));
  historical = report.readBaseline();
  manifest = { runId: 'statistical-fixture-only', plan, planHash: 'fixture', engineSha256: historical.source.engineSha256 };
});
test.after(() => { if (directory) fs.rmSync(directory, { recursive: true, force: true }); });
function record(game, result, attempt = 1, status = 'completed') {
  return { ...game, result, attempt, status, gateEvents: [] };
}

test('historical baseline retains 160 observed games and rejects missing pairs or conflicting physical-color scores', () => {
  assert.deepEqual(historical.summary, { games: 160, wins: 44, draws: 36, losses: 80, score: 0.3875 });
  assert.ok(Object.isFrozen(historical));
  const missing = structuredClone(historical); missing.pairs.pop();
  assert.throws(() => report.validateBaseline(missing));
  const changed = structuredClone(historical); changed.pairs[0].white.points = 0.125;
  assert.throws(() => report.validateBaseline(changed), /physical-color result/);
  assert.equal(historical.source.originalOwnedRuntimeManifestUploaded, false);
});

test('an empty follow-up keeps historical observations separate from new game and pair counts', () => {
  const value = report.summarize(manifest, []);
  assert.equal(value.scheduledGames, 800); assert.equal(value.finalizedGames, 0); assert.equal(value.scoredGames, 0);
  assert.equal(value.historicalComparison.historicalGames, 160);
  assert.ok(value.historicalComparison.groups.every(row => row.completePairs === 0
    && row.candidateScore === null && row.baselineScore === null && row.difference === null));
  const markdown = report.renderReport(value);
  assert.match(markdown, /0\/800 games finalized/);
  assert.match(markdown, /160 archived Rank 1 games/);
});

test('live gains use only matching completed color pairs and a later truncation removes both sides', () => {
  const group = plan.groups[0], opponent = group.comparisons[0], opening = plan.openings[0];
  const pair = group.schedule.filter(row => row.comparisonId === opponent.id && row.openingId === opening.id);
  const white = pair.find(row => row.aColor === 'w'), black = pair.find(row => row.aColor === 'b');
  const rows = [record(white, '1-0')];
  assert.equal(report.summarize(manifest, rows).historicalComparison.groups[0].completePairs, 0);
  rows.push(record(black, '1/2-1/2'));
  let value = report.summarize(manifest, rows).historicalComparison.groups[0];
  const old = historical.pairs.find(row => row.opponent === opponent.boardLabel && row.openingId === opening.id);
  const baselineScore = (old.white.points + old.black.points) / 2;
  assert.equal(value.completePairs, 1); assert.equal(value.candidateScore, 0.75);
  assert.equal(value.baselineScore, baselineScore); assert.equal(value.difference, 0.75 - baselineScore);
  rows.unshift(record(white, '*', 2, 'truncated'));
  value = report.summarize(manifest, rows).historicalComparison.groups[0];
  assert.equal(value.completePairs, 0); assert.equal(value.baselineScore, null);
});

test('complete matched outcomes reproduce the baseline and engine changes suppress numerical gains', () => {
  const group = plan.groups[0];
  const rows = group.schedule.map(game => {
    const opponent = group.comparisons.find(row => row.id === game.comparisonId);
    const old = historical.pairs.find(row => row.opponent === opponent.boardLabel && row.openingId === game.openingId);
    return record(game, old[game.aColor === 'w' ? 'white' : 'black'].result);
  });
  const value = report.summarize(manifest, rows), comparison = value.historicalComparison.groups[0];
  assert.equal(value.scoredGames, 160); assert.equal(comparison.completePairs, 80);
  assert.equal(comparison.candidateScore, 0.3875); assert.equal(comparison.baselineScore, 0.3875);
  assert.equal(comparison.difference, 0); assert.ok(comparison.comparisons.every(row => row.difference === 0));
  const changed = report.summarize({ ...manifest, engineSha256: '0'.repeat(64) }, rows);
  assert.equal(changed.historicalComparison.sameEngine, false);
  assert.equal(changed.historicalComparison.groups[0].difference, null);
  assert.ok(changed.historicalComparison.groups[0].comparisons.every(row => row.difference === null));
});

test('a changed opening, opponent or gating policy cannot silently receive a matched baseline score', () => {
  for (const modify of [value => { value.openings[0].moves[0] = 'a2a4'; },
    value => { value.groups[0].comparisons[0].boardArmy.remove.push('a2'); },
    value => { value.groups[0].profile.evaluation.pieceValues[value.groups[0].comparisons[0].boardPieces[0].id].mg++; },
    value => { value.groups[0].profile.deployment.checkingGates = false; }]) {
    const changed = structuredClone(plan); modify(changed);
    assert.throws(() => report.summarize({ ...manifest, plan: changed }, []), /differ/);
  }
});
