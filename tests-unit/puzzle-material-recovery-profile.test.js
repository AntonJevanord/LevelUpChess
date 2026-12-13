'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Chess } = require('chess.js');
const material = require('../src/puzzle-data');
const { proveMaterialRecovery } = require('../scripts/puzzles/material-recovery-proof');
const profiler = require('../scripts/profile-material-recovery');
const FREE = '7k/q7/8/8/8/8/1P6/R6K w - - 0 1';
let live = 0;
function board(fen) {
  const game = new Chess(fen); live++;
  return {
    fen: () => game.fen(), turn: () => game.turn(), isCheck: () => game.isCheck(),
    moves: () => material.legalUcis(game),
    san: uci => game.moves({ verbose: true }).find(row => material.uciOf(row) === uci)?.san,
    push(uci) { try { return Boolean(material.playUci(game, uci)); } catch { return false; } },
    outcome: () => game.isGameOver() ? { reason: game.isCheckmate() ? 'checkmate' : 'draw',
      result: game.isCheckmate() ? game.turn() === 'w' ? '0-1' : '1-0' : '1/2-1/2' } : null,
    dispose() { live--; }
  };
}
const rules = { createBoard: board };
const withoutTime = value => {
  const copy = JSON.parse(JSON.stringify(value)); delete copy.elapsedMs; return copy;
};
test.afterEach(() => assert.equal(live, 0, 'profiling disposes every temporary board'));

test('instrumentation preserves exact positive, negative, ambiguous and quiet-recovery answers', async () => {
  const cases = [
    { initialFen: FREE, expected: 'proved' },
    { initialFen: 'r6k/8/8/8/8/8/rP6/Q6K w - - 0 1', rootMoves: ['a1a2'] },
    { initialFen: '7k/q1R5/8/8/8/8/1P6/R6K w - - 0 1', expected: 'ambiguous' },
    { initialFen: '7k/8/2n5/8/8/8/rP6/Q6K w - - 0 1', rootMoves: ['a1a2'], expected: 'proved' }
  ];
  for (const { expected, ...input } of cases) {
    const question = { rules, ...input, moves: 1, nodeLimit: 3000, timeLimitMs: 0 };
    const old = await proveMaterialRecovery(question), measured = await profiler.profileQuestion(question);
    assert.deepEqual(withoutTime(measured.proof), withoutTime(old));
    if (expected) assert.equal(measured.proof.status, expected);
    else assert.notEqual(measured.proof.status, 'proved');
    assert(measured.api.methods.createBoard.calls > 0);
    for (const method of ['fen', 'moves', 'san', 'push', 'outcome', 'dispose']) {
      assert(measured.api.methods[method].calls > 0, method + ' is measured');
      assert(measured.api.methods[method].inclusiveMs >= measured.api.methods[method].selfMs);
      assert(measured.api.methods[method].selfMs >= 0);
    }
    assert.equal(measured.api.methods.createBoard.calls, measured.api.methods.dispose.calls);
  }
});

test('horizon origins retain legal move and virtual-probe paths without becoming proof failures', async () => {
  const fen = '7k/8/2n5/8/8/8/rP6/Q6K w - - 0 1';
  const result = await profiler.profileQuestion({ rules, initialFen: fen, moves: 1,
    rootMoves: ['a1a2'], nodeLimit: 3000, settlePlies: 1, timeLimitMs: 0 });
  assert.equal(result.proof.status, 'proved', 'an unresolved failed candidate must not poison a later proven save');
  assert(result.trace.counts.horizonOrigins > 0);
  assert(result.trace.counts.unknownReturns >= result.trace.counts.horizonOrigins);
  assert.equal(result.trace.counts.propagatedUnknownReturns,
    result.trace.counts.unknownReturns - result.trace.counts.horizonOrigins);
  const events = result.trace.events.filter(row => row.type === 'horizon');
  assert(events.length > 0);
  let probes = 0;
  const baseline = material.materialBalance(fen, 'w');
  for (const event of events) {
    let game = new Chess(fen);
    for (const edge of event.path) {
      assert.equal(edge.fromFen, game.fen());
      if (edge.kind === 'probe') { game = new Chess(material.passProbeFen(game.fen())); probes++; }
      else {
        assert.equal(edge.kind, 'move');
        assert(material.playUci(game, edge.move));
      }
      assert.equal(edge.toFen, game.fen());
    }
    assert.equal(event.fen, game.fen()); assert.equal(event.remaining, 0);
    assert.equal(event.checked, game.isCheck());
    assert.equal(event.gain, material.materialBalance(game.fen(), 'w') - baseline);
  }
  assert(probes > 0, 'retained paths distinguish a virtual turn-pass audit from a played move');
});

