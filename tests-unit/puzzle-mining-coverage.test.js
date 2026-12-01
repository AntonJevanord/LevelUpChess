'use strict';

// Deterministic sampler and synthetic pipeline checks. No scored self-play or
// native engine searches are performed by these fixtures.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sources = require('../scripts/puzzles/mining-sources');
const mining = require('../scripts/puzzles/mining');
const { DEFAULTS } = require('../scripts/mine-puzzles');
const { PLAYABLE_LIBRARIES, getPlayableProfile } = require('../src/design-options');
const { createMatchRules } = require('../dist/balance-rules.cjs');
const { placementFromMap } = require('../src/profile-fen');
const sha = value => createHash('sha256').update(value).digest('hex');
const grouped = rows => [...rows].sort((a, b) => a.context.profile.hash.localeCompare(b.context.profile.hash) || a.id.localeCompare(b.id));
const budgets = rows => Object.fromEntries(rows.map(row => [row.id, row.positionsPerGame]));
const mockGame = (index, hash) => ({ id: index.toString(16).padStart(64, '0'), context: { profile: { hash } }, record: { id: `game-${index}` } });

test('the default global position budget reaches all 400 selected games across profile groups', () => {
  const games = grouped(Array.from({ length: 400 }, (_, index) => mockGame(index, index % 2 ? 'a-profile' : 'z-profile')));
  const before = JSON.stringify(games);
  const plan = sources.planMiningBudgets(games, { maxPositions: 1200, positionsPerGame: 12 });
  assert.equal(plan.length, 400);
  assert.ok(plan.every(game => game.positionsPerGame === 3));
  assert.equal(plan.reduce((sum, game) => sum + game.positionsPerGame, 0), 1200);
  assert.deepEqual(plan.map(game => game.context.profile.hash), games.map(game => game.context.profile.hash), 'budgeting preserves economical profile grouping');
  assert.equal(JSON.stringify(games), before, 'planning must not alter source descriptors');
  assert.deepEqual(budgets(plan), budgets(sources.planMiningBudgets([...games].reverse(), { maxPositions: 1200, positionsPerGame: 12 })));
});

test('small caps choose games by stable identity rather than taking the first profile, and per-game maxima remain caps', () => {
  const games = grouped([mockGame(0, 'z-profile'), mockGame(1, 'z-profile'), mockGame(2, 'a-profile'), mockGame(3, 'a-profile')]);
  const short = sources.planMiningBudgets(games, { maxPositions: 2, positionsPerGame: 12 });
  assert.deepEqual(short.map(game => game.id).sort(), games.map(game => game.id).sort().slice(0, 2));
  assert.ok(short.every(game => game.context.profile.hash === 'z-profile'));
  assert.deepEqual(budgets(short), budgets(sources.planMiningBudgets([...games].reverse(), { maxPositions: 2, positionsPerGame: 12 })));
  const remainder = sources.planMiningBudgets(games, { maxPositions: 7, positionsPerGame: 12 });
  assert.equal(remainder.reduce((sum, game) => sum + game.positionsPerGame, 0), 7);
  assert.ok(Math.max(...remainder.map(game => game.positionsPerGame)) - Math.min(...remainder.map(game => game.positionsPerGame)) <= 1);
  const oversized = sources.planMiningBudgets(games, { maxPositions: 1000, positionsPerGame: 2 });
  assert.equal(oversized.reduce((sum, game) => sum + game.positionsPerGame, 0), 8);
  assert.ok(oversized.every(game => game.positionsPerGame === 2));
});

let directory;
const rulesByVariant = new Map();
const contexts = [];
test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-mining-coverage-test-'));
  for (let tier = 1; tier <= 3; tier++) {
    const library = PLAYABLE_LIBRARIES.find(row => row.id === `v19-level${tier}-expanded`);
    const profile = getPlayableProfile(library.variant), rules = await createMatchRules({ profile });
    rulesByVariant.set(profile.variant, rules);
    const bishop = Object.values(profile.definitionsByLetter).find(row => row.family === 'bishop' && row.placement === 'replace');
    contexts.push({ key: `fixture-${tier}`, profile, rulesFactory: createMatchRules,
      identity: { runId: 'synthetic-coverage-run', stageKey: `tier-${tier}`, cohort: 'synthetic', engineSha256: 'a'.repeat(64) },
      records: [completed(rules, `synthetic-game-${tier}`, rules.startingFen({ upgrades: { c1: bishop.id } }, {}))] });
  }
});
test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
function completed(rules, id, initialFen) {
  const board = rules.createBoard(initialFen);
  const moves = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
  try {
    const startFen = board.fen();
    for (const move of moves) assert.ok(board.push(move), `${id}: ${move}`);
    assert.equal(board.outcome()?.reason, 'checkmate');
    return { id, attempt: 1, status: 'completed', ...board.outcome(), startFen, finalFen: board.fen(), moves, openingMoves: [], openingId: 'synthetic-prefix' };
  } finally { board.dispose(); }
}
function fixtureSource(selected = contexts) {
  const root = path.join(directory, 'source'); fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, 'fixture.txt');
  if (!fs.existsSync(file)) fs.writeFileSync(file, 'Synthetic mining coverage fixture, never balance evidence.');
  const digest = sha(fs.readFileSync(file));
  return { root, manifest: { runId: 'synthetic-coverage-run', format: 'synthetic-fixture', initialOpenings: 8 },
    files: [{ file, sha256: digest }], contexts: selected,
    verify() { assert.equal(sha(fs.readFileSync(file)), digest); } };
}
const settings = { ...DEFAULTS, goals: ['mate', 'material'], minMoves: 2, maxMoves: 3,
  maxGames: 3, maxPositions: 3, positionsPerGame: 12, maxPuzzles: 30, variantShare: 90 };

