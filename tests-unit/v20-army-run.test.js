'use strict';

// Coordinator fixtures test durability and stop/resume, not chess strength.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const run = require('../scripts/balance/v20-army-run');
const plan = {
  id: 'scripted-army-coordinator-fixture', settings: { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 },
  armies: ['A', 'B', 'C'].map((key, index) => ({ key, label: key, index, army: {} })),
  pairs: [{ index: 0, a: 0, b: 1, groupId: 'g' }, { index: 1, a: 0, b: 2, groupId: 'g' }, { index: 2, a: 1, b: 2, groupId: 'g' }],
  groups: [{ id: 'g', profile: { config: '[fixture:chess]\n', variant: 'fixture', hash: 'fixture' } }],
  openings: Array.from({ length: 64 }, (_, i) => ({ id: 'case-' + i, moves: [] })),
};
function fixture(t, hook = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-v20-run-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const signals = new EventEmitter(), input = new EventEmitter(), calls = { starts: 0, closes: 0, played: 0 };
  Object.assign(input, { isTTY: true, isRaw: false, setRawMode(value) { this.isRaw = value; }, resume() {}, pause() {} });
  class Engine { async start() { calls.starts++; } async close() { calls.closes++; } }
  const dependencies = { enginePath: process.execPath, overlaySha256: 'f'.repeat(64), buildPlan: () => plan,
    signals, input, Engine, log() {}, makeRules: async () => ({}), check: async () => {},
    validate: async (row, { game }) => { assert.equal(row.id, game.id); assert.equal(row.runId.length, 36); },
    async play({ manifest, game, attempt, signal }) {
      calls.played++; const response = await hook({ calls, input, signals, game, attempt, signal });
      return { ...game, runId: manifest.runId, attempt, status: 'completed', result: '1-0',
        reason: 'scripted-coordinator-fixture', durationMs: 10, ...response };
    } };
  return { root, dependencies, calls, input, signals };
}
test('the shared queue bounds whole pairs and resume preserves finalized records without replaying games', async t => {
  const f = fixture(t);
  const first = await run.runStudy({ out: f.root, jobs: 2, openings: 1, stopAfterPairs: 1 }, f.dependencies);
  assert.equal(first.report.finalizedGames, 2); assert.equal(first.report.scoredGames, 2); assert.equal(f.calls.played, 2);
  const saved = fs.readFileSync(path.join(f.root, 'games.jsonl'), 'utf8');
  const resumed = await run.runStudy({ resume: f.root }, f.dependencies);
  assert.equal(resumed.report.finalizedGames, 6); assert.equal(resumed.report.scoredGames, 6);
  assert.equal(f.calls.played, 6); assert.ok(fs.readFileSync(path.join(f.root, 'games.jsonl'), 'utf8').startsWith(saved));
  const reported = await run.runStudy({ report: f.root }, { ...f.dependencies, enginePath: undefined });
  assert.equal(reported.report.scoredGames, 6); assert.equal(f.calls.played, 6);
  assert.equal(f.calls.starts, f.calls.closes); assert.equal(f.signals.listenerCount('SIGINT'), 0); assert.equal(f.input.isRaw, false);
});

