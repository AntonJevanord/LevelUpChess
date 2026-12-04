'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { sha } = require('../scripts/benchmark-puzzle-proof');
const { comparison } = require('../scripts/compare-puzzle-line-policy');
const { validatePlayedLine } = require('../src/puzzle-played-line');
const ROOT = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(ROOT, 'experiments/puzzles/results', name));

test('played-line selection retains the strict controls and full defensive certificates', () => {
  const referenceBytes = read('pegasus-proof-validation-001.json.gz');
  const reference = JSON.parse(zlib.gunzipSync(referenceBytes));
  const report = JSON.parse(zlib.gunzipSync(read('pegasus-line-policy-001.json.gz'))), { hash, ...body } = report;
  assert.equal(hash, sha(body)); assert.equal(report.stopped, false);
  assert.equal(report.identity.reference.sha256, sha(referenceBytes));
  assert.equal(report.identity.reference.hash, reference.hash);
  assert.deepEqual(report.selected, reference.selected);
  assert.equal(report.results.length, 204);
  assert.equal(new Set(report.results.map(row => row.key)).size, 204);
  const previous = new Map(reference.results.map(row => [row.key, row.result])), counts = {};
  for (const row of report.results) {
    const old = previous.get(row.key); assert.ok(old);
    assert.deepEqual(row.previous, { status: old.status, ...(old.moves ? { moves: old.moves } : {}),
      ...(old.ambiguity ? { ambiguityPly: old.ambiguity.ply } : {}) });
    assert.equal(row.comparison, comparison(old, row.result));
    counts[row.comparison] = (counts[row.comparison] || 0) + 1;
    if (row.result.status !== 'proved') continue;
    const proof = row.result, selected = validatePlayedLine({ goal: { type: 'mate', moves: proof.moves },
      solution: proof.solution, provenance: { proof } });
    assert.equal(selected.length, proof.moves * 2 - 1);
    assert.equal(row.certificateReplay.moves, proof.moves);
    assert.equal(row.certificateReplay.leaves, row.branching.matingLeaves);
    assert.equal(row.certificateReplay.nodes, row.branching.solverPositions);
  }
  assert.deepEqual(counts, { 'retained rejection': 119, 'retained unique mate': 57,
    'still ambiguous': 12, 'accepted by played-line policy': 16 });
  for (const file of ['scripts/puzzles/mate-proof-line.js', 'src/puzzle-played-line.js']) {
    const receipt = report.identity.implementations.find(row => row.file === file); assert.ok(receipt);
    assert.equal(receipt.sha256, sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')));
  }
});

test('newly accepted lines have independently unique solver moves under the frozen strict verifier', () => {
  const comparisonBytes = zlib.gunzipSync(read('pegasus-line-policy-001.json.gz'));
  const comparisonReport = JSON.parse(comparisonBytes);
  const report = JSON.parse(zlib.gunzipSync(read('pegasus-line-uniqueness-001.json.gz'))), { hash, ...body } = report;
  assert.equal(hash, sha(body)); assert.equal(report.stopped, false);
  assert.equal(report.identity.comparison.rawSha256, sha(comparisonBytes));
  assert.equal(report.identity.comparison.hash, comparisonReport.hash);
  assert.deepEqual(report.identity.inputs, comparisonReport.identity.inputs);
  const newlyAccepted = new Map(comparisonReport.results.filter(row => row.comparison === 'accepted by played-line policy').map(row => [row.key, row]));
  assert.equal(report.results.length, 16); assert.equal(report.selected.length, 16);
  let openings = 0, local = 0, turns = 0;
  for (const row of report.results) {
    const accepted = newlyAccepted.get(row.key); assert.ok(accepted); assert.equal(row.status, 'passed');
    assert.deepEqual(row.displayLine, accepted.result.displayLine);
    assert.deepEqual(row.certificateReplay, accepted.certificateReplay);
    assert.equal(row.finalOutcome.reason, 'checkmate');
    assert.equal(row.finalOutcome.result, row.source.solverColor === 'w' ? '1-0' : '0-1');
    assert.equal(row.checks.length, accepted.result.moves);
    for (const check of row.checks) {
      turns++; assert.equal(check.status, 'passed');
      assert.equal(check.expectedMove, row.displayLine[check.displayedPly]);
      assert.equal(check.remainingMoves, accepted.result.moves - check.displayedPly / 2);
      if (check.kind === 'strict-reference-opening') { openings++; assert.equal(check.displayedPly, 0); }
      else { local++; assert.equal(check.kind, 'strict-local-proof'); assert.ok(check.displayedPly > 0); }
      const proof = check.proof;
      if (proof.status === 'proved') {
        assert.equal(proof.moves, check.remainingMoves); assert.equal(proof.solution.move, check.expectedMove);
      } else {
        assert.equal(proof.status, 'ambiguous'); assert.ok(proof.ambiguity.ply > 0);
        assert.equal(Math.ceil((proof.ambiguity.ply + proof.ambiguity.remainingPlies) / 2), check.remainingMoves);
        assert.equal(proof.ambiguity.movesFromRoot[0], check.expectedMove);
      }
    }
  }
  assert.equal(openings, 16); assert.equal(local, 27); assert.equal(turns, 43);
});