test('all proof rejections retain exact histories and goal-specific telemetry across a capped multi-profile run', async () => {
  let started = 0, closed = 0, mateCalls = 0, materialCalls = 0;
  class Screen {
    constructor(options) { this.rules = rulesByVariant.get(options.variant); this.variant = options.variant; }
    async start() { started++; }
    async close() { closed++; }
    async perft({ fen }) { const board = this.rules.createBoard(fen); try { return board.moves(); } finally { board.dispose(); } }
    async search({ fen, moves }) {
      const board = this.rules.createBoard(fen);
      try {
        for (const move of moves) assert.ok(board.push(move));
        if (this.variant !== contexts[2].profile.variant) {
          const legal = board.moves();
          return { move: legal[0], scoreInfo: { score: { type: 'mate', value: 3 }, pv: legal.slice(1, 2) } };
        }
        const capture = board.moves().find(move => board.san(move).includes('x'));
        assert.ok(capture, 'the synthetic material screen has a legal capture');
        return { move: capture, scoreInfo: { score: { type: 'cp', value: 500 }, pv: [capture] } };
      } finally { board.dispose(); }
    }
  }
  const out = path.join(directory, 'telemetry');
  const dependencies = { sources: [fixtureSource()], out, settings, enginePath: process.execPath,
    createGame() { assert.fail('No unresolved proof may reach puzzle import validation.'); }, Engine: Screen, log() {},
    mateProof: async () => ({ status: 'unproven', reason: ++mateCalls === 1 ? 'proof-time-limit' : 'proof-node-limit', nodes: 71, elapsedMs: 15000, solution: { shouldNotBeDuplicated: true } }),
    materialProof: async () => { materialCalls++; return { status: 'unproven', reason: 'unresolved-settling-or-core-branch', nodes: 29, elapsedMs: 35, solution: { shouldNotBeDuplicated: true } }; } };
  const result = await mining.mine(dependencies);
  assert.equal(result.rows.length, 3); assert.equal(mateCalls, 2); assert.equal(materialCalls, 1);
  assert.equal(new Set(result.rows.map(row => row.provenance.profileHash)).size, 3);
  assert.deepEqual(new Set(result.rows.map(row => row.proof.reason)), new Set(['proof-time-limit', 'proof-node-limit', 'unresolved-settling-or-core-branch']));
  assert.deepEqual(new Set(result.rows.map(row => row.proof.goal)), new Set(['mate', 'material']));
  for (const row of result.rows) {
    assert.equal(row.status, 'rejected'); assert.equal(row.reason, 'unproven');
    assert.equal(row.proof.status, 'unproven'); assert.ok(Number.isFinite(row.proof.nodes)); assert.ok(Number.isFinite(row.proof.elapsedMs));
    assert.equal(row.proof.solution, undefined, 'failed proof trees are not duplicated into diagnostic summaries');
    assert.equal(typeof row.search.move, 'string', 'the actual native best move survives independently of the PV hint');
    if (row.proof.goal === 'mate') assert.notEqual(row.search.move, row.search.pv[0]);
    assert.equal(row.provenance.runId, 'synthetic-coverage-run'); assert.equal(row.provenance.attempt, 1);
    assert.match(row.provenance.miningGameId, /^[a-f0-9]{64}$/);
    const rules = rulesByVariant.get(contexts.find(context => context.profile.hash === row.provenance.profileHash).profile.variant);
    const board = rules.createBoard(row.provenance.initialFen);
    try { for (const move of row.provenance.initialMoves) assert.ok(board.push(move)); assert.equal(board.fen(), row.provenance.fen); }
    finally { board.dispose(); }
  }
  assert.equal(started, 3); assert.equal(started, closed);
  const journal = fs.readFileSync(path.join(out, 'candidates.jsonl'));
  const resumed = await mining.mine({ ...dependencies, resume: true, mateProof: () => assert.fail('a completed decision must not be reproved'), materialProof: () => assert.fail('a completed decision must not be reproved') });
  assert.equal(resumed.rows.length, 3); assert.equal(started, 3);
  assert.deepEqual(fs.readFileSync(path.join(out, 'candidates.jsonl')), journal);
  const report = fs.readFileSync(path.join(out, 'mining-report.md'), 'utf8');
  for (const reason of ['proof-time-limit', 'proof-node-limit', 'unresolved-settling-or-core-branch']) assert.ok(report.includes(reason));
  for (const context of contexts) assert.ok(report.includes(context.profile.hash), 'each examined profile is visible in the report');
  assert.equal(result.pack.puzzles.length, 0, 'diagnostics never weaken the variant-specific quota');
});

