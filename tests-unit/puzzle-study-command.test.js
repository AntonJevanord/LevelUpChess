'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const command = require('../scripts/study-puzzles');
const required = ['--run', 'source', '--baseline', 'finished', '--out', 'new'];

test('study defaults widen only the frozen roots and leave baseline proof limits inherited', () => {
  assert.deepEqual(command.parseArgs(required), {
    runs: ['source'], baseline: 'finished', out: 'new', settings: { mode: 'roots', minMoves: 1, maxMoves: 5 },
  });
  const expanded = command.parseArgs([...required, '--run', 'second', '--pv', '--proof-ms', '0',
    '--proof-nodes', '12000', '--limit-roots', '20', '--pv-positions', '200', '--pv-plies', '10', '--pv-per-root', '2', '--pv-per-game', '3']);
  assert.deepEqual(expanded.runs, ['source', 'second']);
  assert.deepEqual(expanded.settings, { mode: 'pv', minMoves: 1, maxMoves: 5, proofMs: 0,
    proofNodes: 12000, limitRoots: 20, pvPositions: 200, pvMaxPlies: 10, pvPerRoot: 2, pvPerGame: 3 });
});

test('study parsing refuses ignored flags, invalid bounds and changed resume settings', () => {
  for (const args of [[], ['--run', 'x', '--out', 'n'], [...required, '--resume', 'old'],
    [...required, '--out', 'again'], [...required, '--proof-nodes', '0'], [...required, '--proof-ms', '-1'],
    [...required, '--proof-ms', 'NaN'], [...required, '--proof-ms', '1.5'], [...required, '--proof-ms', '600001'],
    [...required, '--min-moves', '0'], [...required, '--max-moves', '6'], [...required, '--min-moves', '4', '--max-moves', '3'],
    [...required, '--pv-positions', '12'], [...required, '--pv', '--pv-plies', '33'],
    [...required, '--pv', '--pv-per-root', '0'], [...required, '--limit-roots', '0'], [...required, '--unknown', 'x'],
    ['--help', '--run', 'x'], ['--run', 'x', '--baseline', 'old', '--resume', 'run', '--pv'],
    ['--run', 'x', '--baseline', 'old', '--resume', 'run', '--proof-ms', '0'],
    ['--run', 'x', '--baseline', 'old', '--resume', 'run', '--min-moves', '1']]) assert.throws(() => command.parseArgs(args), args.join(' '));
  assert.deepEqual(command.parseArgs(['--run', 'x', '--baseline', 'old', '--resume', 'run']), {
    runs: ['x'], baseline: 'old', resume: 'run', settings: {},
  });
});

test('help does not load sources, resolve engines or start a study', async () => {
  const logs = [];
  assert.deepEqual(await command.main(['--help'], { log: value => logs.push(value),
    load() { assert.fail('help must not load source'); }, resolveEngine() { assert.fail('help must not resolve engine'); },
    study() { assert.fail('help must not start study'); } }), { help: true });
  assert.match(logs[0], /same sampled roots/); assert.match(logs[0], /position may take hours/);
});

test('main supplies exact source, baseline, settings and shared replay factory, then removes controls', async () => {
  const signals = new EventEmitter(), calls = [], initialized = [];
  class Game { constructor(fen, variant) { this.fen = fen; this.variant = variant; } }
  const value = await command.main([...required, '--engine', 'engine.exe', '--pv'], {
    signals, load: async name => ({ root: name }), resolveEngine: selected => { assert.equal(selected, 'engine.exe'); return '/selected-engine'; },
    native: { initVariantRules: async variant => initialized.push(variant), VariantGame: Game }, log() {},
    study: async options => {
      calls.push(options); assert.equal(signals.listenerCount('SIGINT'), 1); assert.equal(signals.listenerCount('SIGTERM'), 1);
      const first = await options.createGame('first', 'variant'); const second = await options.createGame('second', 'variant');
      assert.deepEqual(initialized, ['variant']); assert.equal(first.fen, 'first'); assert.equal(second.variant, 'variant');
      signals.emit('SIGINT'); assert.ok(options.signal.aborted); return { stopped: true };
    },
  });
  assert.deepEqual(value, { stopped: true }); assert.equal(signals.listenerCount('SIGINT'), 0); assert.equal(signals.listenerCount('SIGTERM'), 0);
  const options = calls[0]; assert.deepEqual(options.sources, [{ root: 'source' }]); assert.equal(options.baselineDirectory, 'finished');
  assert.equal(options.out, 'new'); assert.equal(options.resume, false); assert.equal(options.enginePath, '/selected-engine');
  assert.deepEqual(options.settings, { mode: 'pv', minMoves: 1, maxMoves: 5 });
});

test('resume passes no overrides and exceptions never leave abort controls installed', async () => {
  const signals = new EventEmitter(), previous = () => {};
  signals.on('SIGINT', previous);
  await assert.rejects(command.main(['--run', 'source', '--baseline', 'finished', '--resume', 'study'], {
    signals, load: name => ({ root: name }), enginePath: '/exact-engine', native: {},
    study: async options => {
      assert.equal(options.resume, true); assert.equal(options.out, 'study'); assert.deepEqual(options.settings, {});
      assert.equal(options.enginePath, '/exact-engine'); throw new Error('fixture failure');
    },
  }), /fixture failure/);
  assert.deepEqual(signals.listeners('SIGINT'), [previous]); assert.equal(signals.listenerCount('SIGTERM'), 0);
});
