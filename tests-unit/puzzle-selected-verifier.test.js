'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const command = require('../scripts/selected-puzzle-verifier');
const miner = require('../scripts/puzzles/mining');
const { validateCachedImplementation } = require('../scripts/puzzles/study-inputs');
const ROOT = path.resolve(__dirname, '..');
const legacy = [...miner.ANALYSIS_FILES];
const owner = files => ({ schemaVersion: 1, identity: { format: 'levelup-puzzle-mining-v2', analysis: files.map(file => ({ file,
  sha256: command.sha(fs.readFileSync(path.join(ROOT, file))) })),
  privateRules: [require.resolve('ffish-es6'), path.join(path.dirname(require.resolve('ffish-es6')), 'ffish.wasm')]
    .map(file => ({ file: path.relative(ROOT, file).split(path.sep).join('/'), sha256: command.sha(fs.readFileSync(file)) })) } });
function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-selected-proof-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root;
}

test('help and validation never load data or alter original implementation lists', async () => {
  const before = new Map(legacy.map(file => [file, command.sha(fs.readFileSync(path.join(ROOT, file)))])), logs = [];
  await command.main(['mine', '--help'], { log: value => logs.push(value), load() { assert.fail('help loaded source'); } });
  assert.match(logs[0], /Material\nproofs keep their original verifier/);
  assert.match(logs[0], /positive --proof-ms/);
  await assert.rejects(command.main(['mine', '--run', 'source', '--out', 'new', '--proof-ms', '0']), /must be 1/);
  await assert.rejects(command.main(['study', '--run', 'source', '--baseline', 'baseline', '--resume', 'out', '--proof-ms', '0']), /Resume retains/);
  assert.deepEqual(miner.ANALYSIS_FILES, legacy);
  for (const [file, hash] of before) assert.equal(command.sha(fs.readFileSync(path.join(ROOT, file))), hash, file);
});

test('selected main and ordinary mate proofs use the new verifier; material and limits retain their meaning', async () => {
  const mainMate = [], mainMaterial = [], classified = [];
  const mateProof = async value => { mainMate.push(value); return { status: 'unproven', reason: 'proof-node-limit' }; };
  const materialProof = async value => { mainMaterial.push(value); return { status: 'no-material-win' }; };
  const proofs = command.selectedProofs({ mateProof, materialProof, classify: async options => {
    classified.push(options);
    return options.proveGoal ? options.proveGoal(options) : { classification: 'unknown', reason: 'unchanged-material-classifier' };
  } });
  assert.equal(proofs.mateProof, mateProof); assert.equal(proofs.materialProof, materialProof);
  const mate = { puzzle: { goal: { type: 'mate' } }, nodeLimit: 1 }, material = { puzzle: { goal: { type: 'material' } } };
  const limited = await proofs.classify(mate);
  assert.deepEqual(limited, { status: 'unproven', reason: 'proof-node-limit' });
  assert.equal(classified[0].proveGoal, mateProof); assert.equal(mainMate.length, 1);
  assert.equal(mate.proveGoal, undefined);
  await proofs.classify(material); assert.equal(classified[1], material); assert.equal(classified[1].proveGoal, undefined);
  await proofs.materialProof(material); assert.deepEqual(mainMaterial, [material]);
});

test('only original and selected v2 baseline file schemas are accepted and original hash validation is retained', async () => {
  const baseline = { verify() {} };
  for (const files of [command.LEGACY_FILES, command.SELECTED_FILES]) {
    const saved = owner(files);
    assert.equal(await command.loadSelectedBaseline({ directory: 'baseline' }, { readOwner: () => saved,
      loadBaseline: async () => { validateCachedImplementation(saved.identity); return baseline; } }), baseline);
    assert.deepEqual(miner.ANALYSIS_FILES, legacy);
  }
  for (const files of [[...command.SELECTED_FILES, 'untrusted.js'], command.LEGACY_FILES.slice(1),
    [...command.LEGACY_FILES, command.EXTRA_FILES[0]], [...command.LEGACY_FILES, command.LEGACY_FILES[0]]]) {
    assert.throws(() => command.baselineAnalysisFiles({ identity: { format: 'levelup-puzzle-mining-v2', analysis: files.map(file => ({ file })) } }), /unsupported|v2/);
  }
  const changed = owner(command.SELECTED_FILES); changed.identity.analysis.at(-1).sha256 = 'f'.repeat(64);
  await assert.rejects(command.loadSelectedBaseline({ directory: 'baseline' }, { readOwner: () => changed,
    loadBaseline: async () => { validateCachedImplementation(changed.identity); assert.fail('changed verifier accepted'); } }), /matching baseline/);
  assert.deepEqual(miner.ANALYSIS_FILES, legacy);
  assert.throws(() => validateCachedImplementation(owner(command.SELECTED_FILES).identity), /matching baseline/);
});

