'use strict';

// Authored journal/preflight fixtures only. No engine or scored game starts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const roster = require('../src/release-roster-v19');
const reportApi = require('../scripts/balance/v19-release-report');
const command = require('../scripts/v19-release-filter');
const { ensureResearchOverlay } = require('../scripts/balance/research-overlay');
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
let temporary, source, originalJournal, selectedJournal, sourceBytes;
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value) + '\n'); };
function inventory(profile, values) {
  const pieces = {};
  for (const allocation of profile.registry.allocations) for (const letter of [allocation.letter, allocation.letter.toUpperCase()]) {
    pieces[letter] = Object.fromEntries(['rawMg','captureMg','evalMg','rawEg','captureEg','evalEg']
      .map(field => [field, values[allocation.id][field.endsWith('Mg') ? 'mg' : 'eg']]));
  }
  return { version: 1, pieces };
}
function snapshot(root) {
  const result = {};
  function walk(relative = '') {
    for (const name of fs.readdirSync(path.join(root, relative))) {
      const file = relative ? `${relative}/${name}` : name;
      if (fs.statSync(path.join(root, file)).isDirectory()) walk(file);
      else result[file] = sha(fs.readFileSync(path.join(root, file)));
    }
  }
  walk(); return result;
}
test.before(async () => {
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-release-filter-test-'));
  source = path.join(temporary, 'parent'); fs.mkdirSync(source);
  const cross = require('../scripts/v19-cross-level');
  const overlay = ensureResearchOverlay({ root: path.resolve(__dirname, '..'), ...cross.OVERLAY, cacheDirectory: path.join(source, 'runtime') });
  const owned = file => require(path.join(overlay.directory, file));
  const archived = require(overlay.entry), plan = owned('scripts/balance/v19-cross-level-plan-002');
  const identity = { engineSha256: 'a'.repeat(64), rulesBundleSha256: 'b'.repeat(64), runnerSources: [], runnerSha256: sha([]) };
  write(path.join(source, cross.OWNER), { schemaVersion: 1, format: 'levelup-v19-cross-level-runtime-owner', study: 'cross-level',
    runtimeName: cross.OVERLAY.name, directory: path.relative(source, overlay.directory).split(path.sep).join('/'),
    jobs: 1, initialOpenings: 8, manifestSha256: overlay.manifestSha256 });
  await assert.rejects(archived.runStudy(['--out', source, '--jobs', '1'], { enginePath: 'not-executed', identity: () => identity,
    overlaySha256: overlay.manifestSha256, log() {}, verifyOverlay() {},
    check: async () => { throw new Error('intentional no-game fixture stop'); }, run() { assert.fail('no games'); } }), /intentional no-game/);
  const group = plan.groups().find(row => row.l1.id === 'pawn.blue@5' && row.l2.id === 'pawn.rank-current@1');
  const descriptor = plan.getStageDescriptors(0).find(row => row.groupId === group.id && row.placement === 0);
  const declaration = plan.getStageDeclaration(descriptor.id), directory = path.join(source, descriptor.directory);
  const registry = owned('scripts/balance/design-registry').createDesignRegistry(declaration.config);
  const profile = owned('scripts/balance/design-profile').compileDesignProfile(registry, declaration.config.evaluation);
  const schedule = owned('scripts/balance/plan').makeSchedule(declaration.config);
  const manifest = { schemaVersion: 1, runId: 'synthetic-release-stage', ...identity, config: declaration.config, schedule,
    configHash: sha({ config: declaration.config, schedule }),
    rulesHash: sha({ bundleHash: identity.rulesBundleSha256, runnerSha256: identity.runnerSha256, profiles: [{ variant: profile.variant, config: profile.config }] }),
    designRegistry: registry, designProfile: { variant: profile.variant, config: profile.config, hash: profile.hash, registryHash: registry.hash },
    rulesProfiles: [{ variant: profile.variant, whiteKing: 0, blackKing: 0, configSha256: sha(profile.config), file: `rules/${profile.variant}.ini`,
      royalMode: 'king', evaluationCaveat: null, profileHash: profile.hash, registryHash: registry.hash }], parallel: { jobs: 1 } };
  write(path.join(directory, 'run.json'), manifest); write(path.join(directory, manifest.rulesProfiles[0].file), profile.config);
  const official = owned('scripts/balance/official-references').getOfficialReferences();
  const validation = { native: true, engineSha256: identity.engineSha256, configSha256: sha(declaration.config), profileHash: profile.hash,
    registryHash: registry.hash, games: descriptor.games, validatedOpenings: descriptor.games,
    bracketValueReceipt: declaration.metadata.evaluationAudit, manualValues: inventory(profile, declaration.config.evaluation.pieceValues),
    referenceValueProfile: { variant: official.profile.variant, hash: official.profile.hash, registryHash: official.profile.registryHash },
    referenceValues: inventory(official.profile, Object.fromEntries(official.roster.map(row => [row.id, row.engineValue]))) };
  const proof = { schemaVersion: 1, format: 'levelup-v17-native-preflight', experiment: declaration.experiment,
    checkedAt: 'synthetic-fixture-not-native-evidence', configSha256: validation.configSha256, profileHash: profile.hash,
    registryHash: registry.hash, engineSha256: identity.engineSha256, validation };
  owned('scripts/version17-balance').validatePreflight(proof, declaration, { manifest });
  write(path.join(directory, 'v17-preflight.json'), proof);
  const opening = declaration.config.openings[0].id;
  const comparisons = ['pawn.purple@13', 'knight.level3-nad@1', 'knight.purple@3'].map(id => declaration.metadata.comparisons.find(row => row.designL3 === id).id);
  const records = schedule.filter(row => row.openingId === opening && comparisons.includes(row.comparisonId)).map(game => ({ ...game,
    attempt: 1, status: 'completed', result: game.aColor === 'w' ? '1-0' : '1/2-1/2', reason: 'synthetic-only',
    profileHash: profile.hash, registryHash: registry.hash, variant: profile.variant, registryReference: 'run.json#designRegistry',
    engine: declaration.config.engine, evaluation: declaration.config.evaluation, whiteStrength: { skill: 20 }, blackStrength: { skill: 20 },
    startFen: 'synthetic-start-history-retained', finalFen: 'synthetic-final-history-retained', moves: ['a2a3'], sans: ['a3'] }));
  const truncated = records.find(row => row.comparisonId === comparisons[1] && row.aColor === 'b');
  truncated.status = 'truncated'; truncated.result = '*'; truncated.reason = 'max-plies';
  const retried = records.find(row => row.comparisonId === comparisons[0] && row.aColor === 'w');
  const error = { ...retried, status: 'error', result: '*', reason: 'synthetic-retry' }; retried.attempt = 2;
  records.unshift(error);
  originalJournal = records.map(row => JSON.stringify(row) + '\r\n').join('');
  selectedJournal = records.filter(row => row.comparisonId !== comparisons[2]).map(row => JSON.stringify(row) + '\r\n').join('');
  write(path.join(directory, 'games.jsonl'), originalJournal + '{"tornTail":');
  sourceBytes = snapshot(source);
});
test.after(() => { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); });

