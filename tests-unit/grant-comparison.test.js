'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const command = require('../scripts/compare-grants');
const comparison = require('../scripts/balance/grant-comparison');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
const ROOT = path.resolve(__dirname, '..');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function source(root, role) {
  const descriptor = comparison.SOURCE[role]; fs.mkdirSync(root);
  const overlay = ensureGatedOverlay({ root: ROOT, cacheDirectory: path.join(root, 'runtime'),
    name: descriptor.overlay, entryFile: descriptor.entry, definitionFile: descriptor.definitions });
  const runner = require(overlay.entry), plan = require(path.join(overlay.directory, descriptor.plan)).buildPlan();
  const owner = { schemaVersion: 1, format: descriptor.format, jobs: 1,
    directory: path.relative(root, overlay.directory).split(path.sep).join('/'), manifestSha256: overlay.manifestSha256 };
  const manifest = { schemaVersion: 1, format: descriptor.format, jobs: 1, runId: randomUUID(),
    engineSha256: 'a'.repeat(64), overlaySha256: overlay.manifestSha256, planHash: sha(plan), plan };
  fs.writeFileSync(path.join(root, 'gated-runtime.json'), JSON.stringify(owner));
  fs.writeFileSync(path.join(root, 'gated-run.json'), JSON.stringify(manifest));
  runner.materializeProfiles(root, plan);
  const group = plan.groups.find(row => row.grant.movement === (role === 'parent' ? 'F' : 'FimfnD'));
  const rules = await require(path.join(overlay.directory, 'scripts/balance/grant-gating.js')).createGatedRules({ profile: group.profile });
  const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  // Finite scripted legal history: this is an orchestration fixture, not an
  // engine game or strength observation. It never enters balance-results.
  const engine = { async newGame() {}, async search({ moves: played }) { return { move: moves[played.length] }; } };
  const records = [];
  for (const color of ['w', 'b']) {
    const game = group.schedule.find(row => row.openingId === 'start' && row.aColor === color);
    const record = await runner.playGame({ manifest, game, group, rules, engine, attempt: 1, signal: new AbortController().signal });
    assert.equal(record.status, 'completed'); assert.equal(record.reason, 'checkmate'); records.push(record);
  }
  fs.writeFileSync(path.join(root, 'games.jsonl'), records.map(row => JSON.stringify(row) + '\n').join(''));
  return { root, owner, manifest, records };
}
let directory, original, followup, readOriginal, readFollowup;
test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-comparison-'));
  original = await source(path.join(directory, 'original'), 'parent');
  followup = await source(path.join(directory, 'new'), 'followup');
  readOriginal = await comparison.readSource(original.root, 'parent');
  readFollowup = await comparison.readSource(followup.root, 'followup');
});
test.after(() => { if (directory) fs.rmSync(directory, { recursive: true, force: true }); });

test('comparison CLI requires two sources and a new output or an existing archive alone', () => {
  assert.deepEqual(command.parseArgs(['--parent', 'a', '--followup', 'b', '--out', 'c']), { parent: 'a', followup: 'b', out: 'c' });
  assert.deepEqual(command.parseArgs(['--report', 'c']), { report: 'c' });
  for (const args of [[], ['--out', 'x'], ['--parent', 'a', '--out', 'b'], ['--report', 'x', '--out', 'y'], ['--parent', 'a', '--parent', 'b']]) assert.throws(() => command.parseArgs(args));
});

test('owned source replay reuses original games, preserves partial coverage and matches all five baselines', () => {
  const result = comparison.compareSources(readOriginal, readFollowup);
  assert.equal(result.reusedOriginalScoredGames, 2); assert.equal(result.followupScoredGames, 2);
  assert.equal(result.retainedScoredGames, 4); assert.equal(result.groups.length, 23); assert.equal(result.comparisons.length, 5);
  const ferz = result.comparisons.find(row => row.candidate.grant.movement === 'FimfnD');
  assert.equal(ferz.baseline.grant.movement, 'F'); assert.equal(ferz.baseline.availableScore, 0.5);
  assert.equal(ferz.candidate.availableScore, 0.5); assert.equal(ferz.candidate.score, null);
  assert.equal(ferz.candidate.coverage.represented, 1); assert.equal(ferz.candidate.coverage.total, 20);
  assert.match(comparison.renderReport(result), /2 original scored games reused/);
  assert.match(comparison.renderReport(result), /future cost-seven test is separate/);
});

