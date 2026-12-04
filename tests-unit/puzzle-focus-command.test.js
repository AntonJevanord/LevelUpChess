'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const command = require('../scripts/focus-puzzles');
const required = ['--run', 'source', '--baseline', 'baseline', '--out', 'focused'];
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-focus-command-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const baselineFile = path.join(root, 'baseline.txt'); fs.writeFileSync(baselineFile, 'unchanged baseline receipt');
  const roots = [
    ...Array.from({ length: 617 }, (_, index) => ({ id: command.sha(['material', index]), baselineRow: { proof: { goal: 'material', reason: 'proof-time-limit' } } })),
    ...Array.from({ length: 14 }, (_, index) => ({ id: command.sha(['mate', index]), baselineRow: { proof: { goal: 'mate', reason: 'proof-time-limit' } } })),
    { id: command.sha('proved'), baselineRow: { proof: { goal: 'mate', status: 'proved' } } },
    { id: command.sha('short'), baselineRow: { proof: { goal: 'mate', status: 'too-short' } } },
  ];
  const calls = { baseline: 0, verified: 0 }, baseline = { directory: root, roots, baselineHash: 'a'.repeat(64),
    owner: { hash: 'b'.repeat(64), settings: { minMoves: 2, maxMoves: 3, proofMs: 15000, proofNodes: 500000, goals: ['mate', 'material'] } },
    verify() { calls.verified++; assert.equal(fs.readFileSync(baselineFile, 'utf8'), 'unchanged baseline receipt'); } };
  const signals = new EventEmitter();
  const dependencies = { signals, log() {}, enginePath: '/supported-engine', native: {},
    load: directory => ({ root: directory }), loadBaseline: async () => { calls.baseline++; return baseline; } };
  return { root, baselineFile, baseline, calls, signals, dependencies };
}
function saveOwner(directory, settings, baselineHash) {
  fs.mkdirSync(directory, { recursive: true });
  const payload = { schemaVersion: 1, identity: { format: 'levelup-puzzle-mining-v3', baselineHash }, settings };
  fs.writeFileSync(path.join(directory, 'mining.json'), JSON.stringify({ ...payload, hash: command.sha(payload) }));
}

test('focus CLI defaults to mate timeouts and rejects changed resume settings or unsupported goals', () => {
  assert.deepEqual(command.parseArgs(required), { runs: ['source'], baseline: 'baseline', out: 'focused', subset: 'mate-timeouts', settings: { mode: 'roots' } });
  const parsed = command.parseArgs([...required, '--subset', 'all', '--pv', '--proof-ms', '0', '--limit-roots', '20', '--min-moves', '1', '--max-moves', '5']);
  assert.equal(parsed.subset, 'all'); assert.equal(parsed.settings.mode, 'pv'); assert.equal(parsed.settings.proofMs, 0);
  assert.equal(parsed.limitRoots, 20);
  for (const args of [[], ['--run', 'x', '--out', 'n'], [...required, '--subset', 'material'], [...required, '--goals', 'material'],
    [...required, '--proof-ms', '-1'], [...required, '--proof-ms', '600001'], [...required, '--proof-nodes', '0'],
    [...required, '--limit-roots', '0'], [...required, '--min-moves', '4', '--max-moves', '2'],
    [...required, '--resume', 'saved'], ['--run', 's', '--baseline', 'b', '--resume', 'r', '--subset', 'all'],
    ['--run', 's', '--baseline', 'b', '--resume', 'r', '--pv'], ['--run', 's', '--baseline', 'b', '--resume', 'r', '--proof-ms', '0']]) {
    assert.throws(() => command.parseArgs(args), args.join(' '));
  }
});

test('default focus selects exactly fourteen mate timeouts, leaves material out and keeps the original move bounds', async t => {
  const f = fixture(t), before = fs.readFileSync(f.baselineFile);
  await command.main(required, { ...f.dependencies, study: async request => {
    const selected = await request.baselineLoader();
    assert.equal(selected.roots.length, 14); assert.ok(selected.roots.every(root => root.baselineRow.proof.goal === 'mate'));
    assert.deepEqual(request.settings.goals, ['mate']); assert.equal(request.settings.proofMs, 60000);
    assert.equal(request.settings.minMoves, 2); assert.equal(request.settings.maxMoves, 3); assert.equal(request.settings.limitRoots, 0);
    assert.equal(request.settings.focus.selectedRootIds.length, 14); assert.equal(selected.baselineHash, command.sha(request.settings.focus));
    assert.equal(request.settings.focus.originalBaselineHash, f.baseline.baselineHash);
    assert.equal(request.settings.focus.adapterSha256, command.adapterSha256());
    return { checked: true };
  } });
  assert.deepEqual(fs.readFileSync(f.baselineFile), before); assert.equal(f.calls.baseline, 1); assert.equal(f.calls.verified, 1);
  assert.equal(f.signals.listenerCount('SIGINT'), 0); assert.equal(f.signals.listenerCount('SIGTERM'), 0);
});

