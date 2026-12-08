'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseMultiPVInfo, selectCoherentDepth, exactCentipawnGap, MultiPVEngine } = require('../scripts/puzzles/multipv-uci');
const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const info = (depth, rank, move, score = 'cp 100') => `info depth ${depth} multipv ${rank} score ${score} nodes 100 time 5 pv ${move}`;

test('parses all variation ranks and preserves score bounds and mate units', () => {
  const row = parseMultiPVInfo(info(12, 3, 'g1f3', 'mate -4 upperbound'));
  assert.equal(row.multipv, 3); assert.deepEqual(row.score, { type: 'mate', value: -4, bound: 'upperbound' });
  assert.deepEqual(row.pv, ['g1f3']); assert.equal(parseMultiPVInfo('info string example'), null);
  assert.throws(() => parseMultiPVInfo(info(1, 1, 'badmove')), /Invalid MultiPV move/);
});

test('uses only one complete depth rather than mixing a new first rank with old alternatives', () => {
  const raw = [info(4, 1, 'e2e4', 'cp 100'), info(4, 2, 'd2d4', 'cp 10'), info(4, 3, 'g1f3', 'cp 0'),
    info(5, 1, 'e2e4', 'cp 200'), info(5, 3, 'g1f3', 'cp 50')];
  const selected = selectCoherentDepth(raw, 3, 'e2e4');
  assert.equal(selected.depth, 4); assert.equal(selected.maximumDepth, 5); assert.equal(selected.newerDepthIncomplete, true);
  assert.deepEqual(exactCentipawnGap(selected), { status: 'exact-cp', cp: 90 });
  assert.equal(exactCentipawnGap(selectCoherentDepth(raw, 3, 'd2d4')).cp, null);
});

test('repeated ranks or duplicate root moves do not manufacture a complete variation set', () => {
  const incomplete = [info(3, 1, 'e2e4'), info(3, 1, 'd2d4'), info(3, 2, 'g1f3')];
  assert.equal(selectCoherentDepth(incomplete, 3, 'd2d4').complete, false);
  assert.equal(selectCoherentDepth([info(3, 1, 'e2e4'), info(3, 2, 'e2e4')], 2, 'e2e4').complete, false);
  assert.equal(selectCoherentDepth([], 3, 'e2e4').complete, false);
});

test('an incomplete new frame at the same depth cannot overwrite an already coherent score set', () => {
  const selected = selectCoherentDepth([info(4, 1, 'e2e4', 'cp 100'), info(4, 2, 'd2d4', 'cp 10'),
    info(4, 3, 'g1f3', 'cp 0'), info(4, 1, 'e2e4', 'cp 250')], 3, 'e2e4');
  assert.equal(selected.lines[0].score.value, 100);
  assert.equal(exactCentipawnGap(selected).cp, 90);
});

test('bounded, mate, misordered and bestmove-inconsistent scores never become numeric cp gaps', () => {
  for (const scores of [['cp 100 lowerbound', 'cp 0'], ['mate 3', 'cp 100'], ['mate 3', 'mate 4'], ['cp 10', 'cp 20']]) {
    const snapshot = selectCoherentDepth([info(4, 1, 'e2e4', scores[0]), info(4, 2, 'd2d4', scores[1])], 2, 'e2e4');
    assert.equal(exactCentipawnGap(snapshot).cp, null);
  }
});

