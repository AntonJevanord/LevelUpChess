'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
const { getDesign } = require('../src/design-catalog');
const { pieceMap, pocketLetters, placementFromMap } = require('../src/profile-fen');
const ROOT = path.resolve(__dirname, '..');
let directory, overlay, plan, command, createRules, source;
test.before(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-level9-followup-'));
  overlay = ensureGatedOverlay({ root: ROOT, cacheDirectory: path.join(directory, 'cache'),
    name: 'level9-roster-followup-v19-001', entryFile: 'scripts/level9-roster-followup.js',
    definitionFile: 'src/balance-designs-roster-revision.js' });
  const load = file => require(path.join(overlay.directory, file));
  plan = load('scripts/balance/level9-roster-followup-plan').buildPlan();
  command = require(overlay.entry);
  createRules = load('scripts/balance/board-study-rules').createBoardStudyRules;
  source = load('src/balance-designs-roster-revision');
});
test.after(() => { if (directory) fs.rmSync(directory, { recursive: true, force: true }); });

test('five revised L9 replacements face five equal-budget three-L3 packages over 800 unique games', () => {
  assert.equal(plan.id, 'level9-roster-followup-001');
  assert.equal(plan.scheduledGames, 800); assert.equal(plan.comparisonCount, 25);
  assert.equal(plan.groups.length, 5); assert.equal(plan.openings.length, 16);
  assert.equal(new Set(plan.schedule.map(row => row.id)).size, 800);
  assert.equal(new Set(plan.schedule.map(row => row.pairId)).size, 400);
  assert.deepEqual(plan.groups.map(group => group.grant.family).sort(), ['bishop', 'knight', 'pawn', 'queen', 'rook']);
  for (const group of plan.groups) {
    assert.equal(group.schedule.length, 160); assert.equal(group.registry.definitions.length, 16);
    assert.equal(group.grant.cost, 9); assert.equal(group.grant.level, 9);
    assert.equal(getDesign(group.grant.id), undefined);
    assert.ok(group.registry.definitions.every(body => body.placement === 'replace'));
    assert.ok(!group.profile.roles.reserveTypes?.length);
    assert.deepEqual(group.profile.roles.royalTypes, ['k']);
    assert.deepEqual(group.profile.evaluation.pieceValues[group.grant.id], group.grant.searchPrior);
    assert.ok(!/^pieceDrops = true$/m.test(group.profile.config));
    for (const comparison of group.comparisons) {
      assert.equal(Object.keys(comparison.grantArmy.upgrades).length, 1);
      assert.deepEqual(comparison.grantArmy.reserve, []);
      assert.equal(comparison.boardPieces.length, 3);
      assert.equal(new Set(comparison.boardPieces.map(row => row.family)).size, 3);
      assert.equal(comparison.boardPieces.reduce((sum, row) => sum + row.level, 0), 9);
      assert.ok(comparison.boardPieces.every(row => row.level === 3));
      assert.deepEqual(comparison.boardArmy.reserve, []);
      for (const opening of plan.openings) {
        const pair = group.schedule.filter(game => game.comparisonId === comparison.id && game.openingId === opening.id);
        assert.deepEqual(pair.map(row => row.aColor), ['w', 'b']);
      }
    }
  }
  assert.deepEqual(source.GOLD_TRIALS.map(row => row.movement), plan.groups.map(group => group.grant.movement));
  assert.deepEqual(plan.groups.map(group => group.grant.movement), ['mWmHmNceFceAceDceCifmnD', 'NCZA', 'BWAGNZ', 'RNAZ', 'QNCZ']);
  assert.match(plan.baselineEvidence, /aggregate reports/);
  assert.deepEqual(plan.openings, require('../scripts/balance/roster-study-context').readContext().openings);
  assert.match(command.HELP, /800 games/);
  assert.equal(command.OVERLAY.name, 'level9-roster-followup-v19-001');
});

test('the normal board adapter preserves army size, royal kings, castling and quiet pawn prefixes', async () => {
  for (const group of plan.groups) {
    const rules = await createRules({ profile: group.profile }), comparison = group.comparisons[0];
    for (const color of ['w', 'b']) for (const opening of plan.openings) {
      const game = group.schedule.find(row => row.comparisonId === comparison.id && row.aColor === color && row.openingId === opening.id);
      const armies = color === 'w' ? [comparison.grantArmy, comparison.boardArmy] : [comparison.boardArmy, comparison.grantArmy];
      const fen = rules.startingFen(...armies), board = rules.createBoard(fen);
      try {
        assert.equal(pieceMap(fen).size, 32); assert.equal(pocketLetters(fen), '');
        const result = command.applyOpening(game, board);
        assert.equal(result.initialRights, result.remainingRights); assert.equal(result.inCheck, false);
        assert.equal(board.isCheck(), false); assert.equal(pieceMap(board.fen()).size, 32);
        assert.equal(pocketLetters(board.fen()), '');
      } finally { board.dispose(); }
    }
  }
});

