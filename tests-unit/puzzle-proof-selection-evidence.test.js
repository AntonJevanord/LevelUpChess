'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { sha } = require('../scripts/benchmark-puzzle-proof');
const { compare } = require('../scripts/validate-puzzle-proof');
const ROOT = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(ROOT, 'experiments/puzzles/results', name));
const jsonGzip = name => JSON.parse(zlib.gunzipSync(read(name)));

function source(name) {
  const manifest = JSON.parse(read(name + '.sources.json')), bytes = {};
  for (const role of ['mining.json', 'candidates.jsonl', 'puzzles.json']) {
    const entry = manifest.sources.find(row => row.role === role), stored = read(entry.file);
    assert.equal(sha(stored), entry.archiveSha256);
    bytes[role] = entry.compression === 'gzip' ? zlib.gunzipSync(stored) : stored;
    assert.equal(sha(bytes[role]), entry.rawSha256);
  }
  return { owner: JSON.parse(bytes['mining.json']), bytes,
    rows: new Map(bytes['candidates.jsonl'].toString().trim().split('\n').map(line => { const row = JSON.parse(line); return [row.id, row]; })) };
}

test('selected mate verifier has a complete owner-bound regression record, not capped agreement', () => {
  const report = jsonGzip('pegasus-proof-validation-001.json.gz'), { hash, ...body } = report;
  assert.equal(hash, sha(body));
  assert.equal(report.selected.length, 204); assert.equal(report.results.length, 204);
  assert.equal(new Set(report.results.map(row => row.key)).size, 204);
  const sources = ['pegasus-short-pv-001', 'pegasus-mate-three-node-only-001'].map(source);
  for (const input of report.identity.inputs) {
    const actual = sources.find(item => item.owner.hash === input.sourceOwnerHash); assert.ok(actual);
    for (const file of input.files) assert.equal(file.sha256, sha(actual.bytes[file.file]));
  }
  const questions = new Map(report.selected.map(item => [item.key, item]));
  for (const question of report.selected) {
    const { key, references, hints, ...identity } = question;
    assert.equal(key, sha(identity));
    if (question.mode === 'ordinary') { assert.deepEqual(question.initialMoves, []); assert.equal(question.initialFen, question.fen); }
    for (const reference of references) {
      const row = sources.find(item => item.owner.hash === reference.sourceOwnerHash)?.rows.get(reference.rowId); assert.ok(row);
      assert.deepEqual(reference.proof, question.mode === 'ordinary' ? row.relevance.proof : row.proof);
      assert.equal(question.profileHash, row.provenance.profileHash);
      if (question.mode === 'main') assert.deepEqual(question.initialMoves, row.provenance.initialMoves);
    }
  }
  const counts = {};
  for (const result of report.results) {
    assert.equal(compare(questions.get(result.key), result.result), result.agreement);
    assert.notEqual(result.result.status, 'unproven');
    counts[result.agreement] = (counts[result.agreement] || 0) + 1;
    if (result.result.status === 'proved') assert.equal(result.certificateReplay.moves, result.result.moves);
  }
  assert.deepEqual(counts, { match: 203, 'new conclusion': 1 });
  assert.equal(report.results.filter(row => row.mode === 'ordinary' && row.result.status === 'no-forced-mate').length, 32);
  assert.equal(report.results.filter(row => row.result.status === 'proved').length, 57);
  const verifier = report.identity.implementations.find(row => row.file === 'scripts/puzzles/mate-proof-optimized.js');
  assert.equal(verifier.sha256, sha(fs.readFileSync(path.join(ROOT, verifier.file), 'utf8').replace(/\r\n/g, '\n')));
});

test('material pilot retains all twelve preselected roots and withholds export-ready claims', () => {
  const report = jsonGzip('pegasus-material-one-001.json.gz'), { hash, ...body } = report;
  assert.equal(hash, sha(body)); assert.equal(report.exportReady, false);
  assert.equal(report.settings.minMoves, 1); assert.equal(report.settings.maxMoves, 1);
  assert.equal(report.settings.timeLimitMs, 15000);
  const original = source('pegasus-mining-001');
  const eligible = [...original.rows.values()].filter(row => row.proof?.goal === 'material' && row.proof.status === 'too-short');
  assert.deepEqual(report.selection, eligible.map(row => row.id)); assert.equal(report.results.length, 12);
  const counts = {};
  for (const row of report.results) {
    const old = original.rows.get(row.id); assert.ok(old);
    assert.deepEqual(row.provenance, old.provenance); assert.deepEqual(row.originalProof, old.proof);
    counts[row.proof.status] = (counts[row.proof.status] || 0) + 1;
    if (row.proof.status === 'proved') { assert.equal(row.replay.moves, 1); assert.ok(row.proof.solution); }
  }
  assert.deepEqual(counts, { ambiguous: 2, proved: 10 });
});
