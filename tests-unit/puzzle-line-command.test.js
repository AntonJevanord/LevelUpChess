'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const command = require('../scripts/line-puzzle-verifier');
const strict = require('../scripts/selected-puzzle-verifier');
const miner = require('../scripts/puzzles/mining');
const inputs = require('../scripts/puzzles/study-inputs');
const ROOT = path.resolve(__dirname, '..');
const LEGACY = [...miner.ANALYSIS_FILES];
const sha = strict.sha;
function temporary(t) { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-line-command-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; }
function savedOwner(files) {
  return { schemaVersion: 1, identity: { format: 'levelup-puzzle-mining-v2',
    analysis: files.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
    privateRules: [require.resolve('ffish-es6'), path.join(path.dirname(require.resolve('ffish-es6')), 'ffish.wasm')]
      .map(file => ({ file: path.relative(ROOT, file).split(path.sep).join('/'), sha256: sha(fs.readFileSync(file)) })) } };
}

test('line help and unchanged CLI parsers preserve strict implementations and all proof limits', async () => {
  const before = new Map(strict.SELECTED_FILES.map(file => [file, sha(fs.readFileSync(path.join(ROOT, file)))])), logs = [];
  await command.main(['study', '--help'], { log: value => logs.push(value), load() { assert.fail('help loaded source'); } });
  assert.match(logs[0], /alternative winning solver moves may exist/);
  assert.match(logs[0], /Material proofs and material relevance/);
  await assert.rejects(command.main(['mine', '--run', 'source', '--out', 'new', '--proof-ms', '0']), /must be 1/);
  await assert.rejects(command.main(['study', '--run', 'source', '--baseline', 'baseline', '--resume', 'run', '--pv']), /Resume retains/);
  assert.deepEqual(miner.ANALYSIS_FILES, LEGACY);
  for (const [file, hash] of before) assert.equal(sha(fs.readFileSync(path.join(ROOT, file))), hash, file);
});

test('main mate and mate relevance share the line verifier, material is unchanged, and metadata is validated', async () => {
  const calls = [], validated = [], cap = { status: 'unproven', reason: 'proof-node-limit' };
  const mateProof = async options => { calls.push(options); return cap; };
  const materialProof = require('../scripts/puzzles/material-proof').proveMaterial;
  const hooks = command.lineProofs({ mateProof, materialProof,
    classify: options => options.proveGoal ? options.proveGoal(options) : { classification: 'unknown', materialOptions: options },
    validate: pack => pack, validatePlayedLine: puzzle => validated.push(puzzle) });
  assert.equal(hooks.mateProof, mateProof); assert.equal(hooks.materialProof, materialProof);
  const mate = { puzzle: { goal: { type: 'mate' } }, nodeLimit: 1 };
  assert.equal(await hooks.classify(mate), cap); assert.equal(calls.length, 1); assert.equal(calls[0].proveGoal, mateProof);
  assert.equal(mate.proveGoal, undefined);
  const material = { puzzle: { goal: { type: 'material' } } };
  assert.equal((await hooks.classify(material)).materialOptions, material); assert.equal(material.proveGoal, undefined);
  const pack = { puzzles: [mate.puzzle, material.puzzle] }; assert.equal(hooks.validate(pack), pack); assert.deepEqual(validated, pack.puzzles);
  const failing = command.lineProofs({ mateProof, classify() {}, validate: value => value,
    validatePlayedLine() { throw new Error('invalid display metadata'); } });
  assert.throws(() => failing.validate(pack), /invalid display metadata/);
});

