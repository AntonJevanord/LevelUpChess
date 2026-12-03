'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const command = require('../scripts/v20-armies');

test('army CLI separates immutable worker counts, cumulative cases and invocation-only stop limits', () => {
  assert.deepEqual(command.parseArgs(['--out', 'new']), { out: 'new', jobs: 3, openings: 1 });
  assert.deepEqual(command.parseArgs(['--resume', 'run', '--openings', '16', '--stop-after-pairs', '10']),
    { resume: 'run', openings: 16, stopAfterPairs: 10 });
  assert.equal(command.parseArgs(['--check']).check, true);
  for (const args of [[], ['--out', 'a', '--resume', 'b'], ['--report', 'x', '--jobs', '2'],
    ['--resume', 'x', '--jobs', '2'], ['--check', '--openings', '1'], ['--out', 'x', '--openings', '2'],
    ['--out', 'x', '--stop-after-pairs', '0'], ['--out', 'x', '--jobs', '17'],
    ['--report', 'x', '--engine', 'x'], ['--out', 'x', '--out', 'y']]) assert.throws(() => command.parseArgs(args));
});

test('help and offline reports do not require an executable; collection passes the selected engine explicitly', async () => {
  const calls = [], logs = [];
  assert.deepEqual(await command.main(['--help'], { log: value => logs.push(value) }), { help: true });
  assert.match(logs[0], /36,672 games per case/);
  await command.main(['--report', 'saved'], { execute: async (options, dependencies) => calls.push({ options, dependencies }) });
  assert.equal(calls[0].dependencies.enginePath, undefined);
  await command.main(['--out', 'new'], { enginePath: process.execPath,
    execute: async (options, dependencies) => calls.push({ options, dependencies }) });
  assert.equal(calls[1].dependencies.enginePath, process.execPath); assert.equal(calls[1].options.jobs, 3);
});

test('the owned panel stops before searching and resumes/reports from its snapshot without the live checkout', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-v20-owned-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const signals = new EventEmitter(), dependencies = { enginePath: process.execPath, signals, input: { isTTY: false }, log() {},
    check: async () => signals.emit('SIGINT'),
    Engine: class { constructor() { throw new Error('No engine or strength game should start in this fixture.'); } } };
  const first = await command.main(['--out', directory, '--jobs', '1'], dependencies);
  assert.equal(first.stopped, true); assert.equal(first.report.finalizedGames, 0);
  assert.equal(first.report.scheduledGames, 36672);
  const owner = fs.readFileSync(path.join(directory, 'army-runtime.json'));
  const manifest = fs.readFileSync(path.join(directory, 'army-panel.json'));
  const detached = { ...dependencies, sourceRoot: path.join(directory, 'absent-live-checkout') };
  const resumed = await command.main(['--resume', directory], detached);
  assert.equal(resumed.report.finalizedGames, 0); assert.equal(resumed.stopped, true);
  const reported = await command.main(['--report', directory], detached);
  assert.equal(reported.report.scheduledGames, 36672); assert.equal(reported.report.scoredGames, 0);
  assert.deepEqual(fs.readFileSync(path.join(directory, 'army-runtime.json')), owner);
  assert.deepEqual(fs.readFileSync(path.join(directory, 'army-panel.json')), manifest);
  assert.equal(signals.listenerCount('SIGINT'), 0);
});