test('baseline ownership is read-only and rejects altered checksums before loading cached data', t => {
  const root = temporary(t), file = path.join(root, 'mining.json'), body = owner(command.LEGACY_FILES);
  const saved = { ...body, hash: command.sha(body) }; fs.writeFileSync(file, JSON.stringify(saved));
  assert.deepEqual(command.readBaselineOwner(root), saved);
  const before = fs.readFileSync(file); saved.identity.analysis[0].sha256 = 'a'.repeat(64); fs.writeFileSync(file, JSON.stringify(saved));
  assert.throws(() => command.readBaselineOwner(root), /ownership changed/);
  assert.notDeepEqual(fs.readFileSync(file), before);
});

test('command wrappers bind both new files, reject simultaneous invocations and always restore the legacy list', async () => {
  const signals = new EventEmitter(), saved = owner(command.LEGACY_FILES), proofs = command.selectedProofs(); let verified = 0;
  const dependencies = { load: () => ({ root: 'source' }), native: {}, log() {}, signals, enginePath: process.execPath,
    readOwner: () => saved, loadBaseline: async () => ({ verify() { verified++; }, roots: [] }) };
  await command.main(['study', '--run', 'source', '--baseline', 'baseline', '--out', 'new', '--proof-ms', '0'], {
    ...dependencies, study: async request => {
      assert.deepEqual(miner.ANALYSIS_FILES, command.SELECTED_FILES);
      assert.equal(request.mateProof, proofs.mateProof); assert.equal(request.materialProof, proofs.materialProof);
      assert.equal(request.settings.proofMs, 0); await request.baselineLoader(); assert.equal(verified, 1);
      await assert.rejects(command.main(['study', '--run', 'source', '--baseline', 'baseline', '--out', 'other'], dependencies), /one selected-verifier/);
    },
  });
  assert.deepEqual(miner.ANALYSIS_FILES, legacy); assert.equal(signals.listenerCount('SIGINT'), 0);
  await assert.rejects(command.main(['mine', '--run', 'source', '--out', 'new', '--engine', process.execPath], {
    ...dependencies, mine: async request => {
      assert.deepEqual(miner.ANALYSIS_FILES, command.SELECTED_FILES); assert.equal(request.mateProof, proofs.mateProof);
      throw new Error('fixture stop');
    },
  }), /fixture stop/);
  assert.deepEqual(miner.ANALYSIS_FILES, legacy);
});