test('baseline schemas are exactly legacy18, strict20 or line23, and all hashes and WASM receipts are checked', async () => {
  for (const files of [command.LEGACY_FILES, command.STRICT_FILES, command.LINE_FILES]) {
    const owner = savedOwner(files);
    const loaded = await command.loadLineBaseline({ directory: 'baseline' }, { readOwner: () => owner,
      loadBaseline: () => { assert.deepEqual(miner.ANALYSIS_FILES, files); inputs.validateCachedImplementation(owner.identity); return owner; } });
    assert.equal(loaded, owner); assert.deepEqual(miner.ANALYSIS_FILES, LEGACY);
  }
  assert.equal(command.LINE_FILES.length, 23);
  for (const names of [command.LINE_FILES.slice(0, -1), [...command.LINE_FILES, 'untrusted.js'], [...command.LINE_FILES, command.LINE_FILES[0]]]) {
    assert.throws(() => command.baselineAnalysisFiles({ identity: { format: 'levelup-puzzle-mining-v2', analysis: names.map(file => ({ file })) } }), /unsupported|v2/);
  }
  assert.throws(() => strict.baselineAnalysisFiles(savedOwner(command.LINE_FILES)), /unsupported verifier receipt/);
  const changed = savedOwner(command.LINE_FILES); changed.identity.analysis.at(-1).sha256 = 'f'.repeat(64);
  await assert.rejects(command.loadLineBaseline({ directory: 'baseline' }, { readOwner: () => changed,
    loadBaseline: () => inputs.validateCachedImplementation(changed.identity) }), /matching baseline/);
  assert.deepEqual(miner.ANALYSIS_FILES, LEGACY);
});

test('adapter errors and nested invocation release controls and restore the original mutable analysis array', async () => {
  const signals = new EventEmitter(), owner = savedOwner(command.LEGACY_FILES);
  const dependencies = { load: () => ({ root: 'source' }), native: {}, signals, log() {}, enginePath: process.execPath,
    readOwner: () => owner, loadBaseline: () => ({ verify() {} }) };
  await assert.rejects(command.main(['study', '--run', 'source', '--baseline', 'baseline', '--out', 'new', '--proof-ms', '0'], {
    ...dependencies, study: async request => {
      assert.deepEqual(miner.ANALYSIS_FILES, command.LINE_FILES); assert.equal(request.settings.proofMs, 0);
      assert.equal(request.mateProof, require('../scripts/puzzles/mate-proof-line').proveMateLine);
      await assert.rejects(command.main(['study', '--run', 'source', '--baseline', 'baseline', '--out', 'nested'], dependencies), /one line-policy command/);
      throw new Error('fixture stop');
    },
  }), /fixture stop/);
  assert.deepEqual(miner.ANALYSIS_FILES, LEGACY); assert.equal(signals.listenerCount('SIGINT'), 0); assert.equal(signals.listenerCount('SIGTERM'), 0);
});