test('all-root wider/PV studies still disable material verification and honor an explicit matched subset', async t => {
  const f = fixture(t);
  await command.main([...required, '--subset', 'all', '--pv', '--min-moves', '1', '--max-moves', '5', '--limit-roots', '20'], {
    ...f.dependencies, study: async request => {
      assert.deepEqual(request.settings.goals, ['mate']); assert.equal(request.settings.mode, 'pv'); assert.equal(request.settings.proofMs, 15000);
      assert.equal(request.settings.minMoves, 1); assert.equal(request.settings.maxMoves, 5);
      assert.equal((await request.baselineLoader()).roots.length, 20); assert.equal(request.settings.focus.subset, 'all');
    },
  });
});

test('resume binds the exact selected IDs, source receipt and adapter while passing no setting overrides', async t => {
  const f = fixture(t), out = path.join(f.root, 'saved'); let settings;
  await command.main([...required.slice(0, -1), out, '--limit-roots', '5'], { ...f.dependencies, study: async request => {
    settings = request.settings; const baseline = await request.baselineLoader(); saveOwner(out, settings, baseline.baselineHash);
  } });
  const args = ['--run', 'source', '--baseline', 'baseline', '--resume', out];
  await command.main(args, { ...f.dependencies, study: async request => {
    assert.equal(request.resume, true); assert.deepEqual(request.settings, {}); assert.equal((await request.baselineLoader()).roots.length, 5);
  } });
  const changed = structuredClone(settings); changed.focus.adapterSha256 = 'f'.repeat(64); saveOwner(out, changed, 'irrelevant');
  await assert.rejects(command.main(args, { ...f.dependencies, study() { assert.fail('must not run altered adapter'); } }), /selection or adapter changed/);
  const alteredIds = structuredClone(settings); alteredIds.focus.selectedRootIds.reverse(); saveOwner(out, alteredIds, 'irrelevant');
  await assert.rejects(command.main(args, f.dependencies), /selected roots differ/);
  saveOwner(out, settings, command.sha(settings.focus)); f.baseline.baselineHash = 'c'.repeat(64);
  await assert.rejects(command.main(args, f.dependencies), /selection or adapter changed/);
});

test('empty selections fail before studying and errors always release abort controls', async t => {
  const f = fixture(t); f.baseline.roots = [];
  await assert.rejects(command.main(required, { ...f.dependencies, study() { assert.fail('empty selection must not run'); } }), /No frozen roots/);
  assert.equal(f.signals.listenerCount('SIGINT'), 0); assert.equal(f.signals.listenerCount('SIGTERM'), 0);
  f.baseline.roots = [{ id: command.sha('selected'), baselineRow: { proof: { goal: 'mate', reason: 'proof-time-limit' } } }];
  await assert.rejects(command.main(required, { ...f.dependencies, study: async request => {
    f.signals.emit('SIGINT'); assert.ok(request.signal.aborted); throw new Error('fixture stop');
  } }), /fixture stop/);
  assert.equal(f.signals.listenerCount('SIGINT'), 0); assert.equal(f.signals.listenerCount('SIGTERM'), 0);
});

test('help performs no loading and saved owners must retain their exact schema and checksum', async t => {
  const logs = [];
  await command.main(['--help'], { log: value => logs.push(value), load() { assert.fail('help must not load'); } });
  assert.match(logs[0], /60 seconds/); assert.match(logs[0], /node-only/);
  const f = fixture(t), out = path.join(f.root, 'owner'); saveOwner(out, { focus: {} }, 'test');
  const file = path.join(out, 'mining.json'), parsed = JSON.parse(fs.readFileSync(file)); parsed.settings.goals = ['material'];
  fs.writeFileSync(file, JSON.stringify(parsed)); assert.throws(() => command.readOwner(out), /ownership changed/);
});