test('proposed roster declares exactly 24 teams/120 cells and separates queen capacity from scores', () => {
  assert.equal(roster.BODIES.length, 15);
  const cells = reportApi.declaredCells(); assert.equal(cells.length, 125);
  assert.equal(cells.filter(row => row.available).length, 120);
  const absent = cells.filter(row => !row.available); assert.equal(absent.length, 5);
  assert.ok(absent.every(row => row.team === 'Duchess + Matriarch'));
});

test('raw copy retains full histories/attempts/context while rescoring only complete selected color pairs', () => {
  const output = path.join(temporary, 'filtered');
  const result = command.main(['--run', source, '--out', output], { log() {} });
  assert.equal(result.report.counts.cells, 120); assert.equal(result.report.scheduledGames, 1920);
  assert.deepEqual(result.report.progress, { journalLines: 5, copiedAttempts: 5, duplicateCopies: 0,
    completed: 3, truncated: 1, error: 0, aborted: 0, historicalErrors: 1, unpairedCompleted: 1 });
  assert.equal(result.report.overall.teams.games, 2); assert.equal(result.report.overall.teams.availableScore, 0.75);
  assert.equal(result.report.overall.teams.score, null);
  const owner = JSON.parse(fs.readFileSync(path.join(output, command.OWNER)));
  assert.equal(owner.contexts.length, 1); assert.equal(owner.contexts[0].sourceJournal.tornTailIgnored, true);
  const stage = path.join(output, owner.contexts[0].directory);
  assert.equal(fs.readFileSync(path.join(stage, 'games.jsonl'), 'utf8'), selectedJournal);
  const manifest = JSON.parse(fs.readFileSync(path.join(stage, 'source-run.json')));
  assert.equal(manifest.designRegistry.definitions.length, 13, 'original broad type mapping must not be recompiled');
  assert.equal(manifest.config.comparisons.length, 11, 'original schedule/context retained');
  assert.equal(fs.readFileSync(path.join(stage, 'rules', manifest.designProfile.variant + '.ini'), 'utf8'), manifest.designProfile.config);
  assert.deepEqual(snapshot(source), sourceBytes, 'source is byte-for-byte unchanged, including torn tail');
  const before = fs.readFileSync(path.join(output, command.OWNER));
  assert.equal(command.main(['--report', output], { log() {} }).report.overall.teams.availableScore, 0.75);
  assert.deepEqual(fs.readFileSync(path.join(output, command.OWNER)), before);
  assert.throws(() => command.main(['--run', source, '--out', output], { log() {} }), /new empty/);
  fs.appendFileSync(path.join(stage, 'games.jsonl'), '\n');
  assert.throws(() => command.main(['--report', output], { log() {} }), /evidence changed/);
});

