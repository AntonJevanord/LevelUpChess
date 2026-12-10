'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const trace = require('../scripts/trace-material-settling-001');
const { sha } = require('../scripts/puzzles/material-controls-run');
const read = () => JSON.parse(fs.readFileSync(trace.PREFIX + '.json', 'utf8'));
const rehash = row => { const { hash, ...body } = row; row.hash = sha(body); };
let loaded;
test.before(async () => { loaded = await trace.load(); });

test('the retained restricted trace identifies non-capturing recovery without a new proof', async () => {
  const result = await trace.verify(read(), loaded);
  assert.equal(result.traceProof.status, 'unproven');
  assert.equal(result.traceProof.reason, 'unresolved-settling-or-core-branch');
  assert.equal(result.traceProof.candidateOnly, true);
  assert.equal(result.traceProof.rootUniquenessAudited, false);
  assert.equal(result.traceProof.nodes, 601);
  assert.equal(result.traceProof.traceEvents.length, 14);
  const first = result.traceProof.traceEvents[0], witness = result.witness;
  assert.equal(first.reason, 'settle-solver-recovery-unresolved');
  assert.equal(first.remaining, 4);
  assert.equal(first.currentGain, 500);
  assert.equal(first.unresolved, false);
  assert.deepEqual(first.available, []);
  assert.deepEqual(witness.pathSan, ['Qf7+', 'Kd4', 'Qxa2', 'Fb4']);
  assert.equal(witness.before.legalMoveCount, 26);
  assert.equal(witness.quietMove.san, 'Qf2+');
  assert.equal(witness.responses.length, 6);
  for (const reply of witness.responses) {
    assert.equal(reply.gain, 500);
    assert.deepEqual(reply.staticTacticalMoves, []);
  }
});

test('rehashing cannot replace the legal recovery, traced path or restricted-root scope', async () => {
  const move = read(); move.witness.quietMove.move = 'a2a2'; rehash(move);
  await assert.rejects(trace.verify(move, loaded));
  const path = read(); path.traceProof.traceEvents[0].trail.pop(); rehash(path);
  await assert.rejects(trace.verify(path, loaded));
  const scope = read(); scope.traceProof.rootUniquenessAudited = true; rehash(scope);
  await assert.rejects(trace.verify(scope, loaded));
});

test('instrumentation and source receipts reject changed targets', async () => {
  assert.throws(() => trace.instrument('unrelated source'), /instrumentation target changed/);
  const source = read(); source.identity.sourceSha256LF = '0'.repeat(64); rehash(source);
  await assert.rejects(trace.verify(source, loaded));
});
