'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const childProcess = require('node:child_process');
const { Chess } = require('chess.js');
const command = require('../scripts/screen-puzzles');
const { PracticalEngine, selectValidDepth } = require('../scripts/puzzles/practical/engine');
const MATE = '7k/6pp/5KQ1/8/8/8/8/8 w - - 0 1';
const MATERIAL = '7k/q7/8/8/8/8/1P6/R6K w - - 0 1';
const implementation = () => ({ files: [{ file: 'fixture', sha256LF: 'fixed-source' }], chess: { version: 'fixture' } });
const log = () => {};
function fixture(t, goal = 'mate', count = 2) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'practical-command-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'); fs.mkdirSync(source);
  const input = path.join(source, 'dataset.json'), engine = path.join(root, 'engine.bin'), out = path.join(root, 'run');
  const puzzles = Array.from({ length: count }, (_, i) => ({ id: 'case-' + i, category: goal + '_1', solverColor: 'w',
    fen: goal === 'mate' ? MATE : MATERIAL, solverMoves: 1, solution: goal === 'mate' ? ['g6g7'] : ['a1a7'] }));
  fs.writeFileSync(input, JSON.stringify({ format: 'levelup-lichess-benchmark-001', puzzles }) + '\n');
  fs.writeFileSync(engine, 'fixture executable bytes');
  return { root, input, engine, out, puzzles, goal };
}
function rows(out) { return fs.readFileSync(path.join(out, 'results.jsonl'), 'utf8').trim().split('\n').map(JSON.parse); }
function dependencies(events, { failId } = {}) {
  class Engine {
    constructor(options) { events.push(['construct', options]); assert.deepEqual(options.options, { timeoutMs: 180000 }); }
    async start() { events.push(['start']); return { idname: 'Mock native engine' }; }
    async newGame() { events.push(['newGame']); }
    async analyze(query) {
      events.push(['analyze', query.fen]);
      if (events.filter(row => row[0] === 'analyze').length === failId) throw new Error('Protocol failed');
      return { complete: true, bestmove: 'a1a7', rawLines: ['saved transcript'], lines: [
        { multipv: 1, depth: 14, score: { type: 'cp', value: 500 }, pv: ['a1a7'] },
        { multipv: 2, depth: 14, score: { type: 'cp', value: 0 }, pv: ['a1a6'] }
      ] };
    }
    async close() { events.push(['close']); }
  }
  return { Engine, implementations: implementation,
    async verifyMaterial(o) {
      await o.analyze({ fen: o.fen, multipv: 2, nodes: o.searchNodes, depth: o.searchDepth, legalMoveCount: 2, signal: o.signal });
      return { status: 'engine-supported', line: ['a1a7'], engineSearches: 1,
        preflightStats: { nodes: 23 }, captureFinishes: 0, exactMateFinishes: 0 };
    } };
}

test('CLI separates new/check/resume modes and caps engine budgets', () => {
  assert.equal(command.parseArgs(['--input', 'data.json', '--goal', 'mate', '--check']).check, true);
  assert.equal(command.parseArgs(['--resume', 'run', '--limit', '2']).limit, 2);
  for (const args of [[], ['--input', 'data.json', '--goal', 'mate'],
    ['--input', 'data.json', '--goal', 'mate', '--check', '--nodes', '1'],
    ['--resume', 'run', '--nodes', '2'], ['--resume', 'run', '--input', 'data.json'],
    ['--input', 'data.json', '--goal', 'bad', '--out', 'run'],
    ['--input', 'data.json', '--goal', 'mate', '--out', 'run', '--depth', '65'],
    ['--resume', 'run', '--limit', '0'], ['--resume', 'run', '--resume', 'again']]) assert.throws(() => command.parseArgs(args));
});

test('input checks reject malformed roots and need no engine, output or engine path', async t => {
  const f = fixture(t), events = [];
  const result = await command.run({ input: f.input, goal: 'mate', check: true, log },
    { resolveEngine() { throw Error('No engine needed'); }, Engine: dependencies(events).Engine });
  assert.equal(result.positions, 2); assert.deepEqual(events, []); assert(!fs.existsSync(f.out));
  const body = JSON.parse(fs.readFileSync(f.input));
  for (const change of [p => delete p.fen, p => p.fen = 'bad fen', p => p.solverColor = 'b',
    p => p.solution = ['g6g7', 'h8h7'], p => p.solverMoves = 2]) {
    const modified = structuredClone(body); change(modified.puzzles[0]);
    assert.throws(() => command.validateInput(Buffer.from(JSON.stringify(modified))));
  }
  const duplicate = structuredClone(body); duplicate.puzzles[1].id = duplicate.puzzles[0].id;
  assert.throws(() => command.validateInput(Buffer.from(JSON.stringify(duplicate))));
});