function fen(pieces, turn = 'w', rights = '-', ep = '-') {
  return `${placementFromMap(new Map(Object.entries(pieces)))} ${turn} ${rights} ${ep} 0 1`;
}
test('God pawn metadata retains standard promotion and reloadable two-step en passant; L9 rook can castle', async () => {
  const pawn = plan.groups.find(group => group.grant.family === 'pawn');
  const letter = pawn.registry.allocations.find(row => row.id === pawn.grant.id).letter;
  assert.equal(pawn.profile.roles.initialPawnLeaps[letter], 2);
  const rules = await createRules({ profile: pawn.profile });
  const board = rules.createBoard(fen({ a1: 'K', h8: 'k', c2: letter.toUpperCase(), d4: 'p' }));
  try {
    assert.ok(board.push('c2c4'));
    assert.ok(board.fen().split(' ')[3].includes('c3'));
    const reloaded = rules.createBoard(board.fen());
    try { assert.ok(reloaded.push('d4c3')); assert.ok(!pieceMap(reloaded.fen()).has('c4')); }
    finally { reloaded.dispose(); }
  } finally { board.dispose(); }
  const promotion = rules.createBoard(fen({ a1: 'K', h6: 'k', b7: letter.toUpperCase() }));
  try { for (const type of 'nbrq') assert.ok(promotion.moves().includes('b7b8' + type)); assert.ok(!promotion.moves().includes('b7b8')); }
  finally { promotion.dispose(); }
  const rook = plan.groups.find(group => group.grant.family === 'rook'), rookRules = await createRules({ profile: rook.profile });
  const rookLetter = rook.registry.allocations.find(row => row.id === rook.grant.id).letter.toUpperCase();
  const castle = rookRules.createBoard(fen({ e1: 'K', e8: 'k', h1: rookLetter }, 'w', 'K'));
  try { assert.ok(castle.push('e1g1')); assert.equal(pieceMap(castle.fen()).get('f1'), rookLetter); }
  finally { castle.dispose(); }
});

test('board reports use upgrade-army perspective and require complete physical-color pairs', () => {
  const reportTools = require('../scripts/balance/level9-roster-study-report');
  const group = plan.groups[0], pair = group.schedule.slice(0, 2);
  const records = pair.map(game => ({ ...game, attempt: 1, status: 'completed', result: '1-0', gateEvents: [],
    openingEvaluation: { available: true, score: { type: 'cp', value: 100 } } }));
  const manifest = { runId: 'report-fixture', plan, planHash: 'plan-fixture', engineSha256: 'a'.repeat(64) };
  const report = reportTools.summarize(manifest, records), first = report.groups[0];
  assert.equal(first.availableScore, 0.5); assert.equal(first.score, null);
  assert.equal(first.whiteScore, 1); assert.equal(first.blackScore, 0);
  assert.equal(first.firstSearch.perspective, 'upgrade-army'); assert.equal(first.firstSearch.meanUpgradeCp, 0);
  assert.equal(first.deployments, undefined); assert.equal(first.grant, undefined);
  const markdown = reportTools.renderReport(report);
  assert.match(markdown, /single L9 upgrade army/); assert.match(markdown, /no reserves or drops/);
  assert.doesNotMatch(markdown, /Deployed \/ scored|entry ply|Mean grant CP/);
  assert.match(command.renderReport(report), /^# Revised level-nine board-upgrade screen/);
});

test('the board-only configured rule adapter runs, resumes truncations and reports without gate claims', async () => {
  const output = path.join(directory, 'synthetic-command'); fs.mkdirSync(output);
  const group = plan.groups.find(row => row.grant.family === 'knight'), pair = group.schedule.slice(0, 2);
  const openingPlies = pair[0].openingMoves.length, comparison = group.comparisons.find(row => row.id === pair[0].comparisonId);
  const smallGroup = { ...group, comparisons: [comparison], schedule: pair };
  const smallPlan = { ...plan, groups: [smallGroup], schedule: pair, settings: { ...plan.settings, maxPlies: openingPlies + 2 } };
  const rules = await createRules({ profile: group.profile });
  const signals = new EventEmitter(), input = new EventEmitter(), log = []; let searches = 0, starts = 0, closes = 0;
  Object.assign(input, { isTTY: false });
  class Engine {
    async start() { starts++; } async newGame() {}
    async search({ fen: start, moves }) {
      const board = rules.createBoard(start);
      try { moves.forEach(move => assert.ok(board.push(move))); searches++; return { move: board.moves()[0], scoreInfo: { score: { type: 'cp', value: 0 } } }; }
      finally { board.dispose(); }
    }
    async close() { closes++; }
  }
  const dependencies = { enginePath: process.execPath, overlaySha256: 'f'.repeat(64), buildPlan: () => smallPlan,
    Engine, preflight: async () => {}, verifyOverlay() {}, signals, input, log: value => log.push(value) };
  // No injected makeRules: the configured ordinary-board adapter must be used.
  const result = await command.runStudy(['--out', output, '--jobs', '1'], dependencies);
  assert.equal(result.report.latestOutcomes.truncated, 2); assert.equal(result.report.scoredGames, 0);
  assert.equal(searches, 4); assert.ok(log.some(line => line.includes('upgrade army unscored')));
  const journal = fs.readFileSync(path.join(output, 'games.jsonl'));
  await command.runStudy(['--resume', output], dependencies);
  await command.runStudy(['--report', output], { ...dependencies, enginePath: undefined });
  assert.equal(searches, 4); assert.deepEqual(fs.readFileSync(path.join(output, 'games.jsonl')), journal);
  assert.equal(starts, closes); assert.equal(signals.listenerCount('SIGINT'), 0);
});
