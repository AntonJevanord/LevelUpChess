'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build } = require('esbuild');
const { rulesBuildOptions } = require('../scripts/rules-build');
const data = require('../src/puzzle-tactics-data');
const rescue = require('../src/puzzle-rescue');
const { createPuzzlePractice } = require('../src/puzzle-practice');
const examples = require('../src/puzzle-examples.json');
const clone = value => JSON.parse(JSON.stringify(value));
const VARIANT = 'levelup-gated-aa42fefbdca54126f693';
const ROOT = '6R1/6pk/2f5/8/P2p2pP/3P2P1/1PPBB3/2K5[] w - - 1 40';
let api, temporary, fixture;

test.before(async () => {
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-rescue-viewer-'));
  const outfile = path.join(temporary, 'session.cjs');
  await build({ ...rulesBuildOptions(), bundle: true, platform: 'node', format: 'cjs', outfile,
    stdin: { contents: "export * from './src/puzzle-session.js';", resolveDir: path.resolve(__dirname, '..'), loader: 'js' } });
  api = require(outfile);
});
test.after(() => fs.rmSync(temporary, { recursive: true, force: true }));

async function makePack() {
  const certificate = await rescue.analyzeRescueAsync({ createGame: api.puzzleGameFactory,
    variant: VARIANT, fen: ROOT, initialFen: ROOT, initialMoves: [], square: 'g8', solverColor: 'w' });
  assert.equal(certificate.status, 'proved');
  const puzzle = { id: 'multipv-rook-rescue', title: 'Save the white rook', variant: VARIANT,
    initialFen: ROOT, initialMoves: [], fen: ROOT, solverColor: 'w', goal: certificate.goal,
    solution: certificate.solution, provenance: { kind: 'authored', proof: { status: 'proved', method: rescue.METHOD, certificate } } };
  puzzle.pieces = await data.derivePuzzlePieces(puzzle, { createGame: api.puzzleGameFactory });
  return { schemaVersion: 2, format: data.FORMAT,
    profiles: { [VARIANT]: data.getProfileSnapshot(VARIANT) }, puzzles: [puzzle] };
}
async function packFor() { fixture ||= makePack(); return clone(await fixture); }

test('schema v2 accepts an explicit rescue, keeps legacy packs and rejects malformed rescue goals', async () => {
  assert.equal(data.validatePuzzlePack(examples), examples);
  const pack = await packFor();
  assert.equal(data.validatePuzzlePack(pack), pack);
  assert.equal(data.validatePuzzlePack(JSON.stringify(pack)).puzzles[0].goal.type, 'rescue');
  const mixed = { ...pack, profiles: { ...pack.profiles, ...examples.profiles },
    puzzles: [...pack.puzzles, ...examples.puzzles] };
  assert.equal(data.validatePuzzlePack(mixed), mixed);
  for (const edit of [p => p.schemaVersion = 1,
    p => p.puzzles[0].goal.scope = 'forever',
    p => p.puzzles[0].goal.moves = 2,
    p => p.puzzles[0].goal.square = 'c1',
    p => p.puzzles[0].provenance.proof.method = 'unknown',
    p => p.puzzles[0].solution.replies.push({ move: 'h7g8' }),
    p => p.puzzles[0].pieces.method = 'mate-tree-effects',
    p => p.puzzles.push(clone(p.puzzles[0]))]) {
    const changed = clone(pack); edit(changed); assert.throws(() => data.validatePuzzlePack(changed));
  }
});

test('opening the rescue rechecks all legal alternatives and tags stationary enemy controls', async () => {
  const pack = await packFor(), puzzle = pack.puzzles[0];
  const proof = await data.replayPuzzle(puzzle, { createGame: api.puzzleGameFactory });
  assert.equal(proof.moves, 1); assert.equal(proof.certificate.safeMoves[0], 'g8f8');
  assert.deepEqual(puzzle.pieces.moved, ['rook']);
  assert.ok(puzzle.pieces.involved.includes('knight.level3-nad@1'));
  assert.ok(puzzle.pieces.stationary.includes('knight.level3-nad@1'));
  assert.match(data.goalLabel(puzzle), /Save your rook from immediate capture/);
  assert.deepEqual(data.filterPuzzles(pack.puzzles, { goalType: 'rescue' }), [puzzle]);
  assert.equal(data.filterPuzzles(pack.puzzles, { goalType: 'mate' }).length, 0);
  const tampered = clone(pack);
  tampered.puzzles[0].provenance.proof.certificate.branches.pop();
  await assert.rejects(api.createPuzzleSession(tampered, puzzle.id), /certificate differs/);
  const inventedHistory = clone(pack); inventedHistory.puzzles[0].initialMoves = ['g8f8'];
  await assert.rejects(api.createPuzzleSession(inventedHistory, puzzle.id), /source history/);
  const fakeTags = clone(pack); fakeTags.puzzles[0].pieces.stationary = [];
  await assert.rejects(api.createPuzzleSession(fakeTags, puzzle.id), /participation tags/);
});

test('one-move rescue session rejects losing moves, solves quietly and supports retry, hint and reveal', async () => {
  const pack = await packFor(), session = await api.createPuzzleSession(pack, pack.puzzles[0].id);
  try {
    const before = session.game.fen();
    const wrong = session.tryMove('g8a8');
    assert.equal(wrong.accepted, false); assert.match(wrong.reason, /immediate capture/);
    assert.equal(session.game.fen(), before);
    assert.match(session.hint().hint, /Rf8/);
    const played = session.tryMove('g8f8');
    assert.equal(played.accepted, true); assert.equal(played.moves.length, 1);
    assert.equal(session.game.isCheckmate(), false); assert.equal(session.state().status, 'solved');
    assert.match(session.state().goalLabel, /Save your rook/);
    await session.retry(); assert.equal(session.game.fen(), before);
    assert.equal(session.reveal().state.status, 'revealed');
    assert.equal(session.state().solverMovesPlayed, 1);
  } finally { session.dispose(); }
});

test('timed practice preserves the explicit defensive goal and verifier method in its export', async () => {
  const pack = await packFor(), puzzle = pack.puzzles[0], practice = createPuzzlePractice({ runId: 'rescue-test' });
  practice.start({ pack, puzzles: [puzzle], name: 'Defensive pilot' });
  practice.begin(puzzle);
  practice.finish('solved');
  const exported = practice.export();
  assert.deepEqual(exported.sequence[0].goal, puzzle.goal);
  assert.equal(exported.sequence[0].verification.method, rescue.METHOD);
  assert.deepEqual(exported.attempts[0].goal, puzzle.goal);
});
