'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const command = require('../scripts/analyze-puzzle-cost');
const comparison = require('../scripts/puzzles/compare-mining');
const sha = text => createHash('sha256').update(text).digest('hex');
const fen = '7k/8/8/8/8/8/R7/7K w - - 0 1';
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'puzzle-cost-')), run = path.join(base, 'study'); fs.mkdirSync(run);
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const body = { schemaVersion: 1, identity: { format: 'levelup-puzzle-mining-v3', engineSha256: 'a'.repeat(64), sources: [] },
    settings: { proofNodes: 1000000, proofMs: 0, minMoves: 2, maxMoves: 5 }, createdAt: '2026-12-08T12:00:00Z' };
  const owner = { ...body, hash: sha(JSON.stringify(body)) };
  const rows = [
    { nodes: 1000001, elapsedMs: 20, status: 'unproven', reason: 'proof-node-limit' },
    { nodes: 60000, elapsedMs: 10, status: 'proved' },
    { nodes: 10000, elapsedMs: 4, status: 'proved' },
    { nodes: 25000, elapsedMs: 5, status: 'proved' },
  ].map((proof, index) => {
    const provenance = { runId: 'source', stageKey: 'full-family', cohort: index === 3 ? 'other' : 'puzzle-only-full-family',
      gameId: index === 1 ? 'mixed-8-20_open-e_b' : 'equal-4_start_w', attempt: 1,
      profileHash: 'b'.repeat(64), fen, solverColor: 'w', initialFen: fen, initialMoves: [],
      kind: index === 2 ? 'pv' : 'recorded', ...(index === 2 ? { parentCandidateId: 'c'.repeat(64) } : {}) };
    const row = { id: sha(String(index)), studyOwnerHash: owner.hash, provenance,
      status: index ? 'verified' : 'rejected', reason: index ? 'verified' : proof.reason,
      proof: { goal: 'mate', ...proof, limits: { nodes: 1000000, ms: 0 } } };
    if (index) {
      const relevance = index === 1 ? { classification: 'exclusive', proof: { status: 'no-forced-mate', nodes: 30000, elapsedMs: 3 } }
        : index === 2 ? { classification: 'ordinary', reason: 'recorded-mating-tree-survives-demotion' } : { classification: 'ordinary' };
      row.relevance = relevance;
      row.puzzle = { id: 'puzzle-' + index, fen, solverColor: 'w', initialFen: fen, initialMoves: [],
        goal: { type: 'mate', moves: index === 1 ? 3 : 2 }, provenance: { sourceProfileHash: 'b'.repeat(64) },
        solution: { move: 'a2a3', replies: [] }, relevance };
    }
    return { ...row, hash: sha(JSON.stringify(row)) };
  });
  fs.writeFileSync(path.join(run, 'mining.json'), JSON.stringify(owner));
  fs.writeFileSync(path.join(run, 'candidates.jsonl'), rows.map(row => JSON.stringify(row) + '\n').join(''));
  fs.writeFileSync(path.join(run, 'puzzles.json'), JSON.stringify({ schemaVersion: 1, format: 'levelup-puzzle-pack', profiles: {}, puzzles: rows.filter(r => r.puzzle).map(r => r.puzzle) }));
  return { base, run, rows };
}
function bytes(run) { return fs.readdirSync(run).map(name => [name, fs.readFileSync(path.join(run, name))]); }

