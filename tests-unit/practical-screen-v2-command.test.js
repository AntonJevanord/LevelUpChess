'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), zlib = require('node:zlib');
const base = require('../scripts/screen-puzzles');
const revised = require('../scripts/screen-puzzles-v2');
const ARCHIVE = path.resolve(__dirname, '../experiments/puzzles/results/practical-preflight-001');
const bytes = role => zlib.gunzipSync(fs.readFileSync(ARCHIVE + '.' + role + '.gz'));
function fixture(t, id, goal) {
  const dataset = JSON.parse(bytes('mate-inputs.json'));
  const puzzle = dataset.puzzles.find(p => p.id === id); assert(puzzle);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'revised-screen-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'); fs.mkdirSync(source);
  const input = path.join(source, 'input.json'), engine = path.join(root, 'fixture.bin'), out = path.join(root, 'run');
  fs.writeFileSync(input, JSON.stringify({ format: dataset.format, puzzles: [puzzle] }));
  fs.writeFileSync(engine, 'fingerprinted fake engine');
  return { input, engine, out, goal, log() {} };
}
const readRows = out => fs.readFileSync(path.join(out, 'results.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);

test('revised command pins a distinct policy and retains old implementation identities', () => {
  const old = base.implementations(), current = revised.implementations();
  assert.equal(current.policy, revised.POLICY);
  assert.deepEqual(current.files.slice(0, old.files.length), old.files);
  assert.equal(current.files.length, old.files.length + 3);
});

test('two mate-in-one finishers are accepted without an engine and resume through the matching policy', async t => {
  const f = fixture(t, '3XeWL', 'mate');
  const deps = { Engine: class { constructor() { throw Error('No engine for immediate mates'); } } };
  const report = await revised.run(f, deps);
  assert.equal(report.state, 'complete'); assert.equal(report.engineStarted, false);
  const saved = fs.readFileSync(path.join(f.out, 'results.jsonl'));
  const row = readRows(f.out)[0];
  assert.equal(row.status, 'mate-line-candidate');
  assert.deepEqual([...row.result.acceptedOpeningMoves].sort(), ['e6f4', 'e6f8']);
  assert.equal(row.engineSearches, 0);
  await revised.run({ resume: f.out, engine: f.engine, log() {} }, deps);
  assert(fs.readFileSync(path.join(f.out, 'results.jsonl')).equals(saved));
  await assert.rejects(base.run({ resume: f.out, engine: f.engine, log() {} }, deps), /implementation.*changed|changed/);
});

test('v2 refuses to resume an old run under changed answer and settling policies', async t => {
  const f = fixture(t, '3XeWL', 'mate');
  await base.run(f);
  assert.equal(readRows(f.out)[0].status, 'ambiguous-first-move');
  await assert.rejects(revised.run({ resume: f.out, engine: f.engine, log() {} }), /changed/);
});

test('KzHRQ settles its queen capture with one saved search through the revised command', async t => {
  const f = fixture(t, 'KzHRQ', 'material');
  const original = bytes('material-results.jsonl').toString('utf8').trim().split('\n').map(JSON.parse).find(r => r.id === 'KzHRQ');
  let searches = 0;
  class Engine {
    async start() { return { idname: 'Saved receipt only' }; }
    async newGame() {}
    async analyze(query) {
      searches++; assert.equal(searches, 1, 'stop after the settled tactic');
      assert.equal(query.fen, original.searches[0].query.fen);
      return structuredClone(original.searches[0].receipt);
    }
    async close() {}
  }
  const report = await revised.run(f, { Engine });
  assert.equal(report.state, 'complete');
  const row = readRows(f.out)[0];
  assert.equal(row.status, 'engine-supported'); assert.equal(row.result.firstMove, 'a7c5');
  assert.equal(row.result.solverMoves, 1); assert(row.result.gain >= 200);
  assert.equal(row.engineSearches, 1); assert.equal(searches, 1);
});
