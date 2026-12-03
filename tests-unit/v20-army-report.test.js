'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const stats = require('../scripts/balance/v20-army-stats');
const api = require('../scripts/v20-army-report');

const plan = { armies: ['A', 'B', 'C'].map((key, index) => ({ key, label: key, index,
  purchases: [{ id: 'design-' + key, label: 'Piece ' + key, family: 'pawn', level: 1 }] })),
  pairs: [{ index: 0, a: 0, b: 1 }, { index: 1, a: 0, b: 2 }, { index: 2, a: 1, b: 2 }],
  openings: Array.from({ length: 64 }, () => ({})), settings: { nodes: 40000 } };
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-army-report-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'run'); fs.mkdirSync(root);
  const state = stats.createStatistics(plan);
  for (const [color, result] of [['w', '1-0'], ['b', '0-1']]) state.apply({ pairIndex: 0,
    caseIndex: 0, aColor: color, attempt: 1, status: 'completed', result });
  const planHash = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
  const report = { ...state.report(), runId: 'fixture-run', planHash, engineSha256: 'a'.repeat(64) };
  const manifest = { schemaVersion: 1, format: 'levelup-v20-army-panel-001', runId: report.runId, planHash, plan,
    engineSha256: report.engineSha256, targetOpenings: 1 };
  fs.writeFileSync(path.join(root, 'report.json'), JSON.stringify(report));
  fs.writeFileSync(path.join(root, 'army-panel.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(root, '.army-panel.lock'), 'active-worker-fixture');
  fs.writeFileSync(path.join(root, 'games.jsonl'), 'unreadable journal fixture');
  return { base, root, report, manifest };
}
function snapshot(root) { return new Map(fs.readdirSync(root).map(name => [name, fs.readFileSync(path.join(root, name))])); }
function piecesFixture() {
  return { analyzePieces(report, passedPlan, options) {
    assert.equal(report.runId, 'fixture-run'); assert.deepEqual(passedPlan, plan);
    assert.deepEqual(options, { minPartnerPairs: 8 }); return { fixture: true };
  }, renderPiecesMarkdown(analysis) { assert.equal(analysis.fixture, true); return 'Piece analysis fixture\n'; } };
}
test('the report command accepts only an input directory and optional external output', () => {
  assert.deepEqual(api.parseArgs(['--run', 'run']), { run: 'run' });
  assert.deepEqual(api.parseArgs(['--run', 'run', '--out', 'report.md']), { run: 'run', out: 'report.md' });
  assert.deepEqual(api.parseArgs(['--run', 'run', '--min-partner-pairs', '2']), { run: 'run', minPartnerPairs: 2 });
  for (const args of [[], ['--run'], ['--out', 'x'], ['--run', 'a', '--run', 'b'], ['--run', 'a', '--engine', 'x']]) assert.throws(() => api.parseArgs(args));
  for (const value of ['0', '-1', '1.5', 'NaN', '99999999999999999999999']) assert.throws(() => api.parseArgs(['--run', 'run', '--min-partner-pairs', value]));
});
test('all armies can be printed while the run is locked without opening its journal or changing source files', t => {
  const f = fixture(t), before = snapshot(f.root), printed = [];
  const result = api.main(['--run', f.root], { ...piecesFixture(), print: value => printed.push(value) });
  assert.equal(result.report.scoredGames, 2); assert.equal(printed.length, 1);
  assert.match(printed[0], /\| B \| 0 \/ 0 \/ 2 \| 0\.00%/);
  assert.match(printed[0], /Weighted overall army score: \*\*50\.00%\*\*/);
  assert.match(printed[0], /Piece analysis fixture/);
  assert.deepEqual(snapshot(f.root), before);
});
test('external Markdown export creates no run files and refuses inside, symbolic-link and hard-link destinations', t => {
  const f = fixture(t), before = snapshot(f.root), target = path.join(f.base, 'reports', 'armies.md');
  const result = api.main(['--run', f.root, '--out', target], piecesFixture());
  assert.equal(result.out, target); assert.match(fs.readFileSync(target, 'utf8'), /All 3 armies are listed/);
  assert.throws(() => api.main(['--run', f.root, '--out', path.join(f.root, 'view.md')], piecesFixture()), /outside/);
  if (process.platform !== 'win32') {
    const linked = path.join(f.base, 'linked'); fs.symlinkSync(f.root, linked, 'dir');
    assert.throws(() => api.main(['--run', f.root, '--out', path.join(linked, 'view.md')], piecesFixture()), /outside/);
  }
  const hardLink = path.join(f.base, 'hard-linked-report.json'); fs.linkSync(path.join(f.root, 'report.json'), hardLink);
  assert.throws(() => api.main(['--run', f.root, '--out', hardLink], piecesFixture()), /linked/);
  assert.deepEqual(snapshot(f.root), before);
});
test('saved reports reject inconsistent coverage and totals rather than displaying misleading scores', t => {
  const f = fixture(t);
  for (const change of [r => { r.scoredGames += 2; }, r => { r.armies[0].points++; },
    r => { r.armies[0].availableScore = 0.5; }, r => { r.armies[0].completePairs = 0; }]) {
    const report = structuredClone(f.report); change(report);
    assert.throws(() => api.validateReport(report), /Invalid saved army report/);
  }
});
test('piece membership is bound to the declaration hash and run identity', t => {
  const f = fixture(t);
  const edited = structuredClone(f.manifest); edited.plan.armies[0].purchases[0].id = 'changed';
  fs.writeFileSync(path.join(f.root, 'army-panel.json'), JSON.stringify(edited));
  assert.throws(() => api.loadReport(f.root), /does not match its declaration/);
  fs.writeFileSync(path.join(f.root, 'army-panel.json'), JSON.stringify({ ...f.manifest, runId: 'other-run' }));
  assert.throws(() => api.loadReport(f.root), /does not match its declaration/);
});
test('the live read-only view includes validated per-piece scores and partner coverage', t => {
  const f = fixture(t), before = snapshot(f.root), printed = [];
  api.main(['--run', f.root, '--min-partner-pairs', '1'], { print: value => printed.push(value) });
  assert.match(printed[0], /## Pieces in their tested armies/);
  assert.match(printed[0], /\| Piece A \| 1 \| 2 \/ 0 \/ 0 \| 100\.00%/);
  assert.match(printed[0], /\| Piece B \| 1 \| 0 \/ 0 \/ 2 \| 0\.00%/);
  assert.match(printed[0], /Require at least 1 complete color pairs/);
  assert.deepEqual(snapshot(f.root), before);
});
