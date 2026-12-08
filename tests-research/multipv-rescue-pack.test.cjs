'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const model = require('../src/puzzle-tactics-data');
const facade = require('../dist/rules-node.cjs');
const ROOT = path.resolve(__dirname, '../experiments/puzzles/results');
const PREFIX = 'multipv-rescue-001';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('archived production rescue export is checksummed, legally replayable and playable', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, PREFIX + '.sources.json'))), inputs = {};
  for (const row of manifest.sources) {
    assert.equal(path.basename(row.file), row.file);
    const stored = fs.readFileSync(path.join(ROOT, row.file)); assert.equal(sha(stored), row.storedSha256);
    const raw = row.compression === 'gzip' ? zlib.gunzipSync(stored) : stored;
    assert.equal(raw.length, row.rawBytes); assert.equal(sha(raw), row.rawSha256); inputs[row.role] = raw;
  }
  const report = JSON.parse(inputs['verification-report.json']);
  assert.equal(report.completedNominations, 2); assert.equal(report.scheduledNominations, 21);
  assert.equal(report.stopped, true); assert.deepEqual(report.settings.goals, ['rescue']);
  const pack = model.validatePuzzlePack(inputs['defensive-puzzles.json'].toString('utf8'));
  assert.equal(pack.puzzles.length, 1);
  const puzzle = pack.puzzles[0]; assert.equal(puzzle.solution.move, 'g8f8');
  const createGame = async (fen, variant) => { await facade.initVariantRules(variant); return new facade.VariantGame(fen, variant); };
  await model.replayPuzzle(puzzle, { createGame });
  assert.equal(puzzle.relevance.classification, 'ordinary');
  assert.equal(puzzle.relevance.uniquenessDependsOnVariant, true);
  assert.deepEqual(puzzle.relevance.ordinarySafeMoves, ['g8a8','g8c8','g8e8','g8f8']);
  const actual = await model.derivePuzzlePieces(puzzle, { createGame }); assert.deepEqual(actual, puzzle.pieces);
  const game = await model.createPuzzleGame(puzzle, createGame);
  try { assert(model.playUci(game, puzzle.solution.move)); assert.equal(game.turn(), 'b'); }
  finally { game.dispose(); }
});
