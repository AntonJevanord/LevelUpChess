'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPlan } = require('../scripts/puzzles/collection-plan');
const { createRules } = require('../scripts/puzzles/collection-run');
const binding = require('../scripts/puzzles/practical/hanger-screen-v1');
const command = require('../scripts/screen-hanger-mates');

async function fixture() {
  const profile = buildPlan().profile, rules = await createRules(profile);
  const startFen = '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', history = ['e8e7', 'e1e2'];
  const board = rules.createBoard(startFen);
  let preFen;
  try {
    for (const move of history) assert(board.push(move));
    preFen = board.fen();
    assert(board.push('d7d5'));
    assert.match(board.fen(), / w - d6 /);
    assert(board.moves().includes('e5d6'), 'en passant must survive the setup move');
  } finally { board.dispose(); }
  const record = { id: 'pegasus-ep', attempt: 1, status: 'completed', result: '1-0',
    startFen, openingMoves: [...history], moves: [...history, 'd7d5', 'e5d6'] };
  const context = { key: 'pegasus-ep', profile, records: [record],
    identity: { runId: 'ep-fixture', stageKey: 'test' }, rulesFactory: async () => rules };
  const source = { root: '/fixture/pegasus-source', contexts: [context], files: [], verify() { return true; } };
  const row = { format: binding.FORMAT, gameId: record.id, ply: 2, FEN: preFen, setupMove: 'd7d5',
    Moves: ['d7d5', 'e5d6'], solverColor: 'w', mateMoves: 3,
    source: 'played', observedMove: 'd7d5', multipvRank: 1, verified: false };
  return { source, context, record, profile, rules, row };
}

test('a Pegasus hanger setup is replayed from source history and preserves en passant', async () => {
  const f = await fixture(), rows = binding.parseCandidates(Buffer.from(JSON.stringify(f.row) + '\n'));
  const games = binding.indexSourceGames(f.source), bound = await binding.bindCandidate(rows[0], games);
  assert.deepEqual(bound.initialMoves, f.record.openingMoves);
  assert.equal(bound.initialFen, f.record.startFen);
  assert.equal(bound.preFen, f.row.FEN);
  assert.match(bound.fen, / w - d6 /);
  const solver = bound.rules.createBoard(bound.fen);
  try { assert(solver.moves().includes('e5d6')); } finally { solver.dispose(); }
  const calls = [];
  const result = await binding.screenCandidate({ candidate: f.row, binding: bound,
    perft: async query => { calls.push('perft'); const board = f.rules.createBoard(query.fen);
      try { return board.moves(); } finally { board.dispose(); } },
    analyze: async query => { calls.push('analyze'); assert.equal(query.fen, bound.fen);
      return { complete: false, lines: [], reason: 'fixture-incomplete' }; } });
  assert.deepEqual(calls, ['perft', 'analyze']);
  assert.equal(result.policyEligible, false);
  assert.equal(result.question.FEN, f.row.FEN);
  assert.equal(result.question.setupMove, f.row.setupMove);
  assert.deepEqual(result.question.initialMoves, [...f.record.openingMoves, f.row.setupMove]);
  assert.equal(result.question.fen, bound.fen);
  const replay = f.rules.createBoard(result.question.initialFen);
  try {
    for (const move of result.question.initialMoves) assert(replay.push(move));
    assert.equal(replay.fen(), result.question.fen);
    assert(replay.moves().includes('e5d6'));
  } finally { replay.dispose(); }
  assert.equal(result.question.actualMateMoves, null);
  assert.equal(result.scope.includes('not a completed puzzle proof'), true);
});

