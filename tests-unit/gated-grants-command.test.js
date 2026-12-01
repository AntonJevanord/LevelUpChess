'use strict';

// Synthetic finite-state games exercise orchestration, never chess strength.
// No native process or scored engine self-play is started by these fixtures.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const command = require('../scripts/gated-grants');
const { pocketLetters } = require('../src/profile-fen');
const overlaySha256 = 'f'.repeat(64);

function fixture(t, { groups = 2, comparisons = 3, terminalAfter = 2, result = '1-0', maxPlies = 4, searchHook, preflightHook } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-gated-command-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const signals = new EventEmitter(), input = new EventEmitter();
  Object.assign(input, { isTTY: true, isRaw: false, resume() {}, pause() {}, setRawMode(value) { this.isRaw = value; } });
  const calls = { searches: [], starts: 0, closes: 0, newGames: 0, active: 0, maxActive: 0, preflights: [] };
  const plan = { format: 'synthetic-gated-plan', settings: { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies },
    groups: Array.from({ length: groups }, (_, index) => {
      const id = `g${index + 1}`;
      const rows = Array.from({ length: comparisons }, (_, count) => ({ id: `${id}-c${count + 1}`, kind: 'synthetic',
        label: `Grant versus fixture ${count + 1}`, boardArmy: { fixture: count + 1 }, grantArmy: { reserve: [{ id: 'synthetic-grant', count: 1 }] } }));
      return { id, grant: { id: 'synthetic-grant', label: 'Synthetic guard', cost: index + 1 },
        registry: { definitions: [] }, profile: { variant: id, config: `[${id}:chess]\n`, hash: `${id}-profile`, registryHash: `${id}-registry`, terminalAfter, result }, comparisons: rows,
        schedule: rows.flatMap(row => ['w', 'b'].map(aColor => ({ id: `${row.id}_${aColor}`, pairId: row.id, comparisonId: row.id, groupId: id, aColor }))) };
    }) };
  plan.schedule = plan.groups.flatMap(group => group.schedule);
  function makeRules({ profile }) {
    const fen = (whiteGrant, index, marker) => `4k3/8/8/8/8/8/8/4K3[${index >= (whiteGrant ? 1 : 2) ? '' : whiteGrant ? 'A' : 'a'}] ${index % 2 ? 'b' : 'w'} KQkq - ${index} ${marker}`;
    return { startingFen(white, black) { return fen(Boolean(white.reserve), 0, white.fixture || black.fixture); },
      createBoard(startFen) {
        const whiteGrant = pocketLetters(startFen) === 'A', marker = Number(startFen.split(' ')[5]); let index = 0;
        const move = () => index === 0 ? whiteGrant ? 'b1c3a' : 'b1c3' : index === 1 ? whiteGrant ? 'b8c6' : 'b8c6a' : index % 2 ? 'g8f6' : 'g1f3';
        return { fen: () => fen(whiteGrant, index, marker), turn: () => index % 2 ? 'b' : 'w',
          moves: () => index < profile.terminalAfter ? [move()] : [],
          san(value) { if (value !== move()) throw new Error('Synthetic illegal move.'); return value.length === 5 ? 'Gate+' : 'Quiet'; },
          push(value) { if (value !== move() || index >= profile.terminalAfter) return false; index++; return true; },
          outcome: () => index >= profile.terminalAfter ? { result: profile.result, reason: profile.result === '1/2-1/2' ? 'synthetic-draw' : 'checkmate' } : null,
          dispose() {} };
      } };
  }
  class Engine {
    constructor(options) { this.variant = options.variant; this.closed = false; }
    async start() { calls.starts++; }
    async newGame() { calls.newGames++; }
    async search(options) {
      calls.active++; calls.maxActive = Math.max(calls.maxActive, calls.active);
      calls.searches.push({ variant: this.variant, moves: [...options.moves], fen: options.fen });
      try {
        await searchHook?.({ ...options, calls, signals, input, variant: this.variant });
        await new Promise(resolve => setTimeout(resolve, 1));
        const profile = plan.groups.find(group => group.id === this.variant).profile, rules = makeRules({ profile });
        const board = rules.createBoard(options.fen); options.moves.forEach(move => assert.ok(board.push(move)));
        return { move: board.moves()[0], scoreInfo: { score: { type: 'cp', value: 0 }, pv: [] } };
      } finally { calls.active--; }
    }
    async close() { if (!this.closed) { calls.closes++; this.closed = true; } }
  }
  const log = [];
  const dependencies = { enginePath: process.execPath, overlaySha256, buildPlan: () => plan, makeRules, Engine,
    signals, input, verifyOverlay() {}, log(value) { log.push(value); },
    async preflight(settings) { calls.preflights.push(settings.group.id); await preflightHook?.(settings); } };
  return { root, plan, dependencies, calls, signals, input, log };
}

