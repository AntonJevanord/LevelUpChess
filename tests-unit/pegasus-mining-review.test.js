'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const review = require('../scripts/review-pegasus-puzzles-001');

test('the five exact uploads retain their checksums, owner, all 1200 decisions and rounded three-of-four pack', () => {
  const evidence = review.loadEvidence();
  assert.equal(evidence.manifest.sources.length, 5); assert.equal(evidence.rows.length, 1200);
  assert.equal(evidence.sampling.length, 104); assert.equal(evidence.bank.length, 4); assert.equal(evidence.pack.puzzles.length, 3);
  assert.deepEqual(evidence.mixed.available, { exclusive: 3, ordinary: 1 });
  assert.deepEqual(evidence.mixed.selected, { exclusive: 3, ordinary: 0 });
  assert.equal(evidence.owner.settings.proofMs, 15000); assert.equal(evidence.owner.settings.nodes, 320000);
});

test('derived review reproduces proof causes and legally replays every accepted history and defense certificate', async () => {
  const value = await review.review();
  assert.equal(value.proofs.attempts, 685); assert.equal(value.proofs.timeouts.total, 631);
  assert.equal(value.proofs.timeouts.material, 617); assert.equal(value.proofs.timeouts.mate, 14);
  assert.deepEqual(value.proofs.timeouts.mateScreenDistances, { 3: 14 });
  assert.equal(value.proofs.material.elapsedMs, 9434490); assert.equal(value.proofs.mate.elapsedMs, 273699);
  assert.equal(value.proofs.nodes, 507364); assert.equal(value.proofs.material.outcomes['unresolved-settling-or-core-branch'], 11);
  assert.equal(value.replay.bankPuzzles, 4); assert.equal(value.replay.sourceHistoryPlies, 254);
  assert.equal(value.replay.solverNodes, 9); assert.equal(value.replay.matingLeaves, 5);
  assert.equal(value.replay.participationTagsMatch, true); assert.equal(value.replay.originalReportReproducedExactly, true);
  assert.equal(value.replay.newEngineSearches, 0); assert.equal(value.features.filter(row => row.exported).length, 3);
  assert.ok(value.features.every(row => row.humanRating === 'unrated' && row.firstMove.checking));
  assert.equal(value.withheldProvedMates[0].reason, 'repeated-position-in-source-history');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(review.DIRECTORY, `${review.PREFIX}.review.json`))), value);
  assert.equal(fs.readFileSync(path.join(review.DIRECTORY, `${review.PREFIX}.review.md`), 'utf8'), review.markdown(value));
});

test('archive or manifest byte changes are rejected before evidence can affect the derived review', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-pegasus-review-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const evidence = review.loadEvidence(), manifest = `${review.PREFIX}.sources.json`;
  for (const name of [manifest, ...evidence.manifest.sources.map(row => row.file)]) fs.copyFileSync(path.join(review.DIRECTORY, name), path.join(directory, name));
  const file = path.join(directory, evidence.manifest.sources.find(row => row.role === 'candidates.jsonl').file);
  const bytes = fs.readFileSync(file); bytes[bytes.length - 1] ^= 1; fs.writeFileSync(file, bytes);
  assert.throws(() => review.loadEvidence(directory), /archive checksum changed/);
  fs.appendFileSync(path.join(directory, manifest), '\n');
  assert.throws(() => review.loadEvidence(directory), /manifest checksum changed/);
});

test('certificate replay detects a missing legal defense rather than only checking uploaded checksums', async () => {
  const model = require('../src/puzzle-data'), native = require('../dist/rules-node.cjs');
  const evidence = review.loadEvidence(), puzzle = structuredClone(evidence.bank[0]);
  await native.initVariantRules(puzzle.variant); puzzle.solution.replies.pop();
  await assert.rejects(model.replayPuzzle(puzzle, { createGame: (fen, variant) => new native.VariantGame(fen, variant) }), /omits or invents a legal defense/);
});