test('changed engine, budget, board priors, opponent homes or baseline identity cannot become a matched comparison', () => {
  const changed = mutate => {
    const value = { ...readFollowup, source: structuredClone(readFollowup.source), plan: structuredClone(readFollowup.plan) };
    mutate(value); assert.throws(() => comparison.compareSources(readOriginal, value));
  };
  changed(row => { row.source.engineSha256 = 'b'.repeat(64); });
  changed(row => { row.plan.parent.hash = 'b'.repeat(64); });
  changed(row => { row.plan.settings.nodes = 20000; });
  changed(row => { row.plan.roster.bodies[0].prior.mg++; });
  changed(row => { row.plan.groups[0].comparisons[0].boardArmy.upgrades = {}; });
  changed(row => { row.plan.groups[0].grant.baselineId = 'different'; });
});

test('active source locks and nested output folders are refused without modifying source files', async () => {
  const before = fs.readFileSync(path.join(original.root, 'games.jsonl'));
  const lock = path.join(original.root, '.gated-grants.lock'); fs.writeFileSync(lock, '{}');
  try { await assert.rejects(comparison.readSource(original.root, 'parent'), /Stop source workers/); }
  finally { fs.unlinkSync(lock); }
  await assert.rejects(comparison.createArchive({ parent: original.root, followup: followup.root, out: path.join(original.root, 'copy') }), /outside both/);
  assert.deepEqual(fs.readFileSync(path.join(original.root, 'games.jsonl')), before);
  assert.equal(fs.existsSync(path.join(original.root, 'copy')), false);
  const changedOutput = path.join(directory, 'changed-output'); fs.mkdirSync(changedOutput);
  await assert.rejects(comparison.createArchive({ parent: original.root, followup: followup.root, out: changedOutput }, {
    async load(root, role) {
      fs.writeFileSync(path.join(changedOutput, 'keep.txt'), 'Unrelated user file.');
      return role === 'parent' ? readOriginal : readFollowup;
    },
  }), /empty comparison output/);
  assert.equal(fs.readFileSync(path.join(changedOutput, 'keep.txt'), 'utf8'), 'Unrelated user file.');
});

test('a portable archive preserves histories and private runtimes and detects later evidence or foreign-file changes', async t => {
  const out = path.join(directory, 'comparison');
  await comparison.createArchive({ parent: original.root, followup: followup.root, out });
  const originalReport = fs.readFileSync(path.join(out, 'comparison.md'));
  assert.deepEqual(fs.readFileSync(path.join(out, 'parent/games.jsonl')), fs.readFileSync(path.join(original.root, 'games.jsonl')));
  assert.ok(fs.existsSync(path.join(out, 'parent', original.owner.directory, '.research-overlay.json')));
  assert.ok(fs.existsSync(path.join(out, 'followup', followup.owner.directory, '.research-overlay.json')));
  fs.renameSync(original.root, original.root + '-moved'); fs.renameSync(followup.root, followup.root + '-moved');
  const regenerated = await comparison.reportArchive(out);
  assert.equal(regenerated.report.retainedScoredGames, 4);
  assert.deepEqual(fs.readFileSync(path.join(out, 'comparison.md')), originalReport);
  const journal = path.join(out, 'parent/games.jsonl'), bytes = fs.readFileSync(journal);
  fs.appendFileSync(journal, ' ');
  await assert.rejects(comparison.reportArchive(out), /evidence changed/); fs.writeFileSync(journal, bytes);
  fs.writeFileSync(path.join(out, 'foreign.txt'), 'foreign');
  await assert.rejects(comparison.reportArchive(out), /Foreign comparison file/); fs.unlinkSync(path.join(out, 'foreign.txt'));
  const link = path.join(out, 'comparison.json'); fs.unlinkSync(link);
  try { fs.symlinkSync(path.join(out, 'comparison.md'), link); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.diagnostic('Symlink creation is unavailable; checksum and foreign-file checks still passed.'); return; }
    throw error;
  }
  await assert.rejects(comparison.reportArchive(out), /symbolic links|linked/); fs.unlinkSync(link);
});
