'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build } = require('esbuild');
const { rulesBuildOptions } = require('../scripts/rules-build');
const { METHOD, POLICY, validatePlayedLine } = require('../src/puzzle-played-line');
const original = require('../experiments/puzzles/results/pegasus-short-pv-001.puzzles.json');
const clone = value => JSON.parse(JSON.stringify(value));
const SOURCE_ID = 'mined-1ca5ef21e3adbb3f1cdad840';
let api, directory;

function fixture() {
  const puzzle = clone(original.puzzles.find(row => row.id === SOURCE_ID));
  assert.ok(puzzle, 'the archived two-defense mate is present');
  puzzle.provenance.proof = { ...puzzle.provenance.proof, method: METHOD, uniquenessPolicy: POLICY,
    displayLine: ['c1c8', 'b8c8', 'b5d6'] };
  return { schemaVersion: 1, format: original.format, profiles: clone(original.profiles), puzzles: [puzzle] };
}

test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-played-line-'));
  const outfile = path.join(directory, 'session.cjs');
  await build({ ...rulesBuildOptions(), bundle: true, platform: 'node', format: 'cjs', outfile,
    stdin: { contents: "export * from './src/puzzle-session.js';", resolveDir: path.resolve(__dirname, '..'), loader: 'js' } });
  api = require(outfile);
});
test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

test('new policy structurally binds a full-length displayed line while legacy certificates remain unchanged', () => {
  const old = original.puzzles.find(row => row.id === SOURCE_ID);
  assert.equal(validatePlayedLine(old), null);
  const puzzle = fixture().puzzles[0], line = validatePlayedLine(puzzle);
  assert.deepEqual(line, ['c1c8', 'b8c8', 'b5d6']);
  line[1] = 'b7c8';
  assert.equal(puzzle.provenance.proof.displayLine[1], 'b8c8', 'callers receive a copy');
  for (const edit of [
    p => p.provenance.proof.uniquenessPolicy = 'unknown-policy',
    p => p.provenance.proof.method = 'exhaustive-bounded-mate',
    p => p.provenance.proof.status = 'unproven',
    p => p.provenance.proof.allLegalDefenses = false,
    p => p.provenance.proof.moves = 1,
    p => p.provenance.proof.displayLine = ['c1c8'],
    p => p.provenance.proof.displayLine[0] = 'c1c7',
    p => p.provenance.proof.displayLine[1] = 'b8a8',
    p => p.provenance.proof.displayLine[2] = 'f7a7',
    p => p.provenance.proof.displayLine[2] = 'b5z9',
    p => p.solution.replies[1].next.replies = [{ move: 'a8a7', next: { move: 'd6f7', replies: [] } }],
  ]) {
    const changed = clone(puzzle); edit(changed);
    assert.throws(() => validatePlayedLine(changed), /displayed-line proof metadata/);
  }
});

test('player follows the selected defender line instead of the legacy UCI tie break, including hints, retry and reveal', async () => {
  const pack = fixture(), session = await api.createPuzzleSession(pack, SOURCE_ID);
  try {
    assert.equal(session.tryMove('f7a7').accepted, false);
    assert.match(session.hint().hint, /Rc8/);
    const start = session.game.fen();
    const step = session.tryMove('c1c8');
    assert.equal(step.accepted, true); assert.equal(step.state.status, 'playing');
    assert.deepEqual(step.moves.map(row => row.lan || (row.from + row.to)), ['c1c8', 'b8c8']);
    assert.match(session.hint().hint, /d6/);
    assert.equal(session.tryMove('f7a7').accepted, false, 'the other defense has a different finishing move');
    assert.equal(session.tryMove('b5d6').state.status, 'solved');
    assert.equal(session.game.isCheckmate(), true);
    await session.retry(); assert.equal(session.game.fen(), start);
    const revealed = session.reveal();
    assert.equal(revealed.state.status, 'revealed');
    assert.deepEqual(revealed.moves.map(row => row.lan || (row.from + row.to)), ['c1c8', 'b8c8', 'b5d6']);
    assert.equal(session.game.isCheckmate(), true);
    await session.retry();
    const retried = session.tryMove('c1c8');
    assert.equal(retried.moves[1].from + retried.moves[1].to, 'b8c8');
  } finally { session.dispose(); }
});

test('legacy packs keep longest-defense tie breaking and opening malformed metadata creates no replacement game', async () => {
  const old = clone(original), oldSession = await api.createPuzzleSession(old, SOURCE_ID);
  try {
    const move = oldSession.tryMove('c1c8');
    assert.equal(move.moves[1].from + move.moves[1].to, 'b7c8');
    assert.match(oldSession.hint().hint, /a7/);
    const oldFen = oldSession.game.fen(), changed = fixture();
    changed.puzzles[0].provenance.proof.displayLine[0] = 'c1c7';
    let allocations = 0;
    await assert.rejects(api.createPuzzleSession(changed, SOURCE_ID, { createGame() { allocations++; throw new Error('unexpected game'); } }), /displayed-line proof metadata/);
    assert.equal(allocations, 0); assert.equal(oldSession.game.fen(), oldFen);
    assert.equal(oldSession.tryMove('f7a7').state.status, 'solved');
  } finally { oldSession.dispose(); }
});
