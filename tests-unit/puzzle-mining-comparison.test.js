'use strict';

// Metadata fixtures exercise comparison, not puzzle certification or strength.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const compare = require('../scripts/puzzles/compare-mining');
const command = require('../scripts/compare-puzzle-mining');
const sha = text => createHash('sha256').update(text).digest('hex');
const profile = 'a'.repeat(64), engine = 'b'.repeat(64);
const fen = turn => `7k/8/8/8/8/8/R7/7K w - - 0 ${turn}`;
function candidate(turn, { verified = false, goal = 'mate', moves = 2, classification = 'exclusive', id = String(turn), kind = 'recorded', history = [] } = {}) {
  const provenance = { profileHash: profile, fen: fen(turn), solverColor: 'w', gameId: 'metadata-game',
    initialFen: fen(1), initialMoves: history, kind,
    ...(kind === 'pv' ? { parentCandidateId: sha('parent') } : {}) };
  const row = { id: sha(id), positionKey: profile + ':' + fen(turn), status: verified ? 'verified' : 'rejected',
    provenance, reason: verified ? 'verified' : 'unproven', search: { nodes: 320000, cached: kind === 'pv' },
    proof: { goal, status: verified ? 'proved' : 'unproven', nodes: 150, elapsedMs: 25,
      ...(!verified ? { reason: 'proof-time-limit' } : {}) } };
  if (verified) row.puzzle = { id: 'puzzle-' + id, fen: fen(turn), solverColor: 'w', initialFen: fen(1), initialMoves: history,
    goal: { type: goal, moves }, solution: { move: 'a2a3', replies: [] },
    relevance: { classification }, provenance: { sourceProfileHash: profile } };
  return row;
}
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-mining-comparison-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  function write(name, rows, exported, settings = {}) {
    const root = path.join(base, name); fs.mkdirSync(root);
    const payload = { schemaVersion: 1, identity: { format: name === 'b' ? 'levelup-puzzle-mining-v3' : 'levelup-puzzle-mining-v2',
      engineSha256: engine, sources: [{ runId: 'same-source', files: [{ file: 'games.jsonl', sha256: 'c'.repeat(64) }] }] },
      settings: { minMoves: 2, maxMoves: 3, nodes: 320000, proofNodes: 500000, proofMs: 15000, ...settings }, createdAt: '2026-12-04T10:00:00Z' };
    const owner = { ...payload, hash: sha(JSON.stringify(payload)) };
    fs.writeFileSync(path.join(root, 'mining.json'), JSON.stringify(owner));
    fs.writeFileSync(path.join(root, 'candidates.jsonl'), rows.map(row => JSON.stringify(row) + '\n').join(''));
    const pack = { schemaVersion: 1, format: 'levelup-puzzle-pack', profiles: {}, puzzles: rows.filter(row => row.status === 'verified' && exported.includes(row.puzzle.id)).map(row => row.puzzle) };
    fs.writeFileSync(path.join(root, 'puzzles.json'), JSON.stringify(pack));
    fs.writeFileSync(path.join(root, 'sampling.jsonl'), JSON.stringify({ schemaVersion: 1, ownerHash: owner.hash,
      miningGameId: 'same-game', profileHash: profile, positionsPerGame: rows.length,
      sampling: { positionsSeen: 20, eligiblePositions: 18, variantlessPositions: 2, selectedPositions: rows.length } }) + '\n');
    return root;
  }
  const a = write('a', [candidate(1, { verified: true }), candidate(2, { verified: true, goal: 'material', moves: 1, classification: 'ordinary' }), candidate(3)], ['puzzle-1']);
  const b = write('b', [candidate(1, { verified: true, id: 'changed-id', history: ['h1g1', 'h8g8'] }), candidate(2, { id: 'rejected-old-root' }),
    candidate(4, { verified: true, id: 'pv-child', moves: 3, kind: 'pv' })], ['puzzle-changed-id', 'puzzle-pv-child'], { minMoves: 1, maxMoves: 5 });
  return { base, a, b, write };
}
function bytes(root) { return new Map(fs.readdirSync(root).map(file => [file, fs.readFileSync(path.join(root, file))])); }