test('standard rule inventories share one bounded full-FEN cache across SAN lookups and undo', t => {
  let generations = 0; const original = Chess.prototype.moves;
  t.mock.method(Chess.prototype, 'moves', function (...args) { generations++; return original.apply(this, args); });
  const board = command.makeRules().createBoard('4k3/P7/8/3pP3/8/8/8/4K3 w - d6 0 1');
  try {
    const fen = board.fen(), before = board.moves();
    assert(before.includes('e5d6')); assert(before.includes('a7a8q'));
    for (const move of before) assert.equal(typeof board.san(move), 'string');
    board.moves().length = 0;
    assert.deepEqual(board.moves(), before); assert.equal(generations, 1);
    for (const move of ['e5d6', 'a7a8q']) {
      assert(board.push(move)); const childMoves = board.moves();
      const afterGeneration = generations;
      for (const child of childMoves) board.san(child);
      assert.equal(generations, afterGeneration);
      board.undo(); assert.equal(board.fen(), fen); assert.deepEqual(board.moves(), before);
      assert.equal(generations, afterGeneration, 'undo reuses the original legal inventory');
    }
    for (const move of ['e1d1', 'e8d8', 'd1e1', 'd8e8']) assert(board.push(move));
    assert(!board.moves().includes('e5d6'), 'same placement with expired EP must use another FEN key');
    for (let i = 0; i < 4; i++) board.undo();
    assert.equal(board.fen(), fen); assert.deepEqual(board.moves(), before);
  } finally { board.dispose(); }
});

test('exact mate-one rows finish without constructing an engine and resume without any searches', async t => {
  const f = fixture(t), forbidden = class { constructor() { throw Error('Unexpected engine start'); } };
  const deps = { Engine: forbidden, implementations: implementation };
  const first = await command.run({ ...f, log }, deps);
  assert.equal(first.state, 'complete'); assert.equal(first.completed, 2); assert.equal(first.engineStarted, false);
  const journal = fs.readFileSync(path.join(f.out, 'results.jsonl'), 'utf8');
  for (const row of rows(f.out)) {
    assert.equal(row.engineSearches, 0); assert.equal(row.status, 'unique-mate-line-candidate');
    assert.equal(row.exactMateFinishes, 1); assert.equal(row.preflightVisits, row.result.tacticalStats.nodes);
    assert.equal(row.sameFullLine, true);
  }
  const resumed = await command.run({ resume: f.out, log }, deps);
  assert.equal(resumed.completed, 2); assert.equal(fs.readFileSync(path.join(f.out, 'results.jsonl'), 'utf8'), journal);
});

test('paused batches preserve completed rows, raw query receipts and native metadata on resume', async t => {
  const f = fixture(t, 'material'), events = [], deps = dependencies(events);
  const first = await command.run({ ...f, limit: 1, log }, deps);
  assert.equal(first.state, 'paused'); assert.equal(first.completed, 1);
  const saved = rows(f.out)[0];
  assert.equal(saved.searches[0].query.fen, MATERIAL);
  assert.equal(saved.searches[0].query.nodes, 250000);
  assert.deepEqual(saved.searches[0].receipt.rawLines, ['saved transcript']);
  assert.equal(saved.engineMetadata.idname, 'Mock native engine');
  const resumed = await command.run({ resume: f.out, log }, deps);
  assert.equal(resumed.state, 'complete'); assert.equal(resumed.completed, 2);
  assert.deepEqual(rows(f.out)[0], saved);
  assert.equal(events.filter(row => row[0] === 'analyze').length, 2);
  assert.equal(events.filter(row => row[0] === 'close').length, 2);
  const noStart = await command.run({ resume: f.out, log }, { ...deps, Engine: class { constructor() { throw Error('No work remains'); } } });
  assert.equal(noStart.engineStarted, true); assert.equal(noStart.engineMetadata.idname, 'Mock native engine');
});

