'use strict';

// A real legal two-ply fairy-piece finish verifies the frozen-input contract.
// No native engine search or strength game is collected by these fixtures.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { sourceReceipt } = require('../scripts/puzzles/generate');
const { planMiningGames, candidatesForMiningGame } = require('../scripts/puzzles/mining-sources');
const { DEFAULTS } = require('../scripts/mine-puzzles');
const { loadBaseline } = require('../scripts/puzzles/study-inputs');
const { createMatchRules } = require('../dist/balance-rules.cjs');
const profile = require('../src/playable-v19-level3-expanded-profile.json');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = value => sha(JSON.stringify(value));
const json = file => JSON.parse(fs.readFileSync(file));
const ROOT = path.resolve(__dirname, '..');
function implementation() {
  const moduleFile = require.resolve('ffish-es6');
  return { analysis: require('../scripts/puzzles/mining').ANALYSIS_FILES.map(file => ({ file,
    sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
  privateRules: [moduleFile, path.join(path.dirname(moduleFile), 'ffish.wasm')].map(file => ({
    file: path.relative(ROOT, file).split(path.sep).join('/'), sha256: sha(fs.readFileSync(file)),
  })) };
}
let rules;
test.before(async () => { rules = await createMatchRules({ profile }); });
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-study-inputs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const baseline = path.join(root, 'baseline'), sourceRoot = path.join(root, 'source');
  fs.mkdirSync(baseline); fs.mkdirSync(sourceRoot);
  const sourceFile = path.join(sourceRoot, 'fixture.txt'); fs.writeFileSync(sourceFile, 'Synthetic source fixture, no strength evidence.');
  const sourceHash = sha(fs.readFileSync(sourceFile));
  const letter = profile.registry.allocations.find(row => row.id === 'rook.purple@10').letter.toUpperCase();
  const board = rules.createBoard(`6k1/${letter}7/5K2/8/8/8/8/8 b - - 0 1`), startFen = board.fen();
  const moves = ['g8h8', 'a7g7'], sans = [];
  for (const move of moves) { sans.push(board.san(move)); assert.ok(board.push(move)); }
  const record = { id: 'fixture-vanguard-game', attempt: 1, status: 'completed', result: '1-0', reason: 'checkmate',
    startFen, finalFen: board.fen(), moves, sans, openingMoves: [], openingId: 'fixture-start' };
  board.dispose();
  const context = { key: 'fixture-context', profile, records: [record], rulesFactory: async () => rules,
    identity: { runId: 'fixture-source-run', stageKey: 'fixture-stage', engineSha256: 'a'.repeat(64) } };
  const source = { root: sourceRoot, manifest: { runId: context.identity.runId, format: 'synthetic-fixture' }, state: { targetOpenings: 1 },
    files: [{ file: sourceFile, sha256: sourceHash }], contexts: [context],
    verify() { assert.equal(sha(fs.readFileSync(sourceFile)), sourceHash, 'synthetic source bytes changed'); } };
  const settings = { ...DEFAULTS, goals: ['mate'], minMoves: 1, maxMoves: 3, maxGames: 1 };
  const game = planMiningGames([source], 1)[0], candidates = await candidatesForMiningGame(game, settings);
  assert.equal(candidates.length, 1); const candidate = candidates[0];
  const provenance = { miningGameId: game.id, runId: context.identity.runId, stageKey: context.identity.stageKey,
    gameId: record.id, attempt: record.attempt, ply: candidate.ply, profileHash: profile.hash,
    registryHash: profile.registryHash, initialFen: record.startFen, initialMoves: record.moves.slice(0, candidate.ply),
    fen: candidate.fen, solverColor: candidate.solverColor };
  const row = { id: candidate.id, positionKey: candidate.key, status: 'rejected', reason: 'fixture-rejected', provenance,
    search: { nodes: settings.nodes, score: { type: 'mate', value: 1 }, move: 'a7g7', pv: ['a7g7'] } };
  const payload = { schemaVersion: 1, identity: { format: 'levelup-puzzle-mining-v2', engineSha256: sha(fs.readFileSync(process.execPath)),
    sources: sourceReceipt([source]), ...implementation() }, settings, createdAt: 'fixture' };
  const owner = { ...payload, hash: hash(payload) };
  const ownerFile = path.join(baseline, 'mining.json'), journal = path.join(baseline, 'candidates.jsonl');
  fs.writeFileSync(ownerFile, JSON.stringify(owner)); fs.writeFileSync(journal, JSON.stringify(row) + '\n');
  return { root, baseline, source, row, owner, record, ownerFile, journal, sourceFile,
    load: () => loadBaseline({ directory: baseline, sources: [source], enginePath: process.execPath }) };
}
function snapshot(directory) { return new Map(fs.readdirSync(directory).map(name => [name, fs.readFileSync(path.join(directory, name))])); }

test('frozen baseline roots retain exact source history, cached screen and order without changing any file', async t => {
  const f = await fixture(t), before = snapshot(f.baseline), result = await f.load();
  assert.equal(result.roots.length, 1); const root = result.roots[0];
  assert.equal(root.id, f.row.id); assert.equal(root.kind, 'recorded'); assert.equal(root.fen, f.row.provenance.fen);
  assert.deepEqual(root.initialMoves, ['g8h8']); assert.equal(root.baselineRow.search.nodes, 320000);
  assert.equal(root.game.record.id, f.record.id); assert.equal(root.rules, undefined);
  assert.equal(result.ownerHash, f.owner.hash); assert.match(result.baselineHash, /^[a-f0-9]{64}$/);
  assert.equal(result.verify(), true); assert.deepEqual(snapshot(f.baseline), before);
  assert.notEqual(result.baselineHash, result.ownerHash, 'root-set receipt is distinct from the owner settings hash');
});

test('active locks, torn tails and linked journals are rejected without cleanup or repair', async t => {
  const f = await fixture(t), lock = path.join(f.baseline, '.puzzle-mining.lock');
  fs.writeFileSync(lock, 'active'); await assert.rejects(f.load(), /Finish or stop the baseline/); assert.ok(fs.existsSync(lock));
  fs.unlinkSync(lock); const original = fs.readFileSync(f.journal); fs.appendFileSync(f.journal, '{interrupted');
  const torn = fs.readFileSync(f.journal); await assert.rejects(f.load(), /incomplete tail/); assert.deepEqual(fs.readFileSync(f.journal), torn);
  fs.writeFileSync(f.journal, original);
  if (process.platform !== 'win32') {
    const stored = path.join(f.root, 'stored-journal'); fs.renameSync(f.journal, stored); fs.symlinkSync(stored, f.journal);
    await assert.rejects(f.load(), /ordinary files/); assert.ok(fs.lstatSync(f.journal).isSymbolicLink());
  }
});

test('baseline ownership, analysis-engine identity and source receipts are checked before cached reuse', async t => {
  const f = await fixture(t);
  const changed = structuredClone(f.owner); changed.settings.nodes++; fs.writeFileSync(f.ownerFile, JSON.stringify(changed));
  await assert.rejects(f.load(), /ownership changed/);
  fs.writeFileSync(f.ownerFile, JSON.stringify(f.owner));
  const engine = path.join(f.root, 'other-engine'); fs.writeFileSync(engine, 'Different binary');
  await assert.rejects(loadBaseline({ directory: f.baseline, sources: [f.source], enginePath: engine }), /identical baseline analysis engine/);
  const other = structuredClone(f.owner); other.identity.sources[0].contexts[0].profileHash = 'c'.repeat(64);
  const { hash: oldHash, ...payload } = other; other.hash = hash(payload); fs.writeFileSync(f.ownerFile, JSON.stringify(other));
  await assert.rejects(f.load(), /source games, rules or profiles changed/);
});

test('cached budgets, duplicate candidate identities and forged root provenance cannot become a study', async t => {
  const f = await fixture(t);
  for (const [mutate, message] of [
    [row => { row.search.nodes++; }, /screening budget/],
    [row => { row.search.pv = ['not-a-move']; }, /principal variation/],
    [row => { row.provenance.initialMoves = ['g8h7']; }, /source history/],
    [row => { row.provenance.fen = row.provenance.fen.replace(' w ', ' b '); row.id = hash([row.provenance.miningGameId, row.provenance.ply, row.provenance.fen]); }, /root FEN/],
  ]) {
    const row = structuredClone(f.row); mutate(row); fs.writeFileSync(f.journal, JSON.stringify(row) + '\n');
    await assert.rejects(f.load(), message);
  }
  fs.writeFileSync(f.journal, JSON.stringify(f.row) + '\n' + JSON.stringify(f.row) + '\n');
  await assert.rejects(f.load(), /journal identity/);
});

test('all source moves after the sampled root must still replay to the recorded terminal result', async t => {
  const f = await fixture(t); f.record.moves[1] = 'a7a8'; delete f.record.sans;
  await assert.rejects(f.load(), /source game outcome/);
});

test('a captured baseline receipt detects later optional files, decisions, source edits and restarted workers', async t => {
  const f = await fixture(t), result = await f.load();
  const optional = path.join(f.baseline, 'puzzles.json'); fs.writeFileSync(optional, '{}');
  assert.throws(() => result.verify(), /baseline files changed/); fs.unlinkSync(optional);
  fs.appendFileSync(f.journal, '\n'); assert.throws(() => result.verify(), /baseline files changed/);
  fs.writeFileSync(f.journal, JSON.stringify(f.row) + '\n'); assert.equal(result.verify(), true);
  fs.writeFileSync(f.sourceFile, 'edited'); assert.throws(() => result.verify(), /source bytes changed/);
});

test('duplicate-position rows without a screening result remain explicit rather than inventing a cached evaluation', async t => {
  const f = await fixture(t), row = structuredClone(f.row); row.status = 'duplicate'; delete row.search;
  fs.writeFileSync(f.journal, JSON.stringify(row) + '\n');
  const result = await f.load(); assert.equal(result.roots[0].baselineRow.search, undefined);
});

test('cached analysis accepts its exact Windows CRLF spelling but rejects changed code and rule binaries', async t => {
  const f = await fixture(t), windows = structuredClone(f.owner);
  for (const file of windows.identity.analysis) {
    const lf = fs.readFileSync(path.join(ROOT, file.file), 'utf8').replace(/\r\n/g, '\n');
    file.sha256 = sha(lf.replace(/\n/g, '\r\n'));
  }
  const { hash: previous, ...windowsPayload } = windows; windows.hash = hash(windowsPayload);
  fs.writeFileSync(f.ownerFile, JSON.stringify(windows)); assert.equal((await f.load()).roots.length, 1);
  for (const change of [owner => { owner.identity.analysis[0].sha256 = 'e'.repeat(64); },
    owner => { owner.identity.privateRules[1].sha256 = 'e'.repeat(64); },
    owner => { owner.identity.analysis.push(owner.identity.analysis[0]); }]) {
    const owner = structuredClone(f.owner); change(owner);
    const { hash: oldHash, ...payload } = owner; owner.hash = hash(payload);
    fs.writeFileSync(f.ownerFile, JSON.stringify(owner));
    await assert.rejects(f.load(), /matching baseline analysis\/rules build/);
  }
});
