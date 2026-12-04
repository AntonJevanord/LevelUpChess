'use strict';

// Legal short finishes and scripted screens verify the comparison protocol.
// These fixtures collect no native search results or playing-strength games.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { study } = require('../scripts/puzzles/study');
const { sourceReceipt } = require('../scripts/puzzles/generate');
const { planMiningGames } = require('../scripts/puzzles/mining-sources');
const { positionKey, proveMate } = require('../scripts/puzzles/mate-proof');
const { createMatchRules } = require('../dist/balance-rules.cjs');
const native = require('../dist/rules-node.cjs');
const mining = require('../scripts/puzzles/mining');
const { DEFAULTS } = require('../scripts/mine-puzzles');
const compare = require('../scripts/puzzles/compare-mining');
const profile = require('../src/playable-v19-level3-expanded-profile.json');
const ROOT = path.resolve(__dirname, '..');
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
let rules;
test.before(async () => { rules = await createMatchRules({ profile }); await native.initVariantRules(profile.variant); });
function implementation() {
  const module = require.resolve('ffish-es6');
  return { analysis: mining.ANALYSIS_FILES.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
    privateRules: [module, path.join(path.dirname(module), 'ffish.wasm')].map(file => ({
      file: path.relative(ROOT, file).split(path.sep).join('/'), sha256: sha(fs.readFileSync(file)),
    })) };
}
async function fixture(t, two = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-study-runner-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const baseline = path.join(root, 'baseline'), sourceRoot = path.join(root, 'source'); fs.mkdirSync(baseline); fs.mkdirSync(sourceRoot);
  const sourceFile = path.join(sourceRoot, 'fixture.txt'); fs.writeFileSync(sourceFile, 'Legal synthetic protocol fixture; not balance evidence.');
  const sourceBytes = fs.readFileSync(sourceFile);
  const startFen = two ? '5rk1/6pp/4Q2N/8/8/8/8/XK6 b - - 0 1' : '6k1/X7/5K2/8/8/8/8/8 b - - 0 1';
  const moves = two ? ['g8h8', 'e6g8', 'f8g8', 'h6f7'] : ['g8h8', 'a7g7'];
  const board = rules.createBoard(startFen), sans = []; let fen, key;
  for (const [index, move] of moves.entries()) {
    sans.push(board.san(move)); assert.ok(board.push(move));
    if (index === 0) { fen = board.fen(); key = `${profile.hash}:${positionKey(board)}`; }
  }
  const outcome = board.outcome(); assert.equal(outcome.reason, 'checkmate');
  const record = { id: two ? 'fixture-mate-two' : 'fixture-vanguard-mate', attempt: 1, status: 'completed', ...outcome,
    startFen, finalFen: board.fen(), moves, sans, openingMoves: [], openingId: 'fixture-start' }; board.dispose();
  const context = { key: 'fixture-context', profile, records: [record], rulesFactory: async () => rules,
    identity: { runId: 'fixture-source-run', stageKey: 'fixture-stage', engineSha256: 'a'.repeat(64) } };
  const source = { root: sourceRoot, manifest: { runId: context.identity.runId, format: 'synthetic-fixture' }, state: { targetOpenings: 1 },
    files: [{ file: sourceFile, sha256: sha(sourceBytes) }], contexts: [context], verify() { assert.deepEqual(fs.readFileSync(sourceFile), sourceBytes); } };
  const game = planMiningGames([source], 1)[0], id = sha([game.id, 1, fen]);
  const settings = { ...DEFAULTS, minMoves: 2, maxMoves: 3, goals: ['mate'], maxGames: 1, variantShare: two ? 0 : 100, proofNodes: 10000, proofMs: 10000 };
  const payload = { schemaVersion: 1, identity: { format: 'levelup-puzzle-mining-v2', sources: sourceReceipt([source]),
    engineSha256: sha(fs.readFileSync(process.execPath)), ...implementation() }, settings, createdAt: 'fixture' };
  const owner = { ...payload, hash: sha(payload) }, row = { id, positionKey: key, status: 'rejected', reason: 'fixture-screen',
    search: { nodes: settings.nodes, score: { type: 'mate', value: two ? 2 : 1 }, move: moves[1], pv: moves.slice(1) },
    provenance: { miningGameId: game.id, runId: context.identity.runId, stageKey: context.identity.stageKey,
      gameId: record.id, attempt: 1, ply: 1, profileHash: profile.hash, registryHash: profile.registryHash,
      fen, solverColor: 'w', initialFen: startFen, initialMoves: [moves[0]] } };
  fs.writeFileSync(path.join(baseline, 'mining.json'), JSON.stringify(owner)); fs.writeFileSync(path.join(baseline, 'candidates.jsonl'), JSON.stringify(row) + '\n');
  const calls = { starts: 0, closes: 0, searches: 0 };
  class Engine {
    async start() { calls.starts++; } async close() { calls.closes++; }
    async perft({ fen }) { const value = rules.createBoard(fen); try { return value.moves(); } finally { value.dispose(); } }
    async search({ moves: history }) { calls.searches++; assert.equal(history.length, 3);
      return { move: 'h6f7', scoreInfo: { score: { type: 'mate', value: 1 }, pv: ['h6f7'] } }; }
  }
  return { root, baseline, source, calls, owner, row, record, Engine,
    request: { sources: [source], baselineDirectory: baseline, enginePath: process.execPath,
      createGame: (fen, variant) => new native.VariantGame(fen, variant), Engine, log() {} } };
}
function snapshot(directory) { return new Map(fs.readdirSync(directory).map(name => [name, fs.readFileSync(path.join(directory, name))])); }