test('resume rejects changed copied input, code, binary bytes and rehashed journal scope', async t => {
  const f = fixture(t, 'material'), deps = dependencies([]);
  await command.run({ ...f, limit: 1, log }, deps);
  await assert.rejects(command.run({ resume: f.out, log }, { ...deps, implementations: () => ({ changed: true }) }), /changed/);
  fs.appendFileSync(f.engine, 'changed');
  await assert.rejects(command.run({ resume: f.out, log }, deps), /changed/);
  fs.writeFileSync(f.engine, 'fixture executable bytes');
  const inputFile = path.join(f.out, 'inputs.json'), original = fs.readFileSync(inputFile);
  fs.appendFileSync(inputFile, ' ');
  await assert.rejects(command.run({ resume: f.out, log }, deps), /changed/);
  fs.writeFileSync(inputFile, original);
  const row = rows(f.out)[0]; row.expectedSolution = ['a1a6']; const { hash, ...body } = row; row.hash = command.sha(body);
  fs.writeFileSync(path.join(f.out, 'results.jsonl'), JSON.stringify(row) + '\n');
  await assert.rejects(command.run({ resume: f.out, log }, deps), /binding|checksum/);
});

test('partial-tail recovery is idempotent and retains the verified completed prefix', async t => {
  const f = fixture(t, 'material'), deps = dependencies([]);
  await command.run({ ...f, limit: 1, log }, deps);
  const first = rows(f.out)[0], tail = Buffer.from('{"partial"');
  fs.appendFileSync(path.join(f.out, 'results.jsonl'), tail);
  fs.writeFileSync(path.join(f.out, 'interrupted-tail.' + command.sha(tail) + '.txt'), tail);
  const result = await command.run({ resume: f.out, log }, deps);
  assert.equal(result.completed, 2); assert.deepEqual(rows(f.out)[0], first);
});

test('protocol failure stops the batch and only the interrupted position repeats on fresh resume', async t => {
  const f = fixture(t, 'material'), broken = [], good = [];
  await assert.rejects(command.run({ ...f, log }, dependencies(broken, { failId: 2 })), /Protocol failed/);
  assert.equal(rows(f.out).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.out, 'report.json'))).state, 'error');
  const result = await command.run({ resume: f.out, log }, dependencies(good));
  assert.equal(result.completed, 2); assert.equal(good.filter(row => row[0] === 'analyze').length, 1);
  assert.equal(broken.filter(row => row[0] === 'close').length, 1);
});

test('cancelled batches do not start an engine and output ownership guards preserve source/foreign files', async t => {
  const f = fixture(t), signal = AbortSignal.abort();
  const result = await command.run({ ...f, signal, log }, { implementations: implementation, Engine: class { constructor() { throw Error('No engine'); } } });
  assert.equal(result.state, 'paused'); assert.equal(result.completed, 0);
  assert.throws(() => command.assertOutput(path.dirname(f.input), f.input, false), /separate/);
  const foreign = path.join(f.root, 'foreign'); fs.mkdirSync(foreign); fs.writeFileSync(path.join(foreign, 'keep'), 'keep');
  assert.throws(() => command.assertOutput(foreign, f.input, false), /new\/empty/);
  assert.equal(fs.readFileSync(path.join(foreign, 'keep'), 'utf8'), 'keep');
});

const info = (depth, rank, cp, move, suffix = '') => `info depth ${depth} multipv ${rank} score cp ${cp}${suffix} nodes 100 time 2 pv ${move}`;
test('MultiPV selection retains an earlier exact pair, rejects bounds/duplicates and binds final bestmove', () => {
  const raw = [info(6, 1, 100, 'e2e4'), info(6, 2, 0, 'd2d4'),
    info(7, 1, 120, 'e2e4', ' lowerbound'), info(7, 2, 20, 'd2d4')];
  const selected = selectValidDepth(raw, 2, 'e2e4');
  assert.equal(selected.complete, true); assert.equal(selected.depth, 6); assert.equal(selected.maximumDepth, 7);
  assert.equal(selected.newerDepthIncomplete, true); assert.equal(selected.rejectedFrames.boundedOrInvalid, 1);
  assert.equal(selectValidDepth(raw, 2, 'g1f3').complete, false);
  assert.equal(selectValidDepth([info(6, 1, 100, 'e2e4'), info(6, 2, 0, 'e2e4')], 2, 'e2e4').complete, false);
  assert.equal(selectValidDepth([info(6, 1, 0, 'e2e4'), info(6, 2, 100, 'd2d4')], 2, 'e2e4').complete, false);
});