test('focused selection integrates with the actual study, verifies a legal mate and resumes without rescreening', async t => {
  // The saved timeout marker is synthetic. The position, continuation and
  // proof are real; this fixture measures protocol behavior, not strength.
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-focus-integration-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const sourceRoot = path.join(base, 'source'), baselineRoot = path.join(base, 'baseline'), out = path.join(base, 'focused');
  fs.mkdirSync(sourceRoot); fs.mkdirSync(baselineRoot);
  const sourceFile = path.join(sourceRoot, 'fixture.txt'), baselineFile = path.join(baselineRoot, 'fixture.txt');
  fs.writeFileSync(sourceFile, 'Synthetic legal source; no native strength games.');
  fs.writeFileSync(baselineFile, 'Synthetic saved screen and timeout marker.');
  const sourceBytes = fs.readFileSync(sourceFile), baselineBytes = fs.readFileSync(baselineFile);
  const profile = require('../src/playable-v19-level3-expanded-profile.json');
  const rules = await require('../dist/balance-rules.cjs').createMatchRules({ profile });
  const native = require('../dist/rules-node.cjs');
  const { positionKey } = require('../scripts/puzzles/mate-proof');
  const { study } = require('../scripts/puzzles/study');
  const board = rules.createBoard('6k1/X7/5K2/8/8/8/8/8 b - - 0 1');
  let startFen, rootFen, key, finalFen;
  const moves = ['g8h8', 'a7g7'], sans = [];
  try {
    startFen = board.fen(); sans.push(board.san(moves[0])); assert.ok(board.push(moves[0]));
    rootFen = board.fen(); key = `${profile.hash}:${positionKey(board)}`;
    sans.push(board.san(moves[1])); assert.ok(board.push(moves[1]));
    finalFen = board.fen(); assert.deepEqual(board.outcome(), { result: '1-0', reason: 'checkmate' });
  } finally { board.dispose(); }
  const record = { id: 'fixture-vanguard-finish', attempt: 1, status: 'completed', result: '1-0', reason: 'checkmate',
    startFen, finalFen, moves, sans, openingMoves: [], openingId: 'fixture-start' };
  const context = { key: 'fixture-context', profile, records: [record], rulesFactory: async () => rules,
    identity: { runId: 'fixture-source-run', stageKey: 'fixture-stage', engineSha256: 'a'.repeat(64) } };
  const source = { root: sourceRoot, manifest: { runId: context.identity.runId, format: 'synthetic-fixture' }, state: { targetOpenings: 1 },
    files: [{ file: sourceFile, sha256: command.sha(sourceBytes) }], contexts: [context],
    verify() { assert.deepEqual(fs.readFileSync(sourceFile), sourceBytes); } };
  const game = { id: command.sha('fixture-mining-game'), context, record };
  const selectedId = command.sha([game.id, 1, rootFen]);
  const selected = { id: selectedId, fen: rootFen, key, ply: 1, solverColor: 'w', initialMoves: [moves[0]],
    kind: 'recorded', game, baselineRow: { proof: { goal: 'mate', reason: 'proof-time-limit' },
      search: { nodes: 320000, score: { type: 'mate', value: 1 }, move: moves[1], pv: [moves[1]] } } };
  const material = { id: command.sha('unselected-material-timeout'), baselineRow: { proof: { goal: 'material', reason: 'proof-time-limit' } } };
  const baseline = { directory: baselineRoot, roots: [material, selected], baselineHash: 'a'.repeat(64),
    owner: { hash: 'b'.repeat(64), identity: { privateRules: [] }, settings: {
      ...require('../scripts/mine-puzzles').DEFAULTS, minMoves: 1, maxMoves: 3, goals: ['mate', 'material'], variantShare: 100,
    } }, verify() { source.verify(); assert.deepEqual(fs.readFileSync(baselineFile), baselineBytes); } };
  const calls = { starts: 0, closes: 0, searches: 0, loaded: 0 };
  class FakeEngine {
    async start() { calls.starts++; } async close() { calls.closes++; }
    async perft({ fen }) { const probe = rules.createBoard(fen); try { return probe.moves(); } finally { probe.dispose(); } }
    async search() { calls.searches++; throw new Error('The exact saved screen must be reused.'); }
  }
  let replayFactory;
  const dependencies = { load: () => source, enginePath: process.execPath, native, log() {},
    loadBaseline: async () => { calls.loaded++; return baseline; }, study: async request => {
      assert.deepEqual(request.settings.goals || ['mate'], ['mate']);
      const filtered = await request.baselineLoader(); assert.deepEqual(filtered.roots.map(root => root.id), [selectedId]);
      replayFactory = request.createGame; return study({ ...request, Engine: FakeEngine });
    } };
  const args = ['--run', sourceRoot, '--baseline', baselineRoot];
  const first = await command.main([...args, '--out', out], dependencies);
  assert.equal(first.rows.length, 1); assert.equal(first.rows[0].status, 'verified'); assert.equal(first.rows[0].search.cached, true);
  assert.equal(first.pack.puzzles.length, 1); assert.equal(first.pack.puzzles[0].goal.moves, 1);
  await require('../src/puzzle-data').replayPuzzle(first.pack.puzzles[0], { createGame: replayFactory });
  const ownerBytes = fs.readFileSync(path.join(out, 'mining.json')), starts = calls.starts;
  const resumed = await command.main([...args, '--resume', out], dependencies);
  assert.equal(resumed.pack.puzzles.length, 1); assert.equal(calls.starts, starts); assert.equal(calls.searches, 0);
  assert.equal(calls.starts, calls.closes); assert.equal(calls.loaded, 2);
  assert.deepEqual(fs.readFileSync(path.join(out, 'mining.json')), ownerBytes);
  assert.deepEqual(fs.readFileSync(sourceFile), sourceBytes); assert.deepEqual(fs.readFileSync(baselineFile), baselineBytes);
});
