'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const audit = require('../scripts/review-multipv-full-001');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('saved owner/results reproduce all 48 searches and their original report', () => {
  const { owner, report, markdown } = audit.inputs();
  assert.equal(audit.validateSaved(owner, report, markdown).length, 48);
  assert.deepEqual(owner.declaration.settings, { maxGames: 24, maxPositions: 24, nodes: 80000 });
});

test('changed scores cannot pass merely by recomputing an embedded result checksum', () => {
  const { owner, report, markdown } = audit.inputs();
  const row = report.positions[0].results[0];
  row.search.lines[0].score.value += 1;
  const { hash, ...body } = row; row.hash = sha(body);
  assert.throws(() => audit.validateSaved(owner, report, markdown));
});

test('a recomputed owner checksum does not hide a different declared executable', () => {
  const { owner, report, markdown } = audit.inputs();
  owner.identity.engineSha256 = '0'.repeat(64);
  const { hash, ...body } = owner; owner.hash = sha(body);
  assert.throws(() => audit.validateSaved(owner, report, markdown));
});

test('all root histories and variations replay, and only one move saves the rook immediately', async () => {
  const { result } = await audit.review();
  assert.equal(result.embeddedRecordsValidated, 48);
  assert.equal(result.historyPlies, 906); assert.equal(result.legalNativePVPlies, 903);
  assert.equal(result.retainedSourceJournalMatchesDeclaredReceipt, true);
  const { original, ordinary } = result.defensiveResearch;
  assert.equal(original.legalSolverMoves, 28);
  assert.deepEqual(original.safeMoves, ['g8f8']);
  assert.equal(original.branches.filter(b => b.captures.length > 0).length, 27);
  assert(original.branches.every(b => b.outcomeAfterSolverMove === null));
  assert.deepEqual(ordinary.safeMoves, ['g8a8', 'g8c8', 'g8e8', 'g8f8']);
  const pgn = fs.readFileSync(path.resolve(__dirname, '../experiments/puzzles/results/multipv-pilot-001.rook-rescue.pgn'), 'utf8');
  assert.match(pgn, /\[ResearchGoal "Avoid immediate capture of the rook; not a published puzzle goal"\]/);
  assert.match(pgn, /\n\n\*\n$/); // Position only, without the answer already played.
});