test('the wider-root study reuses cached screening, proves a real exclusive mate and resumes without fresh searches', async t => {
  const f = await fixture(t), baselineBytes = snapshot(f.baseline), out = path.join(f.root, 'wide');
  const first = await study({ ...f.request, out });
  assert.equal(first.rows.length, 1); assert.equal(first.rows[0].status, 'verified'); assert.equal(first.rows[0].search.cached, true);
  assert.equal(first.rows[0].puzzle.goal.moves, 1); assert.equal(first.pack.puzzles.length, 1); assert.equal(f.calls.searches, 0);
  await require('../src/puzzle-data').replayPuzzle(first.pack.puzzles[0], { createGame: f.request.createGame });
  const starts = f.calls.starts, resumed = await study({ ...f.request, out, resume: true });
  assert.equal(resumed.rows.length, 1); assert.equal(f.calls.starts, starts); assert.equal(f.calls.starts, f.calls.closes);
  assert.deepEqual(snapshot(f.baseline), baselineBytes);
  const compared = compare.loadRun(out); assert.equal(compared.cachedScreens, 1); assert.equal(compared.verified, 1);
});

test('PV roots keep full continuation histories, get new screening and share a one-per-parent export cap', async t => {
  const f = await fixture(t, true), out = path.join(f.root, 'pv'), proofTimes = [];
  const result = await study({ ...f.request, out, settings: { mode: 'pv', proofMs: 0 },
    mateProof: options => { proofTimes.push(options.timeLimitMs); return proveMate(options); } });
  assert.equal(result.rows.length, 2); assert.equal(result.rows[0].search.cached, true); assert.equal(result.rows[1].search.cached, false);
  assert.equal(f.calls.searches, 1); assert.equal(result.rows.filter(row => row.status === 'verified').length, 2);
  const derived = result.rows[1]; assert.equal(derived.provenance.kind, 'pv'); assert.deepEqual(derived.provenance.pvPrefix, ['e6g8', 'f8g8']);
  assert.deepEqual(derived.provenance.initialMoves, f.record.moves.slice(0, 3)); assert.equal(derived.puzzle.goal.moves, 1);
  assert.equal(derived.puzzle.provenance.continuation.sourcePly, 1); assert.equal(result.pack.puzzles.length, 1);
  assert.ok(proofTimes.every(value => value === Number.MAX_SAFE_INTEGER)); assert.equal(derived.proof.limits.ms, 0);
  const receipt = fs.readFileSync(path.join(out, 'nominations.json'));
  await study({ ...f.request, out, resume: true }); assert.equal(f.calls.searches, 1);
  assert.deepEqual(fs.readFileSync(path.join(out, 'nominations.json')), receipt);
  const journal = path.join(out, 'candidates.jsonl'), saved = fs.readFileSync(journal, 'utf8').trim().split('\n').map(JSON.parse);
  const { hash, ...foreign } = saved[1]; foreign.studyOwnerHash = 'b'.repeat(64);
  saved[1] = { ...foreign, hash: sha(foreign) };
  const packBytes = fs.readFileSync(path.join(out, 'puzzles.json'));
  fs.writeFileSync(journal, saved.map(row => JSON.stringify(row)).join('\n') + '\n');
  await assert.rejects(study({ ...f.request, out, resume: true }), /Invalid controlled-study candidate/);
  assert.deepEqual(fs.readFileSync(path.join(out, 'puzzles.json')), packBytes, 'foreign rows cannot reach an export');
});

