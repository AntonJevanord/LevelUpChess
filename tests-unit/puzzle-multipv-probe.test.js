'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Chess } = require('chess.js');
const { pieceMap, placementFromMap } = require('../src/profile-fen');
const probe = require('../scripts/puzzles/multipv-probe');
const { selectCoherentDepth, exactCentipawnGap } = require('../scripts/puzzles/multipv-uci');
const cli = require('../scripts/puzzle-multipv-probe');

function fixture(t, cohorts = ['equal-4']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'multipv-fixture-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceRoot = path.join(root, 'source'); fs.mkdirSync(sourceRoot);
  const file = path.join(sourceRoot, 'source.txt'); fs.writeFileSync(file, 'frozen fixture');
  const digest = probe.sha(fs.readFileSync(file));
  function createBoard(fen) {
    const initial = pieceMap(fen), custom = [...initial].find(([, c]) => c === 'A')?.[0];
    let customSquare = custom;
    const fields = fen.split(' '); fields[0] = fields[0].replace(/A/g, 'N');
    const chess = new Chess(fields.join(' '));
    return { fen() {
      const value = chess.fen().split(' '), pieces = pieceMap(chess.fen());
      if (customSquare && pieces.get(customSquare) === 'N') pieces.set(customSquare, 'A');
      value[0] = placementFromMap(pieces); return value.join(' ');
    }, turn: () => chess.turn(), isCheck: () => chess.isCheck(), moves: () => chess.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion || '')),
    san(move) { return chess.moves({ verbose: true }).find(m => m.from + m.to + (m.promotion || '') === move)?.san || ''; },
    push(move) {
      try { const made = chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });
        if (customSquare === made.from) customSquare = made.to;
        else if (customSquare === made.to) customSquare = undefined;
        return Boolean(made);
      } catch { return false; }
    }, outcome: () => chess.isCheckmate() ? { result: chess.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' } : null,
    dispose() {} };
  }
  const start = new Chess().fen().replace('RNBQKBNR', 'RABQKBNR'), moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  const last = createBoard(start); moves.forEach(m => assert(last.push(m))); const finalFen = last.fen();
  const profile = { hash: 'f'.repeat(64), registryHash: 'd'.repeat(64), variant: 'fixture-probe',
    config: '[fixture-probe:chess]\ncustomPiece1 = a:NAD\n', definitionsByLetter: { a: { family: 'knight' } } };
  const contexts = cohorts.map((cohort, index) => ({ key: 'context-' + index, profile,
    identity: { runId: 'source-run', stageKey: 'fixture', cohort: 'generic', engineSha256: 'e'.repeat(64) },
    rulesFactory: async () => ({ createBoard }),
    records: [{ id: cohort + '-' + index, attempt: 1, status: 'completed', result: '0-1', reason: 'checkmate',
      startFen: start, finalFen, moves, openingMoves: [], cohortId: cohort }] }));
  const source = { root: sourceRoot, manifest: { runId: 'source-run', format: 'fixture' }, contexts,
    files: [{ file, sha256: digest }], verify() { if (probe.sha(fs.readFileSync(file)) !== digest) throw new Error('Source bytes changed.'); return true; } };
  const engine = path.join(root, 'engine'); fs.writeFileSync(engine, 'fixture-engine');
  const calls = [];
  class FakeEngine {
    async start() { calls.push('start'); }
    async close() { calls.push('close'); }
    async newGame() { calls.push('clear'); }
    async perft({ fen }) { return createBoard(fen).moves(); }
    async searchMultiPV({ fen, moves, nodes, multipv, legalMoveCount }) {
      calls.push('search-' + multipv);
      const board = createBoard(fen); moves.forEach(m => assert(board.push(m)));
      const choices = board.moves().sort().slice(0, Math.min(multipv, legalMoveCount));
      const rawLines = choices.map((move, index) => `info depth 4 multipv ${index + 1} score cp ${200 - index * 150} nodes ${nodes} time 5 pv ${move}`);
      const snapshot = selectCoherentDepth(rawLines, choices.length, choices[0]);
      return { requestedMultiPV: multipv, expectedVariations: choices.length, nodeBudget: nodes,
        bestmove: choices[0], elapsedMs: 5, ...snapshot, gap: exactCentipawnGap(snapshot), rawLines };
    }
  }
  return { root, source, engine, calls, FakeEngine, file, output: path.join(root, 'output') };
}