test('active source locks and nested outputs are rejected before copying or modifying source', () => {
  const lock = path.join(source, '.v19-cross-level.lock'); write(lock, { pid: process.pid, token: 'synthetic-live' });
  assert.throws(() => command.main(['--run', source, '--out', path.join(temporary, 'locked-copy')], { log() {} }), /Stop source workers/);
  fs.unlinkSync(lock);
  assert.throws(() => command.main(['--run', source, '--out', path.join(source, 'filtered')], { log() {} }), /separate/);
  assert.deepEqual(snapshot(source), sourceBytes);
});

test('CSV previews recompute basket scores, preserve empty cells and never manufacture histories', () => {
  const cells = reportApi.declaredCells().map(row => ({ ...row, games: row.available ? 2 : 0, wins: row.available ? 1 : 0,
    draws: row.available ? 1 : 0, losses: 0, score: row.available ? 0.75 : null,
    whiteScore: row.available ? 1 : null, blackScore: row.available ? 0.5 : null, completePairs: row.available ? 1 : 0, openings: row.available ? 1 : 0 }));
  const input = path.join(temporary, 'cells.csv');
  write(input, reportApi.renderCsv(reportApi.reportFromCells(cells, { mode: 'csv-preview' })));
  const output = path.join(temporary, 'csv-preview'), result = command.main(['--cells', input, '--out', output], { log() {} });
  assert.equal(result.report.overall.teams.score, 0.75); assert.equal(result.report.overall.teams.games, 240);
  assert.equal(result.report.targetOpenings, null); assert.equal(result.report.progress, null);
  assert.match(fs.readFileSync(result.files.report, 'utf8'), /No games were copied/);
  assert.equal(fs.existsSync(path.join(output, 'stages')), false);
  assert.equal(command.main(['--report', output], { log() {} }).report.overall.teams.score, 0.75);
  assert.throws(() => reportApi.parseCsv(fs.readFileSync(input, 'utf8').replace(',0.75,', ',0.25,')), /disagree/);
});