test('interruptions, owned tail recovery and baseline/setting changes retain strict study identity', async t => {
  const f = await fixture(t), out = path.join(f.root, 'paused'), controller = new AbortController(); controller.abort();
  const paused = await study({ ...f.request, out, signal: controller.signal }); assert.equal(paused.stopped, true); assert.equal(paused.rows.length, 0);
  await study({ ...f.request, out, resume: true });
  const journal = path.join(out, 'candidates.jsonl'); fs.appendFileSync(journal, '{interrupted');
  await study({ ...f.request, out, resume: true }); assert.ok(fs.readdirSync(out).some(name => name.startsWith('recovered-tail-')));
  await study({ ...f.request, out, resume: true });
  await assert.rejects(study({ ...f.request, out, resume: true, settings: { proofMs: 0 } }), /original settings/);
  fs.writeFileSync(path.join(f.baseline, 'mining-report.md'), 'later changed baseline');
  await assert.rejects(study({ ...f.request, out, resume: true }), /baseline, engine, code or ownership changed/);
  assert.equal(fs.existsSync(path.join(out, '.puzzle-mining.lock')), false);
});

const executable = process.env.FAIRY_STOCKFISH_PATH || path.join(ROOT, 'node_modules/.cache/levelup-native-values/stockfish');
test('native screening and PV expansion integrate with real cached mate proofs and pack verification', { skip: !fs.existsSync(executable) }, async t => {
  const f = await fixture(t, true), { UciEngine } = require('../scripts/balance/uci');
  const ini = path.join(f.root, 'native.ini'); fs.writeFileSync(ini, profile.config);
  const engine = new UciEngine({ path: executable, variantPath: ini, variant: profile.variant,
    options: { skill: 20, threads: 1, hash: 32 } });
  let searched;
  try { await engine.start(); searched = await engine.search({ fen: f.record.startFen, moves: f.row.provenance.initialMoves, nodes: 320000 }); }
  finally { await engine.close(); }
  const info = searched.scoreInfo || searched.info;
  assert.equal(info.score.type, 'mate'); assert.equal(info.score.value, 2);
  f.row.search = { score: info.score, pv: info.pv, nodes: 320000, move: searched.move };
  const { hash, ...payload } = f.owner; payload.identity.engineSha256 = sha(fs.readFileSync(executable));
  fs.writeFileSync(path.join(f.baseline, 'mining.json'), JSON.stringify({ ...payload, hash: sha(payload) }));
  fs.writeFileSync(path.join(f.baseline, 'candidates.jsonl'), JSON.stringify(f.row) + '\n');
  const result = await study({ ...f.request, enginePath: executable, Engine: UciEngine,
    out: path.join(f.root, 'native-study'), settings: { mode: 'pv' } });
  assert.equal(result.rows.filter(row => row.provenance.kind === 'recorded' && row.search?.cached).length, 1);
  assert.equal(result.rows.filter(row => row.provenance.kind === 'pv' && row.status === 'verified').length, 1);
  assert.equal(result.pack.puzzles.length, 1);
  await require('../src/puzzle-data').replayPuzzle(result.pack.puzzles[0], { createGame: f.request.createGame });
});