test('actual legacy and strict baselines feed line studies; own line outputs resume and older policies reject them', async t => {
  const root = temporary(t), sourceRoot = path.join(root, 'source'); fs.mkdirSync(sourceRoot);
  const sourceFile = path.join(sourceRoot, 'fixture.txt'); fs.writeFileSync(sourceFile, 'Synthetic legal mate for policy-ownership validation, not balance evidence.');
  const designs = require('../src/design-options'), library = designs.PLAYABLE_LIBRARIES.find(row => row.id === 'v19-level3-expanded');
  const profile = designs.getPlayableProfile(library.variant), rules = await require('../dist/balance-rules.cjs').createMatchRules({ profile });
  const type = profile.registry.allocations.find(row => row.id === 'rook.purple@10').letter.toUpperCase();
  const board = rules.createBoard(`6k1/${type}7/5K2/8/8/8/8/8 b - - 0 1`); let startFen, finalFen;
  try { startFen = board.fen(); assert.ok(board.push('g8h8')); assert.ok(board.push('a7g7')); finalFen = board.fen(); } finally { board.dispose(); }
  const source = { root: sourceRoot, manifest: { runId: 'line-policy-fixture', format: 'synthetic-fixture' }, state: { targetOpenings: 1 },
    files: [{ file: sourceFile, sha256: sha(fs.readFileSync(sourceFile)) }], contexts: [{ key: 'fixture', profile,
      rulesFactory: async () => rules, identity: { runId: 'line-policy-fixture', stageKey: 'fixture-stage', engineSha256: 'a'.repeat(64) },
      records: [{ id: 'synthetic-vanguard-finish', attempt: 1, status: 'completed', result: '1-0', reason: 'checkmate', startFen, finalFen,
        moves: ['g8h8', 'a7g7'], openingMoves: [], openingId: 'fixture-start' }] }],
    verify() { assert.equal(sha(fs.readFileSync(sourceFile)), this.files[0].sha256); } };
  let searches = 0;
  class Engine { async start() {} async close() {}
    async perft({ fen }) { const probe = rules.createBoard(fen); try { return probe.moves(); } finally { probe.dispose(); } }
    async search() { searches++; return { move: 'a7g7', scoreInfo: { score: { type: 'mate', value: 1 }, pv: ['a7g7'] } }; } }
  const dependencies = { load: () => source, native: require('../dist/rules-node.cjs'), log() {},
    mine: request => miner.mine({ ...request, Engine }), study: request => require('../scripts/puzzles/study').study({ ...request, Engine }) };
  const originalArgs = ['--run', sourceRoot, '--engine', process.execPath], limits = ['--min-moves', '1', '--max-moves', '1', '--variant-share', '100', '--max-positions', '1'];
  const legacyOut = path.join(root, 'legacy'), strictOut = path.join(root, 'strict'), lineOut = path.join(root, 'line');
  await require('../scripts/mine-puzzles').main([...originalArgs, '--out', legacyOut, ...limits], dependencies);
  await strict.main(['mine', ...originalArgs, '--out', strictOut, ...limits], dependencies);
  const first = await command.main(['mine', ...originalArgs, '--out', lineOut, ...limits], dependencies);
  assert.equal(first.pack.puzzles.length, 1, JSON.stringify(first.rows));
  const proof = first.pack.puzzles[0].provenance.proof;
  assert.equal(proof.method, 'bounded-mate-unique-played-line-v1'); assert.equal(proof.uniquenessPolicy, 'unique-played-line-v1');
  assert.deepEqual(proof.displayLine, ['a7g7']); assert.equal(proof.allLegalDefenses, true); assert.equal(searches, 3);
  assert.deepEqual(require('../src/puzzle-played-line').validatePlayedLine(first.pack.puzzles[0]), ['a7g7']);
  const ownership = JSON.parse(fs.readFileSync(path.join(lineOut, 'mining.json')));
  assert.deepEqual(ownership.identity.analysis.map(row => row.file), command.LINE_FILES);
  for (const file of command.EXTRA_FILES) assert.equal(ownership.identity.analysis.find(row => row.file === file).sha256, sha(fs.readFileSync(path.join(ROOT, file))));
  await command.main(['mine', ...originalArgs, '--resume', lineOut], dependencies); assert.equal(searches, 3);
  await assert.rejects(require('../scripts/mine-puzzles').main([...originalArgs, '--resume', lineOut], dependencies), /source, engine, code or ownership changed/);
  await assert.rejects(strict.main(['mine', ...originalArgs, '--resume', lineOut], dependencies), /source, engine, code or ownership changed/);
  const legacyBytes = ['mining.json', 'candidates.jsonl', 'sampling.jsonl'].map(file => [file, fs.readFileSync(path.join(legacyOut, file))]);
  for (const [name, baseline] of [['legacy', legacyOut], ['strict', strictOut], ['line', lineOut]]) {
    const studyOut = path.join(root, `${name}-study`), args = ['study', ...originalArgs, '--baseline', baseline];
    const result = await command.main([...args, '--out', studyOut, '--proof-ms', '0'], dependencies);
    assert.equal(result.rows[0].search.cached, true); assert.equal(result.rows[0].status, 'verified');
    assert.equal(result.rows[0].puzzle.provenance.proof.uniquenessPolicy, 'unique-played-line-v1');
    await command.main([...args, '--resume', studyOut], dependencies); assert.equal(searches, 3);
    await assert.rejects(require('../scripts/study-puzzles').main([...originalArgs, '--baseline', baseline, '--resume', studyOut], dependencies), /baseline|ownership changed/);
    await assert.rejects(strict.main(['study', ...originalArgs, '--baseline', baseline, '--resume', studyOut], dependencies), /baseline|ownership changed/);
  }
  await require('../scripts/mine-puzzles').main([...originalArgs, '--resume', legacyOut], dependencies); assert.equal(searches, 3);
  for (const [file, bytes] of legacyBytes) assert.deepEqual(fs.readFileSync(path.join(legacyOut, file)), bytes);
  assert.deepEqual(miner.ANALYSIS_FILES, LEGACY);
});
