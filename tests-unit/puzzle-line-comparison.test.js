'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const command = require('../scripts/compare-puzzle-line-policy');
const validation = require('../scripts/validate-puzzle-proof');
const { sha } = require('../scripts/benchmark-puzzle-proof');
const ROOT = path.resolve(__dirname, '..');

test('policy comparison CLI bounds worker count and preserves explicit node-only limits', () => {
  const value = command.parseArgs(['--run', 'a', '--run', 'b', '--out', 'c', '--jobs', '3', '--subset', 'changed', '--proof-ms', '0']);
  assert.deepEqual(value.runs, ['a', 'b']); assert.equal(value.jobs, 3); assert.equal(value.proofMs, 0);
  assert.equal(value.proofNodes, 1000000); assert.equal(value.subset, 'changed');
  for (const tail of [['--jobs', '0'], ['--jobs', '5'], ['--proof-ms', '-1'], ['--subset', 'unknown'], ['--jobs', '2', '--jobs', '3'], ['--resume', 'x']])
    assert.throws(() => command.parseArgs(['--run', 'a', '--out', 'b', ...tail]));
  assert.deepEqual(command.parseArgs(['--help']), { help: true });
});
test('only later solver ambiguity may become a played-line acceptance; caps remain unknown', () => {
  const prove = { status: 'proved', moves: 3 }, root = { status: 'ambiguous', ambiguity: { ply: 0 } }, later = { status: 'ambiguous', ambiguity: { ply: 2 } };
  assert.equal(command.comparison(root, prove), 'MISMATCH');
  assert.equal(command.comparison(later, prove), 'accepted by played-line policy');
  assert.equal(command.comparison(later, root), 'still ambiguous');
  assert.equal(command.comparison(prove, prove), 'retained unique mate');
  assert.equal(command.comparison(prove, { status: 'proved', moves: 2 }), 'MISMATCH');
  assert.equal(command.comparison(prove, { status: 'ambiguous' }), 'MISMATCH');
  assert.equal(command.comparison(prove, { status: 'unproven' }), 'limited');
  assert.equal(command.comparison({ status: 'no-forced-mate' }, prove), 'MISMATCH');
  assert.equal(command.comparison({ status: 'too-short' }, { status: 'too-short' }), 'retained rejection');
});
test('branching counts include all certificate defenses, even when only one line is displayed', () => {
  const leaf = () => ({ move: 'a7a8q', replies: [] });
  const tree = { move: 'a1a2', replies: [{ move: 'h8h7', next: leaf() }, { move: 'h8g8', next: {
    move: 'a2a7', replies: [{ move: 'g8f8', next: leaf() }, { move: 'g8g7', next: leaf() }] } }] };
  assert.deepEqual(command.branching(tree), { solverPositions: 5, totalDefensiveReplies: 4, maxRepliesAtSolverNode: 2, matingLeaves: 3 });
});
test('reference selection and ownership reject changed histories, hints, source receipts and forged conclusions', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'line-reference-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const row = { id: '1'.repeat(64), provenance: { profileHash: '2'.repeat(64), initialFen: 'source', initialMoves: ['a2a3'], fen: 'root', solverColor: 'w' },
    proof: { goal: 'mate', status: 'ambiguous', nodes: 20 }, search: { move: 'a3a4', pv: ['a3a4'] } };
  const inputs = [{ owner: { hash: '3'.repeat(64), settings: { minMoves: 1, maxMoves: 3 } }, inventory: [{ file: 'mining.json', sha256: '4'.repeat(64), bytes: 1 }], rows: [row] }];
  const selected = validation.selectCases(inputs), file = path.join(dir, 'reference.json');
  const body = { identity: { format: 'levelup-puzzle-proof-validation-v1', inputs: inputs.map(i => ({ sourceOwnerHash: i.owner.hash, files: i.inventory })) },
    selected, results: [{ key: selected[0].key, result: { status: 'ambiguous', ambiguity: { ply: 2 } }, agreement: 'match' }] };
  const save = value => fs.writeFileSync(file, JSON.stringify({ ...value, hash: sha(value) }));
  save(body); const loaded = command.loadReference(file, inputs);
  assert.equal(command.selectQuestions(loaded, { subset: 'changed', limit: 0 }).length, 1);
  assert.equal(command.selectQuestions(loaded, { subset: 'positive', limit: 0 }).length, 0);
  const altered = structuredClone(inputs); altered[0].rows[0].provenance.initialMoves.push('h7h6');
  assert.throws(() => command.loadReference(file, altered), /questions differ/);
  const changedHint = structuredClone(inputs); changedHint[0].rows[0].search.pv = ['a3a5'];
  assert.throws(() => command.loadReference(file, changedHint), /questions differ/);
  const fake = structuredClone(body); fake.results[0].result = { status: 'proved', moves: 3 };
  save(fake); assert.throws(() => command.loadReference(file, inputs), /inconsistent/);
  save({ ...body, results: [] }); assert.throws(() => command.loadReference(file, inputs), /incomplete/);
  save(body); const corrupt = JSON.parse(fs.readFileSync(file)); corrupt.hash = 'f'.repeat(64); fs.writeFileSync(file, JSON.stringify(corrupt));
  assert.throws(() => command.loadReference(file, inputs), /checksum/);
});
test('isolated workers preserve archived source bytes and replay an actual full-profile played-line certificate', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'line-worker-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const runs = [];
  for (const name of ['pegasus-short-pv-001', 'pegasus-mate-three-node-only-001']) {
    const source = path.join(dir, name); fs.mkdirSync(source); runs.push(source);
    for (const role of ['mining.json', 'candidates.jsonl', 'puzzles.json']) {
      const compressed = role !== 'puzzles.json', archive = path.join(ROOT, 'experiments/puzzles/results', name + '.' + role + (compressed ? '.gz' : ''));
      const raw = fs.readFileSync(archive); fs.writeFileSync(path.join(source, role), compressed ? zlib.gunzipSync(raw) : raw);
    }
  }
  const out = path.join(dir, 'out');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/compare-puzzle-line-policy.js'), ...runs.flatMap(run => ['--run', run]),
    '--out', out, '--limit', '24', '--jobs', '2', '--proof-ms', '5000', '--proof-nodes', '10000'], { cwd: ROOT, maxBuffer: 1024 * 1024 });
  const report = JSON.parse(fs.readFileSync(path.join(out, 'comparison.json'))), { hash, ...body } = report;
  assert.equal(hash, sha(body)); assert.equal(report.results.length, 24);
  assert.equal(report.results.some(row => row.comparison === 'MISMATCH' || row.comparison === 'limited'), false);
  const proved = report.results.find(row => row.result.status === 'proved'); assert.ok(proved);
  assert.equal(proved.certificateReplay.moves, proved.result.moves); assert.ok(proved.branching.matingLeaves);
  assert.equal(proved.result.displayLine.length, proved.result.moves * 2 - 1);
  const before = report.identity.inputs;
  const after = runs.map(require('../scripts/benchmark-puzzle-proof').loadInput).map(input => ({ sourceOwnerHash: input.owner.hash, files: input.inventory }));
  assert.deepEqual(after, before);
});