test('gated CLI preserves its explicit mode, worker and no-opening policy', () => {
  assert.deepEqual(command.parseArgs(['--out', 'x']), { out: 'x', jobs: 3 });
  assert.deepEqual(command.parseArgs(['--resume', 'x']), { resume: 'x' });
  assert.equal(command.parseArgs(['--help']).help, true);
  for (const args of [[], ['--out', 'x', '--resume', 'x'], ['--resume', 'x', '--jobs', '2'], ['--check', '--jobs', '2'],
    ['--out', 'x', '--jobs', '17'], ['--report', 'x', '--engine', 'x'], ['--out', 'x', '--openings', '8']]) assert.throws(() => command.parseArgs(args));
});

test('dynamic pair workers finish both colors, record gate deployment and skip completed games on resume', async t => {
  const f = fixture(t);
  const run = await command.runStudy(['--out', f.root, '--jobs', '2'], f.dependencies);
  assert.equal(run.report.finalizedGames, 12); assert.equal(run.report.scoredGames, 12);
  assert.equal(f.calls.maxActive, 2); assert.equal(f.calls.newGames, 12);
  for (const row of run.report.groups) {
    assert.equal(row.availableScore, 0.5); assert.equal(row.whiteScore, 1); assert.equal(row.blackScore, 0);
    assert.equal(row.deployments, 6); assert.equal(row.meanEntryPly, 1.5);
  }
  const manifest = fs.readFileSync(path.join(f.root, command.MANIFEST)), journal = fs.readFileSync(path.join(f.root, 'games.jsonl'));
  const before = f.calls.searches.length;
  await command.runStudy(['--resume', f.root], f.dependencies);
  await command.runStudy(['--report', f.root], { ...f.dependencies, enginePath: undefined });
  assert.equal(f.calls.searches.length, before); assert.deepEqual(fs.readFileSync(path.join(f.root, command.MANIFEST)), manifest);
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'games.jsonl')), journal);
  assert.equal(f.calls.starts, f.calls.closes); assert.equal(f.signals.listenerCount('SIGINT'), 0); assert.equal(f.input.listenerCount('data'), 0); assert.equal(f.input.isRaw, false);
});

test('g and p stop after active games or pairs; q records an unscored aborted attempt that restarts on resume', async t => {
  for (const [key, finalized] of [['g', 1], ['p', 2], ['q', 0]]) {
    let sent = false;
    const f = fixture(t, { groups: 1, comparisons: 2, searchHook({ input }) { if (!sent) { sent = true; input.emit('data', key); } } });
    const stopped = await command.runStudy(['--out', f.root, '--jobs', '1'], f.dependencies);
    assert.equal(stopped.stopped, true); assert.equal(stopped.report.finalizedGames, finalized);
    assert.equal(stopped.report.scoredGames, key === 'p' ? 2 : 0);
    const before = JSON.parse(fs.readFileSync(path.join(f.root, 'games.jsonl'), 'utf8').trim().split('\n')[0]);
    if (key === 'q') { assert.equal(before.status, 'aborted'); assert.equal(before.result, '*'); }
    const resumed = await command.runStudy(['--resume', f.root], f.dependencies);
    assert.equal(resumed.report.finalizedGames, 4); assert.equal(resumed.report.scoredGames, 4);
    const records = fs.readFileSync(path.join(f.root, 'games.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    if (key === 'q') {
      const retries = records.filter(row => row.id === before.id);
      assert.deepEqual(retries.map(row => row.attempt), [1, 2]); assert.equal(retries[1].moves[0], before.startFen.includes('[A]') ? 'b1c3a' : 'b1c3');
    }
    assert.equal(f.calls.starts, f.calls.closes); assert.equal(f.signals.listenerCount('SIGTERM'), 0);
  }
});

test('truncations and errors remain unscored, while completed draws count half', async t => {
  const draw = fixture(t, { groups: 1, comparisons: 1, result: '1/2-1/2' });
  const drawn = await command.runStudy(['--out', draw.root], draw.dependencies);
  assert.equal(drawn.report.groups[0].draws, 2); assert.equal(drawn.report.groups[0].score, 0.5);
  const capped = fixture(t, { groups: 1, comparisons: 1, terminalAfter: 10, maxPlies: 2 });
  const result = await command.runStudy(['--out', capped.root], capped.dependencies);
  assert.equal(result.report.latestOutcomes.truncated, 2); assert.equal(result.report.scoredGames, 0); assert.equal(result.report.groups[0].score, null);
  const failed = fixture(t, { groups: 1, comparisons: 1, searchHook() { throw Error('Synthetic native failure.'); } });
  await assert.rejects(command.runStudy(['--out', failed.root], failed.dependencies), /paused after an engine\/rules error/);
  const report = JSON.parse(fs.readFileSync(path.join(failed.root, 'report.json')));
  assert.equal(report.latestOutcomes.error, 1); assert.equal(report.scoredGames, 0);
  assert.equal(failed.calls.starts, failed.calls.closes); assert.equal(failed.signals.listenerCount('SIGINT'), 0);
});

test('changed engines, plans and journal outcomes are refused before replacing reports or starting work', async t => {
  const f = fixture(t, { groups: 1, comparisons: 1 }); await command.runStudy(['--out', f.root], f.dependencies);
  const before = fs.readFileSync(path.join(f.root, 'report.json')), searches = f.calls.searches.length;
  const otherEngine = path.join(f.root, 'changed-engine'); fs.writeFileSync(otherEngine, 'Different synthetic engine.');
  // Keep the engine outside the owned output whitelist after obtaining a hashable path.
  const externalEngine = path.join(os.tmpdir(), `gated-changed-engine-${process.pid}-${Date.now()}`); fs.renameSync(otherEngine, externalEngine);
  t.after(() => fs.unlinkSync(externalEngine));
  await assert.rejects(command.runStudy(['--resume', f.root], { ...f.dependencies, enginePath: externalEngine }), /identity changed/);
  await assert.rejects(command.runStudy(['--report', f.root], { ...f.dependencies, buildPlan: () => ({ ...f.plan, changed: true }) }), /identity changed/);
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'report.json')), before); assert.equal(f.calls.searches.length, searches);
  const journal = path.join(f.root, 'games.jsonl'), rows = fs.readFileSync(journal, 'utf8').trim().split('\n').map(JSON.parse);
  rows[0].result = '0-1'; fs.writeFileSync(journal, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  await assert.rejects(command.runStudy(['--report', f.root], f.dependencies), /outcome changed/);
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'report.json')), before);
});