test('positions with no remaining variant pieces never start the engine or proof work', async () => {
  const context = contexts[0], rules = rulesByVariant.get(context.profile.variant);
  const ordinary = { ...context, records: [completed(rules, 'all-ordinary-source', rules.startingFen({}, {}))] };
  const result = await mining.mine({ sources: [fixtureSource([ordinary])], out: path.join(directory, 'ordinary-only'),
    settings: { ...settings, maxGames: 1, maxPositions: 12 }, enginePath: process.execPath,
    createGame() { assert.fail('ordinary positions cannot produce imported puzzles'); },
    Engine: class { constructor() { assert.fail('variantless positions must be removed before native screening'); } },
    mateProof() { assert.fail('variantless positions must not be proved'); }, materialProof() { assert.fail('variantless positions must not be proved'); }, log() {} });
  assert.equal(result.rows.length, 0); assert.equal(result.pack.puzzles.length, 0);
  const report = fs.readFileSync(path.join(directory, 'ordinary-only', 'mining-report.md'), 'utf8');
  assert.match(report, /6 positions without any remaining variant piece were skipped/);
  assert.match(report, /across 1 legally replayed games; 1 of those games had no eligible position/);
});

test('a zero-eligible game keeps its skip coverage when a later game fills the pack and resume starts no work', async () => {
  const context = contexts[2], rules = rulesByVariant.get(context.profile.variant);
  const type = context.profile.registry.allocations.find(row => row.id === 'rook.purple@10').letter.toUpperCase();
  const board = rules.createBoard(`${placementFromMap(new Map(Object.entries({ f6: 'K', g8: 'k', a7: type })))} b - - 0 1`);
  let eligible;
  try {
    const startFen = board.fen(); assert.ok(board.push('g8h8')); assert.ok(board.push('a7g7'));
    eligible = { id: 'eligible-vanguard-finish', attempt: 1, status: 'completed', ...board.outcome(),
      startFen, finalFen: board.fen(), moves: ['g8h8', 'a7g7'], openingMoves: [], openingId: 'synthetic-prefix' };
  } finally { board.dispose(); }
  const ordinary = completed(rules, 'ordinary-first', rules.startingFen({}, {}));
  const key = record => sha(JSON.stringify([context.identity.runId, context.identity.stageKey, record.id, record.attempt]));
  for (let index = 0; key(ordinary) >= key(eligible); index++) ordinary.id = `ordinary-first-${index}`;
  const source = fixtureSource([{ ...context, records: [ordinary, eligible] }]);
  assert.equal(sources.planMiningGames([source], 2)[0].record.id, ordinary.id);
  let starts = 0, searches = 0, proofs = 0;
  class Screen {
    async start() { starts++; }
    async close() {}
    async perft({ fen }) { const board = rules.createBoard(fen); try { return board.moves(); } finally { board.dispose(); } }
    async search() { searches++; return { move: 'a7g7', scoreInfo: { score: { type: 'mate', value: 1 }, pv: ['a7g7'] } }; }
  }
  const out = path.join(directory, 'zero-before-filled-pack');
  const dependencies = { sources: [source], out, settings: { ...settings, minMoves: 1, maxMoves: 1,
    goals: ['mate'], maxGames: 2, maxPositions: 2, maxPuzzles: 1, variantShare: 100 },
    enginePath: process.execPath, Engine: Screen, log() {},
    mateProof: async options => { proofs++; return require('../scripts/puzzles/mate-proof').proveMate(options); },
    // This fixture tests coverage persistence, not browser tag/import logic.
    createGame() { assert.fail('participation is stubbed for this coverage fixture'); }, derive: async () => ({}),
    classify: async () => ({ classification: 'exclusive', reason: 'synthetic-fixture' }), validate() {} };
  const first = await mining.mine(dependencies);
  assert.equal(first.pack.puzzles.length, 1); assert.equal(starts, 1); assert.equal(searches, 1); assert.equal(proofs, 1);
  const report = fs.readFileSync(path.join(out, 'mining-report.md'), 'utf8');
  assert.match(report, /6 positions without any remaining variant piece were skipped/);
  assert.match(report, /across 2 legally replayed games; 1 of those games had no eligible position/);
  const receipts = fs.readFileSync(path.join(out, 'sampling.jsonl'));
  const rows = receipts.toString('utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 2); assert.equal(rows.filter(row => row.sampling.eligiblePositions === 0).length, 1);
  const resumed = await mining.mine({ ...dependencies, resume: true });
  assert.equal(resumed.pack.puzzles.length, 1); assert.equal(starts, 1); assert.equal(searches, 1); assert.equal(proofs, 1);
  assert.deepEqual(fs.readFileSync(path.join(out, 'sampling.jsonl')), receipts);
  assert.equal(fs.readFileSync(path.join(out, 'mining-report.md'), 'utf8'), report);
});

test('sampling receipts recover an interrupted tail and reject foreign ownership, duplicate games and changed quotas', () => {
  const out = fs.mkdtempSync(path.join(directory, 'sampling-receipt-'));
  const owner = 'a'.repeat(64), game = mockGame(0, 'archived-profile');
  const budgets = sources.planMiningBudgets([game], { maxPositions: 3, positionsPerGame: 12 });
  const sampling = { positionsSeen: 6, eligiblePositions: 0, variantlessPositions: 6, selectedPositions: 0 };
  const receipt = { schemaVersion: 1, ownerHash: owner, miningGameId: game.id,
    profileHash: game.context.profile.hash, positionsPerGame: 3, sampling };
  const file = path.join(out, 'sampling.jsonl'), line = JSON.stringify(receipt) + '\n';
  fs.writeFileSync(file, line + '{"interrupted":');
  assert.deepEqual(mining.readSampling(out, owner, budgets).get(game.id), sampling);
  assert.equal(fs.readFileSync(file, 'utf8'), line, 'only the unterminated owned journal tail is discarded');
  const invalid = [null, { ...receipt, ownerHash: 'b'.repeat(64) }, { ...receipt, profileHash: 'another-profile' },
    { ...receipt, positionsPerGame: 4 }, { ...receipt, sampling: { ...sampling, selectedPositions: 1 } }];
  for (const row of invalid) {
    const bytes = JSON.stringify(row) + '\n'; fs.writeFileSync(file, bytes);
    assert.throws(() => mining.readSampling(out, owner, budgets), /Invalid mining sampling receipt or ownership/);
    assert.equal(fs.readFileSync(file, 'utf8'), bytes, 'complete invalid evidence is retained for inspection');
  }
  fs.writeFileSync(file, line + line);
  assert.throws(() => mining.readSampling(out, owner, budgets), /Invalid mining sampling receipt or ownership/);
});

test('legacy journals retain unknown game coverage and missing proof details instead of inventing counts', () => {
  const rows = [{ id: 'a'.repeat(64), positionKey: 'historical-profile:8/8/8/8/8/8/8/K6k w - -',
    status: 'rejected', reason: 'unproven', search: { score: { type: 'mate', value: 3 } } }];
  const coverage = mining.miningCoverage(rows);
  assert.equal(coverage.examined, 0); assert.equal(coverage.unknownGames, 1);
  const report = mining.renderReport(rows, mining.selectMix(rows, 90, 30), 400, false);
  assert.match(report, /1 legacy candidate records lack game provenance, so total examined-game coverage is unknown/);
  assert.match(report, /1 other decisions lack detailed proof telemetry/);
  assert.ok(!report.includes('proof-time-limit'), 'an absent limit receipt must not be guessed');
});

test('remaining-piece detection includes pockets and stops qualifying after an upgraded pawn promotes to an ordinary queen', () => {
  const profile = contexts[0].profile;
  const pawn = Object.entries(profile.definitionsByLetter).find(([, definition]) => definition.family === 'pawn');
  const grant = Object.entries(profile.definitionsByLetter).find(([, definition]) => definition.placement === 'reserve');
  assert.ok(pawn); assert.ok(grant);
  const fen = piece => `${placementFromMap(new Map(Object.entries({ a1: 'K', h8: 'k', b7: piece })))} w - - 0 1`;
  assert.equal(sources.hasVariantPieces(fen(pawn[0].toUpperCase()), profile), true);
  assert.equal(sources.hasVariantPieces(fen('Q'), profile), false);
  const pocket = fen('P').replace(' w ', `[${grant[0].toUpperCase()}] w `);
  assert.equal(sources.hasVariantPieces(pocket, profile), true);
  assert.equal(sources.hasVariantPieces(fen('P'), profile), false);
});
