'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const controls = require('../scripts/verify-material-controls');
const model = require('../src/puzzle-data');
const read = () => JSON.parse(zlib.gunzipSync(fs.readFileSync(controls.PREFIX + '.report.json.gz')));
const rehash = report => {
  const { hash, ...body } = report;
  report.hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
};
let loaded;
test.before(async () => { loaded = await controls.load(); });

test('three material positives replay; four unresolved two-move questions are withheld', async () => {
  const report = read(), pack = await controls.validate(report, loaded);
  assert.equal(report.complete, true); assert.equal(report.results.length, 7);
  assert.equal(pack.puzzles.length, 3);
  assert.deepEqual(report.results.map(row => row.full.status), ['proved', 'proved', 'proved', 'unproven', 'unproven', 'unproven', 'unproven']);
  assert.deepEqual(pack.puzzles.map(row => row.relevance.classification), ['exclusive', 'exclusive', 'ordinary']);
  assert.deepEqual(pack.puzzles.map(row => row.solution.move), ['d7b5', 'f3h5', 'f3g5']);
  assert.equal(report.results[0].legacy.solution.move, report.results[0].full.solution.move);
  assert.equal(report.results[0].replays.full.leaves, 4);
  for (const [index, row] of report.results.entries()) assert.deepEqual(row.source, loaded.cases[index]);
  for (const puzzle of pack.puzzles) assert(puzzle.pieces.moved.includes('knight.level3-nad@1'));
  assert.deepEqual(model.validatePuzzlePack(JSON.stringify(pack)), pack);
});

test('an omitted defense fails replay even with a new report checksum', async () => {
  const report = read(); report.results[0].full.solution.replies.pop(); rehash(report);
  await assert.rejects(controls.validate(report, loaded), /omits|invent|defense/i);
});

test('restricted root work cannot masquerade as a complete puzzle proof', async () => {
  const report = read(); report.results[0].full.candidateOnly = true;
  report.results[0].full.rootUniquenessAudited = false; rehash(report);
  await assert.rejects(controls.validate(report, loaded));
});

test('easier goals and forged participation metadata do not pass the control replay', async () => {
  const easier = read(); easier.results[0].full.goal.minimumGain = 100; rehash(easier);
  await assert.rejects(controls.validate(easier, loaded));
  const tags = read(); tags.results[0].puzzle.pieces.moved = []; rehash(tags);
  await assert.rejects(controls.validate(tags, loaded));
});