test('actual miner and study retain selected fingerprints and resume; legacy commands refuse selected ownership', async t => {
  const root = temporary(t), sourceRoot = path.join(root, 'source'), out = path.join(root, 'mined'), studied = path.join(root, 'studied');
  fs.mkdirSync(sourceRoot); const sourceFile = path.join(sourceRoot, 'fixture.txt'); fs.writeFileSync(sourceFile, 'Synthetic legal mate; not balance evidence.');
  const designs = require('../src/design-options'), library = designs.PLAYABLE_LIBRARIES.find(row => row.id === 'v19-level3-expanded');
  const profile = designs.getPlayableProfile(library.variant), rules = await require('../dist/balance-rules.cjs').createMatchRules({ profile });
  const type = profile.registry.allocations.find(row => row.id === 'rook.purple@10').letter.toUpperCase();
  const board = rules.createBoard(`6k1/${type}7/5K2/8/8/8/8/8 b - - 0 1`);
  let startFen, finalFen;
  try { startFen = board.fen(); assert.ok(board.push('g8h8')); assert.ok(board.push('a7g7')); finalFen = board.fen(); }
  finally { board.dispose(); }
  const source = { root: sourceRoot, manifest: { runId: 'selected-proof-fixture', format: 'synthetic-fixture' }, state: { targetOpenings: 1 },
    files: [{ file: sourceFile, sha256: command.sha(fs.readFileSync(sourceFile)) }], contexts: [{ key: 'fixture', profile,
      rulesFactory: async () => rules, identity: { runId: 'selected-proof-fixture', stageKey: 'fixture-stage', engineSha256: 'a'.repeat(64) },
      records: [{ id: 'synthetic-vanguard-finish', attempt: 1, status: 'completed', result: '1-0', reason: 'checkmate', startFen, finalFen,
        moves: ['g8h8', 'a7g7'], openingMoves: [], openingId: 'fixture-start' }] }],
    verify() { assert.equal(command.sha(fs.readFileSync(sourceFile)), this.files[0].sha256); } };
  let searches = 0;
  class Engine {
    async start() {} async close() {}
    async perft({ fen }) { const probe = rules.createBoard(fen); try { return probe.moves(); } finally { probe.dispose(); } }
    async search() { searches++; return { move: 'a7g7', scoreInfo: { score: { type: 'mate', value: 1 }, pv: ['a7g7'] } }; }
  }
  const native = require('../dist/rules-node.cjs'), dependencies = { load: () => source, native, log() {},
    mine: request => miner.mine({ ...request, Engine }), study: request => require('../scripts/puzzles/study').study({ ...request, Engine }) };
  const mineArgs = ['mine', '--run', sourceRoot, '--engine', process.execPath];
  const mined = await command.main([...mineArgs, '--out', out, '--min-moves', '1', '--max-moves', '1', '--variant-share', '0', '--max-positions', '1'], dependencies);
  assert.equal(mined.rows.length, 1); assert.equal(mined.rows[0].status, 'verified'); assert.equal(searches, 1);
  assert.equal(mined.rows[0].puzzle.provenance.proof.method, 'bounded-and-or-existence-and-uniqueness-v1');
  const ownership = JSON.parse(fs.readFileSync(path.join(out, 'mining.json')));
  assert.deepEqual(ownership.identity.analysis.map(row => row.file), command.SELECTED_FILES);
  for (const file of command.EXTRA_FILES) assert.equal(ownership.identity.analysis.find(row => row.file === file).sha256, command.sha(fs.readFileSync(path.join(ROOT, file))));
  await command.main([...mineArgs, '--resume', out], dependencies); assert.equal(searches, 1);
  await assert.rejects(require('../scripts/mine-puzzles').main(mineArgs.slice(1).concat(['--resume', out]), dependencies), /source, engine, code or ownership changed/);
  const studyArgs = ['study', '--run', sourceRoot, '--engine', process.execPath, '--baseline', out];
  const result = await command.main([...studyArgs, '--out', studied, '--proof-ms', '0'], dependencies);
  assert.equal(result.rows[0].status, 'verified'); assert.equal(result.rows[0].search.cached, true); assert.equal(searches, 1);
  await command.main([...studyArgs, '--resume', studied], dependencies); assert.equal(searches, 1);
  await assert.rejects(require('../scripts/study-puzzles').main(studyArgs.slice(1).concat(['--resume', studied]), dependencies), /matching baseline/);
  // An original baseline remains usable by the selected study, while the
  // original miner can still resume that baseline after the temporary schema
  // switch. No source, old owner or old screening result is rewritten.
  const legacyOut = path.join(root, 'legacy-mined'), legacyStudy = path.join(root, 'legacy-follow-up');
  const originalMining = require('../scripts/mine-puzzles');
  const old = await originalMining.main([...mineArgs.slice(1), '--out', legacyOut, '--min-moves', '1', '--max-moves', '1',
    '--variant-share', '0', '--max-positions', '1'], dependencies);
  assert.equal(old.rows[0].status, 'verified'); assert.equal(old.rows[0].puzzle.provenance.proof.method, 'exhaustive-bounded-mate');
  assert.equal(searches, 2);
  const legacyFiles = ['mining.json', 'candidates.jsonl', 'sampling.jsonl'].map(file => [file, fs.readFileSync(path.join(legacyOut, file))]);
  assert.deepEqual(JSON.parse(legacyFiles[0][1]).identity.analysis.map(row => row.file), legacy);
  const oldBaselineArgs = ['study', '--run', sourceRoot, '--engine', process.execPath, '--baseline', legacyOut];
  const fromOld = await command.main([...oldBaselineArgs, '--out', legacyStudy, '--proof-ms', '0'], dependencies);
  assert.equal(fromOld.rows[0].search.cached, true); assert.equal(fromOld.rows[0].status, 'verified');
  assert.equal(fromOld.rows[0].puzzle.provenance.proof.method, 'bounded-and-or-existence-and-uniqueness-v1');
  await originalMining.main(mineArgs.slice(1).concat(['--resume', legacyOut]), dependencies);
  assert.equal(searches, 2);
  for (const [file, bytes] of legacyFiles) assert.deepEqual(fs.readFileSync(path.join(legacyOut, file)), bytes);
  const ownerFile = path.join(out, 'mining.json'), altered = JSON.parse(fs.readFileSync(ownerFile)), { hash, ...body } = altered;
  body.identity.analysis.at(-1).sha256 = '0'.repeat(64); fs.writeFileSync(ownerFile, JSON.stringify({ ...body, hash: command.sha(body) }));
  await assert.rejects(command.main([...studyArgs, '--out', path.join(root, 'changed')], dependencies), /matching baseline/);
  assert.deepEqual(miner.ANALYSIS_FILES, legacy);
});