test('preflight cancellation and explicit control cleanup leave no active engine or TTY handlers', async t => {
  const f = fixture(t, { groups: 1, comparisons: 1, preflightHook() { throw Error('Synthetic preflight failure.'); } });
  await assert.rejects(command.runStudy(['--out', f.root], f.dependencies), /Synthetic preflight failure/);
  assert.equal(f.calls.searches.length, 0); assert.equal(f.calls.starts, f.calls.closes);
  assert.equal(f.signals.listenerCount('SIGINT'), 0); assert.equal(f.input.listenerCount('data'), 0);
  const signals = new EventEmitter(), input = new EventEmitter();
  Object.assign(input, { isTTY: true, isRaw: false, setRawMode(value) { this.isRaw = value; }, resume() {}, pause() {} });
  const keys = command.controls(signals, input); input.emit('data', 'p'); assert.equal(keys.mode(), 'pair');
  input.emit('data', 'g'); assert.equal(keys.mode(), 'game'); signals.emit('SIGINT'); assert.equal(keys.mode(), 'now'); assert.equal(keys.signal.aborted, true);
  keys.close(); assert.equal(input.isRaw, false); assert.equal(input.listenerCount('data'), 0); assert.equal(signals.listenerCount('SIGTERM'), 0);
});

test('an interrupted journal tail is ignored offline and preserved before resume repair', async t => {
  const f = fixture(t, { groups: 1, comparisons: 1 });
  await command.runStudy(['--out', f.root], f.dependencies);
  const journal = path.join(f.root, 'games.jsonl');
  const completed = fs.readFileSync(journal), tail = Buffer.from('{"id":"interrupted');
  fs.appendFileSync(journal, tail);
  const searches = f.calls.searches.length;
  const preview = await command.runStudy(['--report', f.root], f.dependencies);
  assert.equal(preview.report.scoredGames, 2);
  assert.equal(preview.report.incompleteTailBytes, tail.length);
  assert.deepEqual(fs.readFileSync(journal), Buffer.concat([completed, tail]));
  const resumed = await command.runStudy(['--resume', f.root], f.dependencies);
  assert.equal(resumed.report.tailRecovered, true);
  assert.equal(resumed.report.scoredGames, 2);
  assert.equal(f.calls.searches.length, searches);
  assert.deepEqual(fs.readFileSync(journal), completed);
  const backups = fs.readdirSync(f.root).filter(name => /^recovered-tail-.*\.bin$/.test(name));
  assert.equal(backups.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(f.root, backups[0])), tail);
});
