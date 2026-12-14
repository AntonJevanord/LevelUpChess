'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const base = require('../scripts/screen-puzzles');
const previous = require('../scripts/screen-puzzles-v2');
const current = require('../scripts/screen-puzzles-v3');

const archive = path.resolve(__dirname, '../experiments/puzzles/results/practical-preflight-001.mate-inputs.json.gz');
function fixture(t) {
  const dataset = JSON.parse(zlib.gunzipSync(fs.readFileSync(archive)));
  const puzzle = dataset.puzzles.find(item => item.id === '3XeWL');
  assert(puzzle);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'practical-v3-'));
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

test('v3 owns a new fingerprint while retaining the previous implementation hashes', () => {
  const old = previous.implementations();
  const next = current.implementations();
  assert.equal(next.policy, current.POLICY);
  assert.deepEqual(next.files.slice(0, old.files.length), old.files);
  assert.deepEqual(next.files.slice(-2).map(item => item.file), [
    'scripts/screen-puzzles-v3.js', 'scripts/puzzles/practical/mate-screen-v3.js',
  ]);
});

test('v3 stores exact mate-one finishers and resumes without altering completed rows', async t => {
  const f = fixture(t);
  const deps = { Engine: class { constructor() { throw Error('Immediate mate should not start an engine.'); } } };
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
  await assert.rejects(base.run({ resume: f.out, engine: f.engine, log() {} }), /changed/);
});

test('v3 refuses to resume a v2 run under a different defender policy', async t => {
  const f = fixture(t);
  await previous.run(f);
  await assert.rejects(current.run({ resume: f.out, engine: f.engine, log() {} }), /changed/);
});