test('comparison matches roots and goals despite new IDs, preserves exact-history distinction and bank/pack counts', t => {
  const f = fixture(t), beforeA = bytes(f.a), beforeB = bytes(f.b);
  const a = compare.loadRun(f.a), b = compare.loadRun(f.b), result = compare.compareRuns([a, b]);
  assert.equal(a.verified, 2); assert.equal(a.exported, 1); assert.equal(a.sampledGames, 1); assert.equal(a.variantlessPositions, 2);
  assert.equal(b.verified, 2); assert.equal(b.exported, 2); assert.equal(b.cachedScreens, 1);
  assert.equal(b.pvParentFamilies, 1); assert.equal(b.verifiedPvParentFamilies, 1);
  const pair = result.comparisons[0];
  assert.deepEqual(pair.candidateRoots, { common: 2, onlyA: 1, onlyB: 1 });
  assert.deepEqual(pair.verifiedGoals, { common: 1, onlyA: 1, onlyB: 1 });
  assert.equal(pair.exactHistoryGoals.common, 0); assert.equal(pair.exportedGoals.common, 1);
  assert.equal(pair.oldVerifiedRootsReexamined, 2); assert.equal(pair.oldVerifiedRootsNotExamined, 0);
  assert.equal(pair.sameGamesAndSources, true); assert.equal(pair.sameAnalysisEngine, true);
  assert.equal(a.proofNodes, 450); assert.equal(a.proofElapsedMs, 75); assert.equal(a.proofLimits['proof-time-limit'], 1);
  const markdown = compare.render(result);
  assert.match(markdown, /not automatically better/); assert.match(markdown, /not total run time/);
  assert.match(markdown, /mate \/ 3/); assert.match(markdown, /material \/ 1/);
  assert.deepEqual(bytes(f.a), beforeA); assert.deepEqual(bytes(f.b), beforeB);
});

test('source locks, torn tails and changed ownership are rejected without repairing files', t => {
  const f = fixture(t), lock = path.join(f.a, '.puzzle-mining.lock');
  fs.writeFileSync(lock, 'active'); assert.throws(() => compare.loadRun(f.a), /Stop mining/); assert.equal(fs.readFileSync(lock, 'utf8'), 'active'); fs.unlinkSync(lock);
  const journal = path.join(f.a, 'candidates.jsonl'); fs.appendFileSync(journal, '{');
  const size = fs.statSync(journal).size; assert.throws(() => compare.loadRun(f.a), /incomplete tail/); assert.equal(fs.statSync(journal).size, size);
  const owner = path.join(f.b, 'mining.json'), data = JSON.parse(fs.readFileSync(owner)); data.settings.maxMoves = 4;
  fs.writeFileSync(owner, JSON.stringify(data)); assert.throws(() => compare.loadRun(f.b), /ownership/);
});

test('duplicate decisions, invented pack puzzles and foreign sampling ownership cannot inflate comparison', t => {
  const f = fixture(t), first = candidate(5, { verified: true });
  const duplicate = f.write('duplicates', [first, first], ['puzzle-5']); assert.throws(() => compare.loadRun(duplicate), /duplicate/);
  const packFile = path.join(f.a, 'puzzles.json'), pack = JSON.parse(fs.readFileSync(packFile)); pack.puzzles[0].goal.moves = 4;
  fs.writeFileSync(packFile, JSON.stringify(pack)); assert.throws(() => compare.loadRun(f.a), /subset/);
  const samplingFile = path.join(f.b, 'sampling.jsonl'), sample = JSON.parse(fs.readFileSync(samplingFile)); sample.ownerHash = 'f'.repeat(64);
  fs.writeFileSync(samplingFile, JSON.stringify(sample) + '\n'); assert.throws(() => compare.loadRun(f.b), /sampling ownership/);
});

test('missing old root metadata remains explicitly unkeyed rather than a fabricated match', t => {
  const f = fixture(t), legacy = candidate(6); delete legacy.provenance;
  const root = f.write('legacy', [legacy], []), loaded = compare.loadRun(root);
  assert.equal(loaded.missingRootMetadata, 1); assert.equal(loaded.distinctCandidateRoots, 0);
  fs.unlinkSync(path.join(root, 'puzzles.json')); fs.unlinkSync(path.join(root, 'sampling.jsonl'));
  const optional = compare.loadRun(root); assert.equal(optional.exported, null); assert.equal(optional.sampledGames, null);
});

test('CLI and external report output remain read-only and reject aliases and linked destinations', t => {
  const f = fixture(t), before = bytes(f.a), printed = [];
  assert.deepEqual(command.parseArgs(['--run', f.a, '--run', f.b]), { runs: [f.a, f.b] });
  for (const args of [[], ['--run', f.a], ['--run', f.a, '--run', f.b, '--engine', 'x']]) assert.throws(() => command.parseArgs(args));
  command.main(['--run', f.a, '--run', f.b], { print: text => printed.push(text) }); assert.match(printed[0], /Puzzle mining comparison/);
  assert.throws(() => command.main(['--run', f.a, '--run', f.a]), /distinct/);
  const target = path.join(f.base, 'reports', 'comparison.md');
  assert.equal(command.main(['--run', f.a, '--run', f.b, '--out', target]).out, target); assert.ok(fs.existsSync(target));
  assert.throws(() => command.main(['--run', f.a, '--run', f.b, '--out', path.join(f.a, 'report.md')]), /outside/);
  const link = path.join(f.base, 'owner-link.json'); fs.linkSync(path.join(f.a, 'mining.json'), link);
  assert.throws(() => command.main(['--run', f.a, '--run', f.b, '--out', link]), /linked/);
  assert.deepEqual(bytes(f.a), before);
});
