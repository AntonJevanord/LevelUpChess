'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const audit = require('../scripts/review-material-controls-node-only-001');
const priorAudit = require('../scripts/review-material-controls-laptop-001');
const { sha } = require('../scripts/puzzles/material-controls-run');
const rehash = row => { const { hash, ...body } = row; row.hash = sha(body); };

test('node-only evidence preserves positives and separates five visit caps from three model unknowns', async () => {
  const result = await audit.review();
  assert.equal(result.nativeQueries, 7); assert.equal(result.completedStageDecisions, 19);
  assert.equal(result.nativeSearchMs, 17088); assert.equal(result.reportedProofAndRelevanceMs, 691515);
  assert.equal(result.reportedProofAndRelevanceVisits, 54603);
  assert.deepEqual(result.unknowns, { exact: 8, timeLimited: 0, nodeLimited: 5, modelOrHorizonLimited: 3 });
  assert.equal(result.replay.mainStrategyCertificates, 3); assert.equal(result.replay.newSearchOrProofCalls, 0);
  assert.equal(result.replay.nativeRawLines, 319); assert.equal(result.replay.sourceHistoryPlies, 97); assert.equal(result.replay.selectedPvPlies, 338);
  assert.equal(result.comparison.sameEngineSourceCodeRules, true); assert.equal(result.comparison.matchedExactQuestions, 11);
  assert.deepEqual(result.comparison.before, { reportedMs: 362684, visits: 29885 });
  assert.deepEqual(result.comparison.after, { reportedMs: 689430, visits: 54398 });
  assert(result.comparison.positions.every(row => row.selectedScorePvsIdentical && row.nativeRawPayloadsIdenticalExceptPerformance));
});

test('owner/code changes and rehashed wrong-bound answers are rejected', async () => {
  const owner = audit.inputs(); owner.owner.identity.engineSha256 = '0'.repeat(64); rehash(owner.owner);
  await assert.rejects(audit.validate(owner));
  const bound = audit.inputs(), row = bound.proofs.find(p => p.caseId === 'authored-03' && p.mode === 'full');
  row.result.requestedMoves = 1; rehash(row);
  await assert.rejects(audit.validate(bound));
});

test('changed hint evidence and standalone report costs cannot masquerade as the matched experiment', async () => {
  const hint = audit.inputs(); hint.screens[0].receipt.search.lines[0].score.value++;
  assert.throws(() => audit.compareRuns(hint, priorAudit.inputs()));
  const native = audit.inputs(); native.screens[0].receipt.search.lines[0].score.value++; rehash(native.screens[0]);
  await assert.rejects(audit.validate(native));
  const report = audit.inputs(); report.report.nativeSearchMs++;
  await assert.rejects(audit.validate(report));
});