test('g stops after an active game, p after its pair, and q preserves an unscored retry', async t => {
  for (const key of ['g', 'p', 'q']) {
    const f = fixture(t, ({ calls, input }) => {
      if (calls.played === 1) { input.emit('data', key); if (key === 'q') return { status: 'aborted', result: '*', reason: 'scripted interruption' }; }
    });
    const first = await run.runStudy({ out: f.root, jobs: 1, openings: 1 }, f.dependencies);
    assert.equal(first.stopped, true); assert.equal(first.report.finalizedGames, key === 'g' ? 1 : key === 'p' ? 2 : 0);
    assert.equal(first.report.scoredGames, key === 'p' ? 2 : 0);
    const final = await run.runStudy({ resume: f.root }, f.dependencies);
    assert.equal(final.report.scoredGames, 6); assert.equal(f.calls.starts, f.calls.closes);
    if (key === 'q') {
      const rows = fs.readFileSync(path.join(f.root, 'games.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
      assert.equal(rows[1].id, rows[0].id); assert.equal(rows[1].attempt, 2);
    }
  }
});

test('case extension retains the original journal and only adds newly declared cases', async t => {
  const f = fixture(t); await run.runStudy({ out: f.root, jobs: 2, openings: 1 }, f.dependencies);
  const saved = fs.readFileSync(path.join(f.root, 'games.jsonl'), 'utf8');
  const extended = await run.runStudy({ resume: f.root, openings: 8 }, f.dependencies);
  assert.equal(extended.report.finalizedGames, 48); assert.equal(extended.report.scoredGames, 48);
  assert.ok(fs.readFileSync(path.join(f.root, 'games.jsonl'), 'utf8').startsWith(saved));
  assert.equal(f.calls.played, 48); assert.equal(extended.report.targetOpenings, 8);
  await assert.rejects(run.runStudy({ resume: f.root, openings: 1 }, f.dependencies), /Only extend/);
});

test('a partial journal tail is backed up on resume, while engine identity changes are refused', async t => {
  const f = fixture(t); await run.runStudy({ out: f.root, jobs: 1, openings: 1, stopAfterPairs: 1 }, f.dependencies);
  fs.appendFileSync(path.join(f.root, 'games.jsonl'), '{"id":"interrupted');
  await assert.rejects(run.runStudy({ report: f.root }, f.dependencies), /incomplete tail/);
  const resumed = await run.runStudy({ resume: f.root }, f.dependencies);
  assert.equal(resumed.report.scoredGames, 6); assert.ok(fs.readdirSync(f.root).some(name => name.startsWith('recovered-tail-')));
  const other = path.join(f.root, 'other-engine'); fs.writeFileSync(other, 'another engine');
  // Foreign files are rejected first; keep the replacement executable outside the run.
  const engine = path.join(path.dirname(f.root), path.basename(f.root) + '-engine'); fs.renameSync(other, engine);
  t.after(() => fs.unlinkSync(engine));
  await assert.rejects(run.runStudy({ resume: f.root }, { ...f.dependencies, enginePath: engine }), /original engine/);
});


test('owned report temporaries survive read-only reporting and are removed only during resume', async t => {
  const f = fixture(t);
  await run.runStudy({ out: f.root, jobs: 1, openings: 1, stopAfterPairs: 1 }, f.dependencies);
  const temporary = path.join(f.root, 'report.json.12345678-1234-1234-1234-123456789abc.tmp');
  fs.writeFileSync(temporary, '{interrupted');
  const journal = fs.readFileSync(path.join(f.root, 'games.jsonl'));
  await run.runStudy({ report: f.root }, f.dependencies);
  assert.ok(fs.existsSync(temporary));
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'games.jsonl')), journal);
  await run.runStudy({ resume: f.root }, f.dependencies);
  assert.ok(!fs.existsSync(temporary));
  fs.writeFileSync(path.join(f.root, 'foreign.tmp'), 'foreign');
  await assert.rejects(run.runStudy({ resume: f.root }, f.dependencies), /Foreign army-panel/);
});

test('preflight cancellation stops cleanly while engine failure remains an error', async t => {
  const f = fixture(t);
  const paused = await run.runStudy({ out: f.root, jobs: 1, openings: 1 }, { ...f.dependencies,
    check: async () => { f.signals.emit('SIGINT'); throw Object.assign(new Error('cancelled preflight'), { name: 'AbortError' }); } });
  assert.ok(paused.stopped); assert.equal(f.calls.played, 0);
  await assert.rejects(run.runStudy({ resume: f.root }, { ...f.dependencies,
    play: async () => { throw new Error('engine communication failed'); } }), /engine communication failed/);
  assert.equal(f.calls.starts, f.calls.closes);
  assert.equal(f.signals.listenerCount('SIGINT'), 0); assert.equal(f.input.isRaw, false);
});

test('extending cannot legitimize journal games outside the previous case target', async t => {
  const f = fixture(t);
  await run.runStudy({ out: f.root, jobs: 1, openings: 1, stopAfterPairs: 1 }, f.dependencies);
  const journal = path.join(f.root, 'games.jsonl'), row = JSON.parse(fs.readFileSync(journal, 'utf8').split('\n')[0]);
  row.id = row.id.replace('-o00-', '-o01-'); row.caseIndex = 1;
  fs.appendFileSync(journal, JSON.stringify(row) + '\n');
  await assert.rejects(run.runStudy({ resume: f.root, openings: 8 }, f.dependencies), /declared case coverage/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, run.MANIFEST))).targetOpenings, 1);
});