function fake(t, lines, { multipvOption = true } = {}) {
  const child = new EventEmitter(), commands = [];
  child.stdout = new EventEmitter(); child.stderr = { resume() {} };
  child.stdin = new EventEmitter(); child.stdin.writable = true; child.stdin.destroyed = false;
  child.exitCode = null; child.signalCode = null; child.stdin.end = () => {};
  const emit = rows => queueMicrotask(() => child.stdout.emit('data', Buffer.from(rows.join('\n') + '\n')));
  const close = () => { if (child.exitCode !== null) return; child.exitCode = 0; queueMicrotask(() => child.emit('close', 0)); };
  child.kill = () => { close(); return true; };
  child.stdin.write = value => {
    const command = value.trim(); commands.push(command);
    if (command === 'uci') emit(['id name Fake diagnostic engine',
      'option name Threads type spin default 1 min 1 max 8', 'option name Hash type spin default 32 min 1 max 1024',
      'option name Skill Level type spin default 20 min 0 max 20', 'option name Clear Hash type button',
      ...(multipvOption ? ['option name MultiPV type spin default 1 min 1 max 256'] : []), 'uciok']);
    else if (command === 'isready') emit(['readyok']);
    else if (command.startsWith('go nodes ')) emit(lines);
    else if (command === 'quit') close();
    return true;
  };
  t.mock.method(childProcess, 'spawn', () => child);
  return commands;
}

test('separate UCI adapter negotiates MultiPV and retains ranks and raw transcripts', async t => {
  const commands = fake(t, [info(4, 1, 'e2e4', 'cp 120'), info(4, 2, 'd2d4', 'cp 10'), info(4, 3, 'g1f3', 'cp 0'),
    'info nodes 1001 time 9', 'bestmove e2e4']);
  const engine = new MultiPVEngine({ path: '/fake' }); t.after(() => engine.close());
  await engine.start(); await engine.newGame();
  const result = await engine.searchMultiPV({ fen: FEN, nodes: 1000, multipv: 3, legalMoveCount: 20 });
  assert.equal(result.lines.length, 3); assert.equal(result.gap.cp, 110); assert.equal(result.rawLines.length, 4);
  assert.equal(result.finalStats.nodes, 1001);
  assert(commands.includes('setoption name MultiPV value 3')); assert(commands.includes('setoption name Clear Hash'));
  assert.deepEqual(commands.slice(-4), ['setoption name MultiPV value 3', 'isready', `position fen ${FEN}`, 'go nodes 1000']);
});

test('early bestmove and fewer legal moves produce explicit incomplete or reduced-count results', async t => {
  fake(t, ['bestmove e2e4']);
  const engine = new MultiPVEngine({ path: '/fake' }); t.after(() => engine.close()); await engine.start();
  const early = await engine.searchMultiPV({ fen: FEN, nodes: 1000, multipv: 3, legalMoveCount: 2 });
  assert.equal(early.expectedVariations, 2); assert.equal(early.complete, false); assert.equal(early.gap.cp, null);
  const reduced = selectCoherentDepth([info(1, 1, 'e2e4'), info(1, 2, 'd2d4', 'cp 0')], 2, 'e2e4');
  assert.equal(reduced.complete, true);
});

test('an engine without MultiPV cannot silently run the comparison as best-line-only', async t => {
  fake(t, [], { multipvOption: false });
  const engine = new MultiPVEngine({ path: '/fake' }); t.after(() => engine.close());
  await assert.rejects(engine.start(), /MultiPV/);
});

const nativePath = process.env.BALANCE_NATIVE_TEST_PATH || path.resolve(__dirname, '../node_modules/.cache/levelup-native/stockfish');
test('available native engine produces coherent legal MultiPV lines in both arms', { skip: !fs.existsSync(nativePath) }, async t => {
  const { Chess } = require('chess.js');
  const engine = new MultiPVEngine({ path: nativePath, variant: 'chess' });
  t.after(() => engine.close()); await engine.start();
  for (const multipv of [1, 3]) {
    await engine.newGame();
    const result = await engine.searchMultiPV({ fen: FEN, nodes: 8000, multipv, legalMoveCount: 20 });
    assert.equal(result.complete, true); assert.equal(result.lines.length, multipv);
    assert(result.depth >= 1); assert(result.rawLines.length >= multipv);
    for (const line of result.lines) {
      const board = new Chess(FEN);
      for (const move of line.pv) assert(board.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) }));
    }
  }
});
