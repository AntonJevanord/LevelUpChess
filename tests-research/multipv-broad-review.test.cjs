'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const audit = require('../scripts/review-multipv-broad-001');
const pilot = require('../scripts/review-multipv-full-001');
const { validateEvidence } = require('../scripts/puzzles/multipv-evidence');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('broader probe reproduces its 208 embedded searches', () => {
  const { owner, report } = audit.inputs();
  assert.equal(audit.validateSaved(owner, report).rows.length, 208);
});

test('raw transcripts prevent rehashed score alterations', () => {
  const { owner, report } = audit.inputs(), row = report.positions[0].results[0];
  row.search.lines[0].score.value += 1;
  const { hash, ...body } = row; row.hash = sha(body);
  assert.throws(() => audit.validateSaved(owner, report), /transcript/);
});

test('report results cannot be duplicated or assigned to another declared root', () => {
  const { owner, report } = audit.inputs();
  report.positions[0].results.push(report.positions[0].results[0]);
  assert.throws(() => audit.validateSaved(owner, report), /Duplicate/);
});

test('all broader histories and PVs replay against the retained source journal', async () => {
  const { result } = await audit.review();
  assert.equal(result.validatedEmbeddedResults, 208); assert.equal(result.replayedHistories, 104);
  assert.equal(result.historyPlies, 4096); assert.equal(result.legalNativePVPlies, 3684);
  assert.equal(result.nominations.total, 21); assert.equal(result.nominations.possibleMissedRecapture, 10);
  assert.equal(result.cohorts.length, 9); assert.equal(result.sourceJournalMatches, true);
});

test('generic evidence reader accepts the earlier 24 roots without inventing source-journal verification', async () => {
  const { owner, report } = pilot.inputs(), evidence = await validateEvidence(owner, report);
  assert.equal(evidence.positions.length, 24); assert.equal(evidence.rows.length, 48);
  assert.equal(evidence.verification.retainedSourceJournalMatches, false);
  assert.equal(evidence.verification.historyPlies, 906);
  assert(evidence.positions.every(p => p.rules && p.profile && p.candidate && p.source === null));
});

test('a different source journal is rejected before replay', async () => {
  const { owner, report } = audit.inputs();
  await assert.rejects(() => validateEvidence(owner, report, { sourceGameBytes: Buffer.from('{}\n') }), /Source journal differs/);
});