test('retention limits bound the trace while aggregate counts and proof work continue', async () => {
  const question = { rules, initialFen: '7k/8/2n5/8/8/8/rP6/Q6K w - - 0 1', moves: 1,
    rootMoves: ['a1a2'], nodeLimit: 3000, settlePlies: 1, timeLimitMs: 0 };
  const small = await profiler.profileQuestion(question, { maxEvents: 1 });
  const full = await profiler.profileQuestion(question);
  assert.equal(small.trace.events.length, 1);
  assert(full.trace.events.length > 1);
  assert.deepEqual(small.trace.counts, full.trace.counts);
  assert.deepEqual(withoutTime(small.proof), withoutTime(full.proof));
  assert(small.trace.topBranches.length <= 10);
});

test('source receipts reject changed instrumentation targets and leave the frozen source untouched', async () => {
  const file = path.resolve(__dirname, '../scripts/puzzles/material-recovery-proof.js');
  const bytes = fs.readFileSync(file), source = bytes.toString('utf8').replace(/\r\n/g, '\n');
  assert.throws(() => profiler.instrumentProver({ source: 'unrelated source' }));
  assert.throws(() => profiler.instrumentProver({ source: source + '\n// changed\n' }));
  const measured = await profiler.profileQuestion({ rules, initialFen: FREE, moves: 1, nodeLimit: 1000, timeLimitMs: 0 });
  assert.equal(measured.source.sha256LF, require('node:crypto').createHash('sha256').update(source).digest('hex'));
  assert.deepEqual(fs.readFileSync(file), bytes);
});

test('API profiling observes nested legal-move calls without changing the method receiver', async () => {
  const nestedRules = { createBoard(fen) {
    const wrapped = board(fen), originalSan = wrapped.san;
    wrapped.san = function (uci) {
      assert(this.moves().includes(uci));
      return originalSan(uci);
    };
    return wrapped;
  } };
  const measured = await profiler.profileQuestion({ rules: nestedRules, initialFen: FREE,
    moves: 1, nodeLimit: 1000, timeLimitMs: 0 });
  assert.equal(measured.proof.status, 'proved');
  const methods = measured.api.methods;
  assert(methods.san.calls > 0);
  assert(methods.moves.calls >= methods.san.calls, 'each SAN call made its nested moves call through the measured receiver');
  assert(methods.san.inclusiveMs >= methods.san.selfMs);
});

test('cancellation and invalid questions cannot be turned into successful profiling results', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(profiler.profileQuestion({ rules, initialFen: FREE, signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(profiler.profileQuestion({ rules, initialFen: FREE, moves: 0 }));
  await assert.rejects(profiler.profileQuestion({ rules, initialFen: FREE, nodeLimit: 0 }));
});

test('profile command bounds the selected workload and refuses foreign output folders', () => {
  const args = profiler.parseArgs(['--case', 'authored-03', '--out', 'profile-new', '--visits', '2000']);
  assert.equal(args.caseId, 'authored-03'); assert.equal(args.visits, 2000);
  assert.equal(profiler.parseArgs(['--check']).check, true);
  for (const bad of [[], ['--case', 'authored-03'], ['--out', 'x', '--visits', '0'],
    ['--out', 'x', '--visits', '10001'], ['--out', 'x', '--visits', '1.5'],
    ['--check', '--out', 'x'], ['--out', 'x', '--threads', '4']]) assert.throws(() => profiler.parseArgs(bad));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'material-profile-test-'));
  try {
    const empty = path.join(temp, 'empty'); fs.mkdirSync(empty);
    assert.equal(profiler.assertOutput(empty), fs.realpathSync(empty));
    fs.writeFileSync(path.join(empty, 'keep.txt'), 'user data');
    assert.throws(() => profiler.assertOutput(empty));
    assert.equal(fs.readFileSync(path.join(empty, 'keep.txt'), 'utf8'), 'user data');
    const owned = path.join(temp, 'owned'); fs.mkdirSync(owned);
    fs.writeFileSync(path.join(owned, 'recovery.json'), '{}');
    assert.throws(() => profiler.assertOutput(path.join(owned, 'child')));
    assert.throws(() => profiler.assertOutput(path.resolve(__dirname, '../experiments/puzzles/profile-test')));
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});
