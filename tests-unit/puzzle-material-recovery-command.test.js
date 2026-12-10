'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('../scripts/material-recovery');

test('recovery CLI separates fresh runs, saved selection and node-only budgets', () => {
  const options = cli.parseArgs(['--out', 'new', '--proof-nodes', '80000', '--proof-ms', '0', '--only', 'authored-03,authored-06']);
  assert.equal(options.proofNodes, 80000); assert.equal(options.proofMs, 0);
  assert.deepEqual(options.only, ['authored-03', 'authored-06']);
  assert.equal(cli.parseArgs(['--resume', 'saved', '--stop-after', '1']).stopAfter, 1);
  assert.equal(cli.parseArgs(['--check']).check, true);
  for (const args of [[], ['--out', 'o', '--resume', 'o'], ['--out', 'o', '--proof-nodes', '0'],
    ['--out', 'o', '--proof-nodes', '1000001'], ['--out', 'o', '--proof-ms', '-1'],
    ['--out', 'o', '--proof-nodes', '1.5'], ['--out', 'o', '--only', 'authored-03,authored-03'],
    ['--resume', 'o', '--only', 'authored-03'], ['--resume', 'o', '--proof-ms', '0'],
    ['--check', '--proof-ms', '0'], ['--out', 'o', '--stop-after', '0'], ['--out', 'o', '--threads', '4']]) assert.throws(() => cli.parseArgs(args));
});

test('help starts no campaign and check forwards no output or native search options', async () => {
  let calls = 0, text = '';
  await cli.main(['--help'], { log: value => { text += value; }, run: () => { calls++; } });
  assert.equal(calls, 0); assert.match(text, /no new games or engine analysis/i);
  await cli.main(['--check'], { log() {}, run: options => {
    calls++; assert.equal(options.check, true); assert.equal(options.out, undefined);
    assert.equal(options.enginePath, undefined); assert(options.signal instanceof AbortSignal);
  } });
  assert.equal(calls, 1);
});

test('command removes signal listeners after success or failure', async () => {
  const before = [process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')];
  await cli.main(['--out', 'new'], { log() {}, run: async () => ({ state: 'complete' }) });
  await assert.rejects(cli.main(['--out', 'new'], { log() {}, run: async () => { throw new Error('controlled'); } }), /controlled/);
  assert.deepEqual([process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')], before);
});
