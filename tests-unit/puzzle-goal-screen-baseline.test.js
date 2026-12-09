'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Chess } = require('chess.js');
const baseline = require('../scripts/puzzles/goal-screen-baseline');
const old = require('../scripts/puzzles/multipv-verify');
const model = require('../src/puzzle-tactics-data');
const examples = require('../src/puzzle-examples.json');
const clone = value => JSON.parse(JSON.stringify(value));

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-baseline-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'baseline'); fs.mkdirSync(directory);
  const initialFen = '6k1/8/5K1Q/8/8/8/8/8 w - - 0 1', initialMoves = ['h6g6', 'g8h8'];
  const game = new Chess(initialFen); game.move('Qg6+'); const parentFen = game.fen(); game.move('Kh8'); const fen = game.fen();
  const source = { root: path.join(root, 'probe'), owner: { hash: old.sha('probe') },
    receipt: [{ file: 'probe.json', bytes: 2, sha256: old.sha('{}') }], verify() {} };
  const nomination = { rank: 2, move: 'g8h8', fenAfterMove: fen, opponentToMove: 'w', scoreLossCp: 300 };
  const position = { id: old.sha('position'), gameId: 'fixture-game', cohort: 'fixture-cohort',
    variant: 'chess', initialFen, initialMoves: ['h6g6'], fen: parentFen, ply: 1,
    source: { runId: 'fixture-run', attempt: 1 } };
  const row = { hash: old.sha('source-result'), nomination }, id = old.sha([row.hash, nomination.move]);
  const item = { id, position, row, initialMoves, fen, solverColor: 'w', rank: 2,
    profile: { variant: 'chess', hash: old.sha('profile') } };
  const proof = { status: 'proved', solution: { move: 'g6g7', replies: [] }, moves: 1,
    method: 'bounded-mate-unique-played-line-v1', uniquenessPolicy: 'unique-played-line-v1',
    allLegalDefenses: true, displayLine: ['g6g7'] };
  const puzzle = { ...clone(examples.puzzles[0]), id: 'accepted-fixture', initialFen, initialMoves, fen,
    relevance: { classification: 'ordinary', reason: 'fixture' },
    provenance: { kind: 'panel', runId: position.source.runId, stageKey: 'multipv', cohort: position.cohort,
      gameId: position.gameId, attempt: 1, ply: 2, sourceProfileHash: item.profile.hash, proof,
      continuation: { kind: 'multipv-ranked-alternative', parentCandidateId: position.id,
        sourcePly: 1, move: nomination.move, sourceResultHash: row.hash, rank: 2 } } };
  const createGame = async fen => new Chess(fen);
  puzzle.pieces = await model.derivePuzzlePieces(puzzle, { createGame });
  const body = { format: old.FORMAT, createdAt: '2026-12-09T12:00:00.000Z',
    settings: { ...old.DEFAULTS, goals: [...old.DEFAULTS.goals] }, identity: { format: old.FORMAT,
      sourceHash: source.owner.hash, sourceFiles: source.receipt, nominations: [id],
      implementations: baseline.implementationReceipts(), rulesBinaries: baseline.rulesReceipts() } };
  const owner = { ...body, hash: old.sha(body) };
  const record = { id, positionId: position.id, gameId: position.gameId, cohort: position.cohort,
    nomination, proofs: [{ goal: 'mate', proof, relevance: puzzle.relevance }], puzzles: [puzzle] };
  const write = () => {
    const { hash, ...payload } = owner; owner.hash = old.sha(payload);
    const rows = (Array.isArray(record) ? record : [record]).map(body => {
      const value = { ...body, ownerHash: owner.hash }; return { ...value, hash: old.sha(value) };
    });
    fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(owner, null, 2) + '\n');
    fs.writeFileSync(path.join(directory, 'attempts.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  };
  write();
  return { directory, owner, record, item, source, createGame, write, options: { source, items: [item], createGame } };
}

test('imports the complete accepted journal bank even when its public mixed pack is empty', async t => {
  const f = await fixture(t);
  fs.writeFileSync(path.join(f.directory, 'puzzles.json'), JSON.stringify({ puzzles: [] }));
  const before = fs.readFileSync(path.join(f.directory, 'attempts.jsonl'));
  const loaded = await baseline.loadBaseline(f.directory, f.options);
  assert.equal(loaded.puzzles.length, 1); assert.equal(loaded.rows.length, 1);
  assert.deepEqual([...loaded.acceptedGoals.get(f.item.id)], ['mate']);
  assert.equal(loaded.acceptedPuzzles.get(f.item.id)[0].goal.moves, 1);
  assert.deepEqual(loaded.receipt.map(row => row.file), ['verification.json', 'attempts.jsonl']);
  assert(fs.readFileSync(path.join(f.directory, 'attempts.jsonl')).equals(before));
  loaded.verifyUnchanged();
});

test('baseline locks, torn journals and links are rejected without repairing source data', async t => {
  const f = await fixture(t), journal = path.join(f.directory, 'attempts.jsonl'), original = fs.readFileSync(journal);
  for (const lock of ['.multipv-verification.lock', '.multipv-verification.lock.reclaim']) {
    fs.writeFileSync(path.join(f.directory, lock), 'busy');
    await assert.rejects(baseline.loadBaseline(f.directory, f.options), /stop the old verifier/); fs.unlinkSync(path.join(f.directory, lock));
  }
  fs.appendFileSync(journal, '{"interrupted":'); const torn = fs.readFileSync(journal);
  await assert.rejects(baseline.loadBaseline(f.directory, f.options), /Incomplete verification journal/);
  assert(fs.readFileSync(journal).equals(torn)); assert(!fs.readdirSync(f.directory).some(name => name.startsWith('interrupted-tail.')));
  fs.writeFileSync(journal, original); fs.renameSync(journal, journal + '.saved'); fs.symlinkSync(journal + '.saved', journal);
  await assert.rejects(baseline.loadBaseline(f.directory, f.options), /ordinary unlinked/);
});

test('a rehashed owner cannot reassign source, nomination schedule or implementation files', async t => {
  const f = await fixture(t), original = clone(f.owner);
  for (const mutate of [o => o.identity.sourceHash = old.sha('different'),
    o => o.identity.nominations.push(old.sha('other')), o => o.identity.sourceFiles[0].bytes++,
    o => o.identity.implementations[0].file = '/etc/passwd',
    o => o.identity.rulesBinaries[0].file = '../../outside',
    o => o.identity.rulesBinaries[1].sha256 = old.sha('changed'),
    o => o.settings.proofNodes = 0]) {
    Object.assign(f.owner, clone(original)); mutate(f.owner); f.write();
    await assert.rejects(baseline.loadBaseline(f.directory, f.options));
  }
});

test('rehashed completed rows must still bind to their owned nomination and proof', async t => {
  const f = await fixture(t), original = clone(f.record);
  for (const mutate of [r => r.positionId = old.sha('elsewhere'), r => r.nomination.move = 'g8f8',
    r => r.puzzles[0].initialMoves = [], r => r.puzzles[0].provenance.gameId = 'unrelated',
    r => r.puzzles[0].provenance.continuation.rank = 5, r => r.proofs = [],
    r => r.puzzles[0].relevance = { classification: 'unknown' },
    r => r.puzzles[0].pieces.involved = ['king'], r => r.puzzles[0].solution.move = 'g6g5']) {
    for (const key of Object.keys(f.record)) delete f.record[key]; Object.assign(f.record, clone(original));
    mutate(f.record); f.write(); await assert.rejects(baseline.loadBaseline(f.directory, f.options));
  }
});

test('captured receipts detect later mutation and active resumption; unknown rows do not become accepted goals', async t => {
  const f = await fixture(t); f.record.puzzles = []; f.record.proofs = [{ goal: 'material', proof: { status: 'unproven', reason: 'proof-node-limit' } }]; f.write();
  const loaded = await baseline.loadBaseline(f.directory, f.options);
  assert.equal(loaded.puzzles.length, 0); assert.equal(loaded.acceptedGoals.size, 0);
  fs.appendFileSync(path.join(f.directory, 'attempts.jsonl'), '\n');
  assert.throws(loaded.verifyUnchanged, /changed during import/);
  f.write(); fs.writeFileSync(path.join(f.directory, '.multipv-verification.lock'), 'resumed');
  assert.throws(loaded.verifyUnchanged, /stop the old verifier/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(baseline.loadBaseline(f.directory, { ...f.options, signal: controller.signal }), { name: 'AbortError' });
});
