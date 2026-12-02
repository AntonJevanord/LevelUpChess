'use strict';

// Finite scripted histories exercise durability and derived-report cadence.
// No native process, strength game or diagnostic search is started.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createGatedStudy } = require('../scripts/balance/gated-study-runner');
const reporting = require('../scripts/balance/grant-design-screen-report');
const { pocketLetters } = require('../src/profile-fen');

function fixture(t, { cadence = 10, searchHook } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-report-cadence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const signals = new EventEmitter(), input = new EventEmitter();
  Object.assign(input, { isTTY: true, isRaw: false, setRawMode(value) { this.isRaw = value; }, resume() {}, pause() {} });
  const comparison = Array.from({ length: 6 }, (_, index) => ({ id: `c${index}`, label: `Fixture ${index}`,
    kind: 'fixture', boardArmy: { fixture: index + 1 }, grantArmy: { reserve: [{ id: 'guard', count: 1 }] } }));
  const group = { id: 'g', grant: { id: 'guard', label: 'Guard', cost: 1, movement: 'W', priorStatus: 'fixture' },
    profile: { variant: 'fixture', config: '[fixture:chess]\n', hash: 'profile', registryHash: 'registry' }, comparisons: comparison };
  group.schedule = comparison.flatMap(row => ['w', 'b'].map(color => ({ id: `${row.id}_${color}`, pairId: row.id,
    groupId: group.id, comparisonId: row.id, aColor: color, openingId: 'start', openingMoves: [] })));
  const plan = { id: 'fixture-cadence', settings: { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 8 }, groups: [group], schedule: group.schedule };
  const calls = { starts: 0, closes: 0, searches: 0 }, observations = [], logs = [];
  const fen = (white, index, marker) => `4k3/8/8/8/8/8/8/4K3[${index >= (white ? 1 : 2) ? '' : white ? 'A' : 'a'}] ${index % 2 ? 'b' : 'w'} - - ${index} ${marker}`;
  const move = (white, index) => index === 0 ? white ? 'b1c3a' : 'b1c3' : white ? 'b8c6' : 'b8c6a';
  function makeRules() {
    return { startingFen(white, black) { return fen(Boolean(white.reserve), 0, white.fixture || black.fixture); },
      createBoard(startFen) {
        const white = pocketLetters(startFen) === 'A', marker = Number(startFen.split(' ')[5]); let index = 0;
        return { fen: () => fen(white, index, marker), turn: () => index % 2 ? 'b' : 'w', isCheck: () => false,
          moves: () => index < 2 ? [move(white, index)] : [],
          san(value) { assert.equal(value, move(white, index)); return value.length === 5 ? 'Gate' : 'Quiet'; },
          push(value) { if (index >= 2 || value !== move(white, index)) return false; index++; return true; },
          outcome: () => index >= 2 ? { result: '1-0', reason: 'scripted-result' } : null, dispose() {} };
      } };
  }
  class Engine {
    async start() { calls.starts++; }
    async newGame() {}
    async search(options) {
      calls.searches++; await searchHook?.({ ...options, calls, input });
      return { move: move(pocketLetters(options.fen) === 'A', options.moves.length), scoreInfo: { score: { type: 'cp', value: 0 } } };
    }
    async close() { calls.closes++; }
  }
  const command = createGatedStudy({ reportEveryGames: cadence, openings: true,
    summarizeReport: reporting.summarize, renderReport: reporting.renderReport });
  const dependencies = { enginePath: process.execPath, overlaySha256: 'f'.repeat(64),
    buildPlan: () => plan, makeRules, Engine, preflight: async () => {}, verifyOverlay() {}, signals, input,
    log(value) {
      logs.push(value);
      if (value.startsWith('Finished ')) observations.push({ log: value,
        disk: JSON.parse(fs.readFileSync(path.join(root, 'report.json'))).finalizedGames,
        rows: fs.readFileSync(path.join(root, 'games.jsonl'), 'utf8').trim().split('\n').length });
    } };
  return { root, command, dependencies, calls, observations, logs, input };
}

