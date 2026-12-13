'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const runner = require('../scripts/puzzles/material-recovery-run');
const archive = require('../scripts/review-material-recovery-001');
const { materialBalance, passProbeFen } = require('../src/puzzle-data');
const prefix = path.resolve(__dirname, '../experiments/puzzles/results/material-recovery-profile-001');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('retained profile replays its source, legal/virtual paths and original capped work without a proof search', async () => {
  const manifest = JSON.parse(fs.readFileSync(prefix + '.sources.json')), raw = {};
  assert.equal(manifest.format, 'levelup-material-recovery-profile-archive-v1');
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file);
    const bytes = fs.readFileSync(path.join(path.dirname(prefix), source.file));
    assert.equal(bytes.length, source.archiveBytes); assert.equal(sha(bytes), source.archiveSha256);
    const data = zlib.gunzipSync(bytes); assert.equal(data.length, source.rawBytes); assert.equal(sha(data), source.rawSha256);
    assert(!raw[source.role]); raw[source.role] = data;
  }
  assert.deepEqual(Object.keys(raw).sort(), ['profile.json', 'report.json', 'report.md']);
  const owner = JSON.parse(raw['profile.json']), report = JSON.parse(raw['report.json']);
  const { hash, ...body } = owner; assert.equal(hash, runner.sha(body)); assert.equal(report.ownerHash, hash);
  assert.deepEqual(owner.implementation, runner.implementationReceipt());
  assert.deepEqual(report.question, owner.question); assert.equal(report.question.nodeLimit, 2000);
  const evidence = archive.inputs(), input = await runner.loadInputs({ bundle: evidence.bundle });
  assert.equal(owner.profileHash, input.loaded.profile.hash);
  const original = evidence.proofs.find(row => row.caseId === 'authored-03' && row.mode === 'full');
  assert.equal(report.proof.status, 'unproven'); assert.equal(report.proof.reason, 'proof-node-limit');
  assert.deepEqual(report.proof.metrics, original.result.metrics);
  assert.equal(report.source.sha256LF, sha(fs.readFileSync(path.resolve(__dirname, '../scripts/puzzles/material-recovery-proof.js'), 'utf8').replace(/\r\n/g, '\n')));
  assert.equal(owner.profilerSha256LF, sha(fs.readFileSync(path.resolve(__dirname, '../scripts/profile-material-recovery.js'), 'utf8').replace(/\r\n/g, '\n')));
  const question = report.question, baseline = materialBalance(question.fen, question.solverColor, input.loaded.profile);
  const rows = [...report.trace.events.filter(row => row.path), ...report.trace.topBranches];
  assert.equal(rows.length, 60);
  for (const row of rows) {
    let board = input.loaded.rules.createBoard(question.initialFen);
    try {
      for (const move of question.initialMoves) assert(board.push(move));
      for (const step of row.path) {
        assert.equal(board.fen(), step.fromFen);
        if (step.kind === 'probe') {
          const next = input.loaded.rules.createBoard(passProbeFen(board.fen())); board.dispose(); board = next;
        } else { assert.equal(step.kind, 'move'); assert(board.moves().includes(step.move)); assert(board.push(step.move)); }
        assert.equal(board.fen(), step.toFen);
      }
      assert.equal(board.fen(), row.fen);
      if (row.gain !== undefined) assert.equal(materialBalance(board.fen(), question.solverColor, input.loaded.profile) - baseline, row.gain);
      if (row.checked !== undefined) assert.equal(board.isCheck(), row.checked);
    } finally { board.dispose(); }
  }
  assert.equal(report.trace.counts.horizonOrigins, 689);
  assert.equal(report.api.methods.createBoard.calls, report.api.methods.dispose.calls);
  const rendered = require('../scripts/profile-material-recovery').render(report);
  assert.equal(raw['report.md'].toString('utf8'), rendered);
});
