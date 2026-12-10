'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const audit = require('../scripts/review-material-controls-laptop-001');
const { sha } = require('../scripts/puzzles/material-controls-run');
const rehash = row => { const { hash, ...body } = row; row.hash = sha(body); };

test('laptop evidence distinguishes time limits from fixed-model unknowns', async () => {
  const result = await audit.review();
  assert.equal(result.nativeQueries, 7); assert.equal(result.completedStageDecisions, 19);
  assert.equal(result.nativeSearchMs, 17252); assert.equal(result.reportedProofAndRelevanceMs, 366099);
  assert.deepEqual(result.unknowns, { exact: 8, timeLimited: 5, nodeLimited: 0, modelOrHorizonLimited: 3 });
  assert.equal(result.replay.mainStrategyCertificates, 4); assert.equal(result.replay.newSearchOrProofCalls, 0);
  assert.equal(result.replay.nativeRawLines, 319); assert.equal(result.replay.sourceHistoryPlies, 97); assert.equal(result.replay.selectedPvPlies, 338);
});
test('owner/code changes and rehashed wrong-bound proof claims are rejected', async () => {
  const owner = audit.inputs(); owner.owner.identity.engineSha256 = '0'.repeat(64); rehash(owner.owner);
  await assert.rejects(audit.validate(owner));
  const bound = audit.inputs(), row = bound.proofs.find(p => p.caseId === 'authored-03' && p.mode === 'full');
  row.result.requestedMoves = 1; rehash(row);
  await assert.rejects(audit.validate(bound));
});
test('rehashed native snapshots and standalone report claims cannot replace retained evidence', async () => {
  const native = audit.inputs(); native.screens[0].receipt.search.lines[0].score.value++; rehash(native.screens[0]);
  await assert.rejects(audit.validate(native));
  const report = audit.inputs(); report.report.nativeSearchMs++;
  await assert.rejects(audit.validate(report));
});
