'use strict';

// Scripted legal repetition fixtures exercise the real collector and source
// serializers. No native searches or playing-strength games are started.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const cli = require('../scripts/puzzle-collect');
const planTools = require('../scripts/puzzles/collection-plan');
const collection = require('../scripts/puzzles/collection-run');
const { loadCollectionSources } = require('../scripts/puzzles/collection-sources');
const { loadPuzzleSources } = require('../scripts/puzzles/sources');
const { planMiningGames, candidatesForMiningGame } = require('../scripts/puzzles/mining-sources');
const { pieceMap, pocketLetters } = require('../src/profile-fen');
const ROOT = path.resolve(__dirname, '..');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

test('the bounded pilot has four upgraded Pegasus knights and shared cases for every declared skill cohort', async () => {
  const plan = planTools.buildPlan();
  assert.equal(plan.scheduledGames, 104); assert.equal(plan.units.length, 72);
  assert.equal(new Set(plan.schedule.map(game => game.id)).size, 104);
  assert.deepEqual(plan.settings, { nodes: 20000, threads: 1, hashMb: 32, maxPlies: 400 });
  assert.equal(plan.purpose, 'puzzle-only'); assert.equal(plan.totalUpgradedPieces, 4);
  assert.equal(plan.target.id, 'knight.level3-nad@1');
  assert.deepEqual(Object.keys(plan.army.upgrades), ['b1', 'g1']); assert.deepEqual(plan.army.reserve, []);
  assert.deepEqual(plan.cohorts.map(row => [row.skillA, row.skillB]), [[4,4], [8,8], [12,12], [16,16], [20,20], [4,20], [8,20], [12,20], [16,20]]);
  for (const cohort of plan.cohorts) for (const opening of plan.openings) {
    const games = plan.schedule.filter(game => game.cohortId === cohort.id && game.openingId === opening.id);
    assert.equal(games.length, cohort.skillA === cohort.skillB ? 1 : 2);
    assert.deepEqual(games.map(game => game.aColor), cohort.orientations);
  }
  const rules = await collection.createRules(plan.profile), fen = rules.startingFen(plan.army, plan.army);
  const allocation = plan.profile.registry.allocations.find(row => row.id === plan.target.id);
  assert.equal([...pieceMap(fen).values()].filter(piece => piece.toLowerCase() === allocation.letter).length, 4);
  assert.equal(pocketLetters(fen), '');
  assert.equal(planTools.buildPlan('Ranger').totalUpgradedPieces, 16);
  assert.throws(() => planTools.buildPlan('Chimera'), /board upgrade/);
});

test('collection CLI distinguishes new targets from immutable resume/report and bounds workers', async () => {
  assert.equal(cli.parseArgs(['--out', 'x']).piece, 'Pegasus');
  assert.equal(cli.parseArgs(['--piece', 'Vanguard', '--out', 'x', '--jobs', '2']).jobs, 2);
  assert.equal(cli.parseArgs(['--check']).check, true);
  for (const args of [[], ['--out','x','--resume','y'], ['--resume','x','--piece','Pegasus'],
    ['--report','x','--engine','x'], ['--check','--jobs','3'], ['--out','x','--jobs','0'], ['--out','x','--jobs','9']]) assert.throws(() => cli.parseArgs(args));
  const calls = [];
  await cli.main(['--report', 'saved'], { execute(options, dependencies) { calls.push({ options, dependencies }); } });
  assert.equal(calls[0].dependencies.enginePath, undefined);
});

function inputEmitter() {
  const input = new EventEmitter();
  Object.assign(input, { isTTY: true, isRaw: false, setRawMode(value) { this.isRaw = value; }, resume() {}, pause() {} });
  return input;
}
function repetitionEngine(input, calls) {
  return class ScriptedEngine {
    async start() { calls.started++; }
    async newGame() {}
    async search({ moves }) {
      calls.searches++;
      if (!calls.stopSent) { calls.stopSent = true; input.emit('data', 'g'); }
      const sequence = ['b1a3', 'b8a6', 'a3b1', 'a6b8'];
      const previous = moves.filter(move => sequence.includes(move)).length;
      return { move: sequence[previous % 4], scoreInfo: { score: { type: 'cp', value: 0 } } };
    }
    async close() { calls.closed++; }
  };
}
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-puzzle-collection-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const out = path.join(root, 'collection'), signals = new EventEmitter(), input = inputEmitter();
  const calls = { started: 0, searches: 0, closed: 0, stopSent: false };
  const Engine = repetitionEngine(input, calls);
  const run = options => collection.runCollection({ ...options, Engine, signals, input,
    check: async () => ({ syntheticMetadataOnly: true, searchesStarted: 0 }), log() {} });
  await collection.execute({ out, piece: 'Pegasus', jobs: 1 }, { sourceRoot: ROOT, enginePath: process.execPath, run, log() {} });
  assert.equal(input.isRaw, false); assert.equal(signals.listenerCount('SIGINT'), 0);
  return { root, out, calls, input, signals, run };
}