test('cohort round robin precedes the game cap and one position is selected per game', async t => {
  const f = fixture(t, ['equal-4', 'equal-4', 'equal-4', 'equal-20', 'mixed-4-20']);
  const prepared = await probe.prepare([f.source], { maxGames: 3, maxPositions: 3, nodes: 1000 });
  assert.equal(prepared.declaration.positions.length, 3);
  assert.deepEqual(prepared.declaration.positions.map(p => p.cohort).sort(), ['equal-20', 'equal-4', 'mixed-4-20']);
  assert(prepared.declaration.positions.every(p => p.ply === 2 && p.initialMoves.length === 2));
  assert.deepEqual(prepared.declaration.positions.map(p => p.armOrder), [[1, 3], [3, 1], [1, 3]]);
});

test('paired probe durably resumes only missing arms and clears hash before every search', async t => {
  const f = fixture(t), settings = { maxGames: 1, maxPositions: 1, nodes: 1000 }, deps = { Engine: f.FakeEngine, log() {} };
  const first = await probe.run({ sources: [f.source], out: f.output, settings, enginePath: f.engine, stopAfter: 1 }, deps);
  assert.equal(first.completed, 1); assert.equal(first.stopped, true);
  const second = await probe.run({ sources: [f.source], out: f.output, resume: true, enginePath: f.engine }, deps);
  assert.equal(second.completed, 2); assert.equal(second.completePositionPairs, 1);
  assert.equal(f.calls.filter(x => x.startsWith('search')).length, 2);
  assert.equal(f.calls.filter(x => x === 'clear').length, 2);
  const rows = fs.readFileSync(path.join(f.output, 'positions.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(r => r.multipv).sort(), [1, 3]);
  assert.equal(rows.find(r => r.multipv === 3).nomination.status, 'unverified-screening-nomination');
  assert.equal(rows.find(r => r.multipv === 1).nomination, null);
  assert(!fs.existsSync(path.join(f.output, '.multipv-probe.lock')));
});

test('source changes reject resume without replacing its prior report or journal', async t => {
  const f = fixture(t), deps = { Engine: f.FakeEngine, log() {} };
  await probe.run({ sources: [f.source], out: f.output, settings: { maxGames: 1, maxPositions: 1, nodes: 1000 }, enginePath: f.engine, stopAfter: 1 }, deps);
  const before = fs.readFileSync(path.join(f.output, 'report.json'));
  fs.writeFileSync(f.file, 'modified');
  await assert.rejects(probe.run({ sources: [f.source], out: f.output, resume: true, enginePath: f.engine }, deps), /Source bytes changed/);
  assert.deepEqual(fs.readFileSync(path.join(f.output, 'report.json')), before);
});

test('an interrupted journal tail is preserved and completed records remain resumable', async t => {
  const f = fixture(t), deps = { Engine: f.FakeEngine, log() {} };
  await probe.run({ sources: [f.source], out: f.output, settings: { maxGames: 1, maxPositions: 1, nodes: 1000 }, enginePath: f.engine, stopAfter: 1 }, deps);
  fs.appendFileSync(path.join(f.output, 'positions.jsonl'), '{interrupted');
  const resumed = await probe.run({ sources: [f.source], out: f.output, resume: true, enginePath: f.engine }, deps);
  assert.equal(resumed.completed, 2);
  const tail = fs.readdirSync(f.output).find(name => name.startsWith('interrupted-tail.'));
  assert.equal(fs.readFileSync(path.join(f.output, tail), 'utf8'), '{interrupted');
});

test('check mode performs no engine/output and resume rejects sampling changes', async t => {
  const f = fixture(t); let started = false;
  const result = await cli.main(['--run', f.source.root, '--check', '--max-games', '1'], {
    load: () => f.source, run() { started = true; }, log() {} });
  assert.equal(result.positions.length, 1); assert.equal(started, false); assert(!fs.existsSync(f.output));
  assert.throws(() => cli.parseArgs(['--run', 'source', '--resume', 'out', '--nodes', '1000']), /retains/);
  assert.throws(() => cli.parseArgs(['--run', 'source', '--out', 'out', '--jobs', '4']), /Unknown/);
  assert.throws(() => probe.assertOutput([f.source], path.join(f.source.root, 'nested'), false), /separate/);
});