async function journalSyncs(root, action) {
  const original = { open: fs.openSync, close: fs.closeSync, sync: fs.fsyncSync }, files = new Map(); let count = 0;
  fs.openSync = function(file, ...args) { const fd = original.open.call(fs, file, ...args); files.set(fd, String(file)); return fd; };
  fs.closeSync = function(fd) { files.delete(fd); return original.close.call(fs, fd); };
  fs.fsyncSync = function(fd) { if (files.get(fd) === path.join(root, 'games.jsonl')) count++; return original.sync.call(fs, fd); };
  try { const result = await action(); return { result, count }; }
  finally { fs.openSync = original.open; fs.closeSync = original.close; fs.fsyncSync = original.sync; }
}

test('report cadence is explicit, validated and defaults to the original every-game policy', () => {
  assert.equal(createGatedStudy().REPORT_EVERY_GAMES, 1);
  assert.equal(require('../scripts/gated-grants').REPORT_EVERY_GAMES, 1);
  assert.equal(require('../scripts/grant-design-screen').REPORT_EVERY_GAMES, 1);
  assert.equal(require('../scripts/grant-roster-study').REPORT_EVERY_GAMES, 10);
  for (const reportEveryGames of [0, -1, 1.5, '10', null, NaN, 10001]) assert.throws(() => createGatedStudy({ reportEveryGames }), /reportEveryGames/);
});

test('journals fsync every game and console coverage stays fresh while report files refresh every ten records', async t => {
  const f = fixture(t);
  const { result, count } = await journalSyncs(f.root, () => f.command.runStudy(['--out', f.root, '--jobs', '1'], f.dependencies));
  assert.equal(count, 12); assert.equal(result.report.finalizedGames, 12);
  assert.deepEqual(f.observations.map(row => row.rows), Array.from({ length: 12 }, (_, index) => index + 1));
  assert.deepEqual(f.observations.map(row => row.disk), [...Array(9).fill(0), 10, 10, 10]);
  assert.ok(f.observations.every((row, index) => row.log.includes(`${index + 1}/12 finalized.`)));
  assert.match(f.observations.at(-1).log, /pairs 6\/6/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, 'report.json'))).finalizedGames, 12);
  assert.equal(f.calls.starts, f.calls.closes);
});

test('clean game/pair stops and immediate interruption flush reports; resume rebuilds from durable rows', async t => {
  for (const key of ['g', 'p', 'q']) {
    let sent = false;
    const f = fixture(t, { searchHook({ input }) { if (!sent) { sent = true; input.emit('data', key); } } });
    const stopped = await f.command.runStudy(['--out', f.root, '--jobs', '1'], f.dependencies);
    const disk = JSON.parse(fs.readFileSync(path.join(f.root, 'report.json')));
    assert.equal(stopped.stopped, true); assert.equal(disk.finalizedGames, key === 'g' ? 1 : key === 'p' ? 2 : 0);
    assert.equal(disk.latestOutcomes.aborted, key === 'q' ? 1 : 0);
    const resumed = await f.command.runStudy(['--resume', f.root], f.dependencies);
    assert.equal(resumed.report.finalizedGames, 12); assert.equal(resumed.report.scoredGames, 12);
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, 'report.json'))).finalizedGames, 12);
    assert.equal(f.calls.starts, f.calls.closes); assert.equal(f.input.isRaw, false);
  }
});

test('an engine failure flushes unscored evidence before rejecting and retries it without losing completed games', async t => {
  let failed = false;
  const f = fixture(t, { searchHook({ calls }) { if (!failed && calls.searches === 3) { failed = true; throw new Error('Scripted engine failure.'); } } });
  await assert.rejects(f.command.runStudy(['--out', f.root, '--jobs', '1'], f.dependencies), /paused after an engine\/rules error/);
  const partial = JSON.parse(fs.readFileSync(path.join(f.root, 'report.json')));
  assert.equal(partial.finalizedGames, 1); assert.equal(partial.latestOutcomes.error, 1);
  const resumed = await f.command.runStudy(['--resume', f.root], f.dependencies);
  assert.equal(resumed.report.scoredGames, 12); assert.equal(resumed.report.historicalErrors, 1);
  assert.equal(f.calls.starts, f.calls.closes);
});
