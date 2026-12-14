'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const previous = require('../scripts/screen-puzzles-v3');
const current = require('../scripts/screen-puzzles-v4');

const archive = path.resolve(__dirname, '../experiments/puzzles/results/practical-preflight-001.mate-inputs.json.gz');
function fixture(t) {
  const dataset = JSON.parse(zlib.gunzipSync(fs.readFileSync(archive)));
  const puzzle = dataset.puzzles.find(item => item.id === '3XeWL');
  assert(puzzle);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'practical-v4-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  fs.mkdirSync(source);
  const input = path.join(source, 'input.json');
  const engine = path.join(root, 'fixture.bin');
  const out = path.join(root, 'run');
  fs.writeFileSync(input, JSON.stringify({ format: dataset.format, puzzles: [puzzle] }));
  fs.writeFileSync(engine, 'fixed fake engine identity');
  return { input, engine, out, goal: 'mate', log() {} };
}

test('v4 has a distinct material policy without changing the v3 implementation inventory', () => {
  const old = previous.implementations(), next = current.implementations();
  assert.notEqual(next.policy, old.policy);
  assert.equal(next.policy, current.POLICY);
  assert.deepEqual(next.files.slice(0, old.files.length), old.files);
  assert.deepEqual(next.files.slice(-2).map(row => row.file), [
    'scripts/screen-puzzles-v4.js', 'scripts/puzzles/practical/material-screen-v4.js',
  ]);
});

test('v4 owns its completed rows and cannot resume a v3 run', async t => {
  const f = fixture(t);
  const deps = { Engine: class { constructor() { throw Error('Exact mate-one must not start the engine.'); } } };
  const report = await current.run(f, deps);
  assert.equal(report.state, 'complete');
  assert.equal(report.engineStarted, false);
  const saved = fs.readFileSync(path.join(f.out, 'results.jsonl'));
  const row = JSON.parse(saved.toString('utf8'));
  assert.equal(row.status, 'mate-line-candidate');
  assert.equal(row.engineSearches, 0);
  await current.run({ resume: f.out, engine: f.engine, log() {} }, deps);
  assert(fs.readFileSync(path.join(f.out, 'results.jsonl')).equals(saved));
  await assert.rejects(previous.run({ resume: f.out, engine: f.engine, log() {} }), /changed/);
});

test('a v3 run cannot be resumed under v4', async t => {
  const f = fixture(t);
  await previous.run(f);
  await assert.rejects(current.run({ resume: f.out, engine: f.engine, log() {} }), /changed/);
});
