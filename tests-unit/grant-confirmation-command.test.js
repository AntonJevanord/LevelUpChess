'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const command = require('../scripts/grant-confirmation');

test('new confirmation requires an explicit rank and passes only ordinary flags to its fixed owned entry', async () => {
  for (const rank of [0, 1, 2]) {
    const calls = [];
    const args = ['--out', 'new-study', '--rank', String(rank), '--jobs', '2'];
    const parsed = command.parseArgs(args);
    assert.equal(parsed.rank, rank); assert.equal(parsed.jobs, 2);
    assert.deepEqual(parsed.forwarded, ['--out', 'new-study', '--jobs', '2']);
    await command.main(args, { load(selected) {
      assert.equal(selected, rank);
      return { async main(forwarded, dependencies) { calls.push({ forwarded, dependencies }); return 'selected'; } };
    }, enginePath: 'compatible-engine', log() {} });
    assert.equal(calls.length, 1); assert.deepEqual(calls[0].forwarded, parsed.forwarded);
    assert.equal(calls[0].dependencies.enginePath, 'compatible-engine');
    assert.equal(command.parseArgs(['--check', '--rank', String(rank)]).rank, rank);
  }
  for (const args of [[], ['--out', 'x'], ['--check'], ['--out', 'x', '--rank', '3'],
    ['--out', 'x', '--rank', '1', '--rank', '2'], ['--resume', 'x', '--rank', '0'],
    ['--report', 'x', '--rank', '2'], ['--out', 'x', '--rank']]) assert.throws(() => command.parseArgs(args));
});

test('resume/report recover the original choice from ordinary ownership data, with no selectable default', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-confirmation-route-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'gated-runtime.json');
  for (const rank of [0, 1, 2]) {
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, format: `levelup-grant-confirmation-rank${rank}-001` }));
    assert.equal(command.savedRank(root), rank);
    for (const mode of ['--resume', '--report']) {
      const calls = [];
      await command.main([mode, root], { load(selected) {
        assert.equal(selected, rank); return { async main(args) { calls.push(args); } };
      }, log() {} });
      assert.deepEqual(calls, [[mode, root]]);
    }
  }
  for (const value of [{ schemaVersion: 1, format: 'levelup-grant-roster-study-001' },
    { schemaVersion: 2, format: 'levelup-grant-confirmation-rank0-001' },
    { schemaVersion: 1, format: 'levelup-grant-confirmation-rank3-001' }]) {
    fs.writeFileSync(file, JSON.stringify(value)); assert.throws(() => command.savedRank(root));
  }
});

test('fixed entries own disjoint formats and immutable rank-specific snapshots without touching old parser options', () => {
  const formats = [], entries = [];
  for (const rank of [0, 1, 2]) {
    const selected = require(`../scripts/grant-confirmation-rank${rank}`);
    formats.push(selected.FORMAT); entries.push(selected.OVERLAY.entryFile);
    assert.equal(selected.FORMAT, `levelup-grant-confirmation-rank${rank}-001`);
    assert.equal(selected.OVERLAY.entryFile, `scripts/grant-confirmation-rank${rank}.js`);
    assert.equal(selected.OVERLAY.definitionFile, 'src/balance-designs-roster-revision.js');
    assert.equal(selected.REPORT_EVERY_GAMES, 10);
    assert.throws(() => selected.parseArgs(['--out', 'x', '--rank', String(rank)]));
  }
  assert.equal(new Set(formats).size, 3); assert.equal(new Set(entries).size, 3);
  assert.throws(() => require('../scripts/gated-grants').parseArgs(['--out', 'x', '--rank', '0']));
});