test('a rank arriving before its frame leader cannot form a mixed incomplete iteration', () => {
  const orphan = selectValidDepth([info(6, 2, 0, 'd2d4'), info(6, 1, 100, 'e2e4')], 2, 'e2e4');
  assert.equal(orphan.complete, false); assert.equal(orphan.rejectedFrames.orphanRanks, 1);
  const raw = [info(6, 1, 100, 'e2e4'), info(6, 2, 0, 'd2d4'), info(6, 1, 130, 'e2e4', ' lowerbound')];
  const selected = selectValidDepth(raw, 2, 'e2e4'); assert.equal(selected.complete, true); assert.equal(selected.lines[0].score.value, 100);
});

function fakeTransport(t, { hold = false } = {}) {
  const child = new EventEmitter(), commands = [];
  child.stdout = new EventEmitter(); child.stderr = { resume() {} }; child.stdin = new EventEmitter();
  child.stdin.writable = true; child.stdin.destroyed = false; child.stdin.end = () => {}; child.exitCode = null; child.signalCode = null;
  const emit = lines => queueMicrotask(() => child.stdout.emit('data', Buffer.from(lines.join('\n') + '\n')));
  function close(code, signal) { if (child.exitCode !== null || child.signalCode !== null) return; child.exitCode = code; child.signalCode = signal; queueMicrotask(() => child.emit('close', code, signal)); }
  child.kill = signal => { child.killed = signal; close(null, signal); };
  child.stdin.write = text => {
    const c = text.trim(); commands.push(c);
    if (c === 'uci') emit(['id name Mock practical engine',
      'option name Threads type spin default 1 min 1 max 8', 'option name Hash type spin default 32 min 1 max 1024',
      'option name Skill Level type spin default 20 min 0 max 20', 'option name MultiPV type spin default 1 min 1 max 10', 'uciok']);
    else if (c === 'isready') emit(['readyok']);
    else if (c.startsWith('go ') && !hold) emit([info(6, 1, 100, 'e2e4'), info(6, 2, 0, 'd2d4'), 'bestmove e2e4']);
    else if (c === 'quit') close(0, null);
    return true;
  };
  t.mock.method(childProcess, 'spawn', () => child);
  return { child, commands, emit };
}

test('practical engine retains the complete raw transcript and applies depth plus node budgets', async t => {
  const fake = fakeTransport(t), engine = new PracticalEngine({ path: '/fixture/engine', options: { timeoutMs: 100 } });
  t.after(() => engine.close()); await engine.start();
  const receipt = await engine.analyze({ fen: MATERIAL, multipv: 2, nodes: 1000, depth: 9, legalMoveCount: 20 });
  assert.equal(receipt.complete, true); assert.equal(receipt.rawLines.length, 2); assert.equal(receipt.depthBudget, 9);
  assert(fake.commands.includes('go depth 9 nodes 1000')); assert(fake.commands.includes('setoption name MultiPV value 2'));
  assert.equal(receipt.expectedVariations, 2); assert.equal(receipt.bestmove, 'e2e4');
});

test('protocol watchdog closes the process before any following query', async t => {
  const fake = fakeTransport(t, { hold: true });
  const engine = new PracticalEngine({ path: '/fixture/engine', options: { timeoutMs: 10 } });
  t.after(() => engine.close()); await engine.start();
  const query = { fen: MATERIAL, multipv: 2, nodes: 1000, depth: 9, legalMoveCount: 20 };
  await assert.rejects(engine.analyze(query), /timed out/); assert.equal(engine.state, 'closed'); assert.equal(fake.child.killed, 'SIGKILL');
  fake.emit([info(9, 1, 100, 'e2e4'), 'bestmove e2e4']);
  await assert.rejects(engine.analyze(query), /timed out/);
  assert.equal(fake.commands.filter(c => c.startsWith('go ')).length, 1);
});

test('aborting an active native search kills the session and cannot accept late output', async t => {
  const fake = fakeTransport(t, { hold: true }), controller = new AbortController();
  const engine = new PracticalEngine({ path: '/fixture/engine', options: { timeoutMs: 1000 } });
  t.after(() => engine.close()); await engine.start();
  const query = { fen: MATERIAL, multipv: 2, nodes: 1000, depth: 9, legalMoveCount: 20 };
  const active = assert.rejects(engine.analyze({ ...query, signal: controller.signal }), { name: 'AbortError' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fake.commands.filter(c => c.startsWith('go ')).length, 1);
  controller.abort(); await active;
  assert.equal(engine.state, 'closed'); assert.equal(fake.child.killed, 'SIGKILL');
  fake.emit([info(9, 1, 100, 'e2e4'), 'bestmove e2e4']);
  await assert.rejects(engine.analyze(query), { name: 'AbortError' });
  assert.equal(fake.commands.filter(c => c.startsWith('go ')).length, 1);
});