test('owned collection stores a legal repetition, remains independent of the checkout and exposes a read-only mining source', async t => {
  const f = await fixture(t), ownerBytes = fs.readFileSync(path.join(f.out, collection.OWNER));
  const source = loadCollectionSources(f.out);
  assert.equal(source.manifest.purpose, 'puzzle-only'); assert.equal(source.contexts.length, 1);
  assert.equal(require('../scripts/puzzles/generate').snapshotFor(source.contexts[0].profile).hash,
    source.contexts[0].profile.hash, 'the collector uses a bundled trusted profile that exported puzzle packs can replay');
  assert.equal(source.contexts[0].records.length, 1);
  const row = source.contexts[0].records[0];
  assert.equal(row.status, 'completed'); assert.equal(row.reason, 'threefold-repetition');
  const games = planMiningGames([source], 104); assert.equal(games.length, 1);
  const candidates = await candidatesForMiningGame(games[0], { maxMoves: 3, positionsPerGame: 20, requireVariant: true });
  assert.ok(candidates.length > 0); assert.ok(candidates.every(candidate => candidate.ply > row.openingMoves.length));
  assert.equal(source.verify(), true);
  assert.equal(loadPuzzleSources(f.out).contexts[0].identity.purpose, 'puzzle-only');
  const before = f.calls.searches;
  await collection.execute({ report: f.out }, { sourceRoot: path.join(f.root, 'missing-checkout'), log() {} });
  assert.equal(f.calls.searches, before); assert.deepEqual(fs.readFileSync(path.join(f.out, collection.OWNER)), ownerBytes);
  assert.equal(read(path.join(f.out, 'collection-report.json')).completed, 1);
  assert.equal(f.calls.started, f.calls.closed);
});

test('source locks, edited histories and changed runtime bytes are rejected without source repair', async t => {
  const f = await fixture(t), source = loadCollectionSources(f.out), journal = path.join(f.out, 'games.jsonl');
  const bytes = fs.readFileSync(journal); fs.writeFileSync(path.join(f.out, collection.LOCK), 'active');
  assert.throws(() => source.verify(), /Stop puzzle collection/); assert.throws(() => loadCollectionSources(f.out), /Stop puzzle collection/);
  fs.unlinkSync(path.join(f.out, collection.LOCK));
  fs.appendFileSync(journal, '{');
  assert.throws(() => source.verify(), /changed/); assert.throws(() => loadCollectionSources(f.out), /incomplete tail/);
  assert.equal(fs.readFileSync(journal).length, bytes.length + 1, 'mining never repairs source tails');
  fs.writeFileSync(journal, bytes);
  const altered = JSON.parse(bytes); altered.moves[altered.openingMoves.length] = 'b1b4';
  fs.writeFileSync(journal, JSON.stringify(altered) + '\n');
  const edited = loadCollectionSources(f.out);
  await assert.rejects(edited.contexts[0].rulesFactory({ profile: edited.contexts[0].profile }), /history does not replay|Illegal gated move/);
  fs.writeFileSync(journal, bytes);
  const { overlay } = collection.ownedOverlay(f.out), file = path.join(overlay.directory, 'scripts/puzzle-collect.js'), original = fs.readFileSync(file);
  fs.appendFileSync(file, '\n'); assert.throws(() => source.verify(), /changed/); fs.writeFileSync(file, original);
  const runtime = path.join(f.out, 'runtime'), moved = path.join(f.out, 'runtime-moved'); fs.renameSync(runtime, moved);
  try {
    fs.symlinkSync(moved, runtime, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => loadCollectionSources(f.out), /ordinary puzzle collection/);
  } finally {
    if (fs.lstatSync(runtime, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(runtime);
    fs.renameSync(moved, runtime);
  }
});

test('resuming retains completed games and recovers an interrupted owned journal tail', async t => {
  const f = await fixture(t), journal = path.join(f.out, 'games.jsonl'), first = fs.readFileSync(journal, 'utf8');
  const temporary = path.join(f.out, 'collection-report.json.12345678-1234-1234-1234-123456789abc.tmp');
  fs.writeFileSync(temporary, '{interrupted derived report');
  assert.equal(loadCollectionSources(f.out).verify(), true, 'read-only source checks do not remove harmless owned report remnants');
  assert.equal(fs.existsSync(temporary), true);
  fs.appendFileSync(journal, '{interrupted'); f.calls.stopSent = false;
  await collection.execute({ resume: f.out }, { sourceRoot: path.join(f.root, 'missing-checkout'), enginePath: process.execPath, run: f.run, log() {} });
  const rows = fs.readFileSync(journal, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 2); assert.equal(rows[0].id, JSON.parse(first).id);
  assert.ok(fs.readdirSync(f.out).some(name => /^recovered-tail-/.test(name)));
  assert.equal(fs.existsSync(temporary), false, 'resume removes only recognized owned atomic temporary files');
  assert.equal(f.calls.started, f.calls.closed); assert.equal(f.input.isRaw, false);
});

test('a real engine failure remains an error after durability and cleanup, rather than a successful pause', async t => {
  const f = await fixture(t), calls = { started: 0, closed: 0 };
  class FailingEngine {
    async start() { calls.started++; }
    async newGame() {}
    async search() { throw new Error('Scripted protocol failure.'); }
    async close() { calls.closed++; }
  }
  const run = options => collection.runCollection({ ...options, Engine: FailingEngine, signals: f.signals, input: f.input,
    check: async () => ({ syntheticMetadataOnly: true }), log() {} });
  await assert.rejects(collection.execute({ resume: f.out }, { enginePath: process.execPath, run, log() {} }), /engine\/rules error/);
  const rows = fs.readFileSync(path.join(f.out, 'games.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.at(-1).status, 'error'); assert.equal(rows.at(-1).reason, 'Scripted protocol failure.');
  assert.equal(read(path.join(f.out, 'collection-report.json')).errors, 1);
  assert.equal(calls.started, calls.closed); assert.equal(f.signals.listenerCount('SIGINT'), 0);
});