test('cost audit accounts full-bank caps, missing costs, stages and exact skill cohorts without source writes', async t => {
  const f = fixture(t), before = bytes(f.run), result = await command.auditRun(f.run, [50000, 100000]);
  assert.equal(result.totals.candidates, 4); assert.equal(result.totals.accepted, 3);
  assert.equal(result.totals.mainNodes, 1095001); assert.equal(result.totals.mainMs, 39);
  assert.equal(result.totals.relevanceNodes, 30000); assert.equal(result.totals.relevanceMs, 3);
  assert.deepEqual(result.acceptedCapCoverage.map(r => [r.cap, r.mainFit, r.bothFit, r.unknownBoth]), [[50000, 2, 1, 1], [100000, 3, 2, 1]]);
  assert.equal(result.byStage.pv.accepted, 1); assert.equal(result.byCohort['equal-4'].observedGames, 1);
  assert.equal(result.byCohort['mixed-8-20'].accepted, 1); assert.equal(result.byCohort['unmapped / other'].accepted, 1);
  assert.equal(result.nodeLimited.candidates, 1); assert.equal(result.nodeLimited.recordedVisits, 1000001);
  assert.equal(result.histograms.main['>100000'].proofs, 1);
  assert.deepEqual(bytes(f.run), before);
});
test('parser and cohort mapping reject unsupported assumptions', () => {
  assert.deepEqual(command.parseArgs(['--run', 'a', '--run', 'b', '--caps', '10,20', '--out', 'cost.md']).caps, [10, 20]);
  for (const args of [[], ['--run', 'a', '--out', 'x.json'], ['--run', 'a', '--out', 'x.md', '--caps', '20,10'],
    ['--run', 'a', '--out', 'x.md', '--caps', '1,1'], ['--run', 'a', '--out', 'x.md', '--jobs', '2']]) assert.throws(() => command.parseArgs(args));
  assert.equal(command.cohort({ provenance: { gameId: 'equal-4_start_w', cohort: 'a balance experiment', stageKey: 'full-family' } }), 'unmapped / a balance experiment');
});
test('a cheap accepted main proof still needs its more expensive relevance proof inside the cap', async t => {
  const f = fixture(t), row = f.rows[1]; row.relevance.proof.nodes = 150000;
  const { hash, ...body } = row; row.hash = sha(JSON.stringify(body));
  fs.writeFileSync(path.join(f.run, 'candidates.jsonl'), f.rows.map(value => JSON.stringify(value) + '\n').join(''));
  fs.writeFileSync(path.join(f.run, 'puzzles.json'), JSON.stringify({ schemaVersion: 1, format: 'levelup-puzzle-pack', profiles: {}, puzzles: f.rows.filter(value => value.puzzle).map(value => value.puzzle) }));
  const result = await command.auditRun(f.run, [100000, 250000]);
  assert.deepEqual(result.acceptedCapCoverage.map(value => [value.mainFit, value.bothFit]), [[3, 1], [3, 2]]);
  assert.equal(result.acceptedCapCoverage[0].unknownBoth, 1);
});
test('legacy v2 metadata remains supported without inventing v3 row receipts', async t => {
  const f = fixture(t), file = path.join(f.run, 'mining.json'), owner = JSON.parse(fs.readFileSync(file));
  const { hash, ...payload } = owner; payload.identity.format = 'levelup-puzzle-mining-v2';
  fs.writeFileSync(file, JSON.stringify({ ...payload, hash: sha(JSON.stringify(payload)) }));
  const rows = f.rows.map(({ hash: rowHash, studyOwnerHash, ...row }) => row);
  fs.writeFileSync(path.join(f.run, 'candidates.jsonl'), rows.map(row => JSON.stringify(row) + '\n').join(''));
  const result = await command.auditRun(f.run); assert.equal(result.totals.accepted, 3);
});
test('ownership, v3 decision checksums, active locks and torn journals fail without repairing source', async t => {
  const f = fixture(t), journal = path.join(f.run, 'candidates.jsonl');
  fs.writeFileSync(path.join(f.run, '.puzzle-mining.lock'), 'active'); await assert.rejects(command.auditRun(f.run), /Stop mining/); fs.unlinkSync(path.join(f.run, '.puzzle-mining.lock'));
  fs.appendFileSync(journal, '{'); const torn = fs.readFileSync(journal); await assert.rejects(command.auditRun(f.run), /incomplete tail/); assert.deepEqual(fs.readFileSync(journal), torn);
  fs.writeFileSync(journal, f.rows.map(row => JSON.stringify(row) + '\n').join(''));
  const changed = { ...f.rows[0], reason: 'changed' }; fs.writeFileSync(journal, [changed, ...f.rows.slice(1)].map(row => JSON.stringify(row) + '\n').join(''));
  await assert.rejects(command.auditRun(f.run), /checksum or owner binding/);
});
test('source mutation during reading and outputs inside inputs are rejected', async t => {
  const f = fixture(t);
  await assert.rejects(command.auditRun(f.run, command.CAPS, { loadRun(root) {
    const result = comparison.loadRun(root); fs.appendFileSync(path.join(root, 'mining.json'), ' '); return result;
  } }), /Source snapshot changed/);
  const good = fixture(t), before = bytes(good.run);
  await assert.rejects(command.main(['--run', good.run, '--out', path.join(good.run, 'cost.md')], { log() {} }), /outside/);
  const result = await command.main(['--run', good.run, '--out', path.join(good.base, 'cost.md')], { log() {} });
  assert.ok(fs.existsSync(result.json)); assert.match(fs.readFileSync(result.out, 'utf8'), /not total wall time/);
  assert.deepEqual(bytes(good.run), before);
});