test('invalid nominations and source mismatches are rejected before native analysis', async () => {
  const f = await fixture(), games = binding.indexSourceGames(f.source);
  for (const changed of [
    { Moves: ['e5d6', 'd7d5'] }, { verified: true }, { mateMoves: 4 }, { setupMove: 'bad' },
  ]) assert.throws(() => binding.parseCandidates(Buffer.from(JSON.stringify({ ...f.row, ...changed }) + '\n')));
  for (const changed of [
    { FEN: f.row.FEN.replace('3pk3', '4k3') }, { solverColor: 'b' }, { setupMove: 'd7d4', Moves: ['d7d4'] },
    { gameId: 'missing' }, { ply: 99 },
  ]) await assert.rejects(binding.bindCandidate({ ...f.row, ...changed }, games), undefined,
    JSON.stringify(changed));
  const bound = await binding.bindCandidate(f.row, games);
  await assert.rejects(binding.screenCandidate({ candidate: f.row, binding: bound,
    perft: async () => [], analyze: async () => { throw Error('No engine query after parity mismatch.'); } }), /Native and archived/);
});

test('known empty gated-rights spelling is normalized without changing the submitted nomination', async () => {
  const f = await fixture();
  f.context.identity.serializationAdapter = 'canonical-empty-gated-rights-v1';
  const native = f.row.FEN.replace(' b - - ', ' b  - ');
  assert.notEqual(native, f.row.FEN);
  const changed = { ...f.row, FEN: native };
  const result = await binding.bindCandidate(changed, binding.indexSourceGames(f.source));
  assert.equal(result.preFen, f.row.FEN);
  assert.equal(changed.FEN, native);
});

test('owned hanger command saves a Lichess-style setup and resumes without replaying finished rows', async t => {
  const f = await fixture();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hanger-screen-fixture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  f.source.root = path.join(root, 'source'); fs.mkdirSync(f.source.root);
  const input = path.join(root, 'hanger.jsonl'), out = path.join(root, 'screen'), engine = path.join(root, 'fake-engine');
  fs.writeFileSync(input, JSON.stringify(f.row) + '\n'); fs.writeFileSync(engine, 'fixed fake engine binary');
  let searches = 0, starts = 0;
  class Engine {
    constructor(settings) { assert.equal(settings.variant, f.profile.variant); assert.equal(settings.options.threads, 1); }
    async start() { starts++; return { idname: 'fixture' }; }
    async newGame() {}
    async perft({ fen }) { const board = f.rules.createBoard(fen);
      try { return board.moves(); } finally { board.dispose(); } }
    async searchMultiPV() { searches++; return { complete: false, lines: [], reason: 'fixture-incomplete' }; }
    async close() {}
  }
  const deps = { loadSources: () => f.source, Engine, log() {} };
  const checked = await command.run({ source: f.source.root, input, check: true }, deps);
  assert.equal(checked.positions, 1); assert.equal(starts, 0);
  const report = await command.run({ source: f.source.root, input, out, engine, nodes: 1000, depth: 7 }, deps);
  assert.equal(report.state, 'complete'); assert.equal(report.completed, 1); assert.equal(searches, 1);
  const saved = fs.readFileSync(path.join(out, 'results.jsonl'));
  const row = JSON.parse(saved.toString('utf8'));
  assert.equal(row.screen.question.setupMove, 'd7d5');
  assert.match(row.screen.question.fen, / w - d6 /);
  assert.equal(row.screen.engineSearches, 1);
  const repeated = await command.run({ resume: out, engine }, deps);
  assert.equal(repeated.state, 'complete'); assert.equal(searches, 1);
  assert(fs.readFileSync(path.join(out, 'results.jsonl')).equals(saved));
  fs.truncateSync(path.join(out, 'results.jsonl'), saved.length - 1);
  await command.run({ resume: out, engine }, deps);
  assert(fs.readFileSync(path.join(out, 'results.jsonl')).equals(saved), 'a complete final row only needs its newline restored');
  fs.appendFileSync(path.join(out, 'results.jsonl'), '{"interrupted":');
  await command.run({ resume: out, engine }, deps);
  assert(fs.readFileSync(path.join(out, 'results.jsonl')).equals(saved), 'an incomplete tail is saved and removed');
  assert(fs.readdirSync(out).some(name => name.startsWith('interrupted-tail-')));
  assert.equal(searches, 1);
  assert.throws(() => command.parseArgs(['--resume', out, '--depth', '9']), /Resume retains/);
});
