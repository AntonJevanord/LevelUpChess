'use strict';

// Legal, scripted move histories verify the protocol. They are not balance data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureGatedOverlay } = require('../scripts/balance/gated-grants-overlay');
let root, gameApi, plans, rules, manifest, game, grantLetter;
test.before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-v20-game-'));
  const overlay = ensureGatedOverlay({ root: path.resolve(__dirname, '..'), cacheDirectory: path.join(root, 'cache'),
    name: 'army-panel-v20-001', entryFile: 'scripts/v20-armies.js', definitionFile: 'src/balance-designs-v20-armies.js' });
  plans = require(path.join(overlay.directory, 'scripts/balance/v20-army-plan'));
  const complete = plans.buildPlan(), group = complete.groups.find(row => row.id === 'g-6');
  const id = group.grantIds[0], army = { upgrades: {}, reserve: [{ id, count: 1 }], remove: [] };
  grantLetter = group.registry.allocations.find(row => row.id === id).letter;
  const plan = { ...complete, armies: [{ index: 0, army }, { index: 1, army }],
    pairs: [{ index: 0, a: 0, b: 1, groupId: group.id }], groups: [group] };
  manifest = { runId: 'scripted-legal-history-fixture', plan, engineSha256: 'a'.repeat(64) };
  game = plans.describeGame(plan, 0, 0, 'w');
  gameApi = require(path.join(overlay.directory, 'scripts/balance/v20-army-game'));
  rules = await require(path.join(overlay.directory, 'scripts/balance/grant-gating')).createGatedRules({ profile: group.profile });
});
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
function engineFor(moves, interrupt = false) {
  return { async newGame() {}, async search({ moves: prefix }) {
    if (prefix.length >= moves.length && interrupt) throw Object.assign(new Error('scripted interruption'), { name: 'AbortError' });
    return { move: moves[prefix.length], scoreInfo: { score: { type: 'cp', value: 0 } } };
  } };
}
test('a royal checkmate remains terminal with unused finite grants, and its saved history validates exactly', async () => {
  const row = await gameApi.playGame({ manifest, game, rules, attempt: 1,
    engine: engineFor(['f2f3', 'e7e5', 'g2g4', 'd8h4']) });
  assert.equal(row.status, 'completed'); assert.equal(row.result, '0-1'); assert.equal(row.reason, 'checkmate');
  assert.equal(row.finalPocket.length, 2); assert.equal(row.gateEvents.length, 0);
  assert.equal(await gameApi.validateRecord(row, { manifest, game, rules }), true);
  const changed = structuredClone(row); changed.sans[0] = 'g3';
  await assert.rejects(gameApi.validateRecord(changed, { manifest, game, rules }), /history does not replay/);
  const diagnostic = structuredClone(row); diagnostic.firstSearch.fen = row.finalFen;
  await assert.rejects(gameApi.validateRecord(diagnostic, { manifest, game, rules }), /opening context/);
});
test('a gated development move retains its exact suffix, reserve consumption and abort/replay metadata', async () => {
  const moves = ['b1c3' + grantLetter, 'g8f6'];
  const row = await gameApi.playGame({ manifest, game, rules, attempt: 1, engine: engineFor(moves, true) });
  assert.equal(row.status, 'aborted'); assert.deepEqual(row.moves, moves);
  assert.equal(row.gateEvents.length, 1); assert.equal(row.gateEvents[0].move, moves[0]);
  assert.equal(row.finalPocket.length, 1); assert.equal(row.openingDiagnostics.plies, 0);
  assert.equal(await gameApi.validateRecord(row, { manifest, game, rules }), true);
  const changed = structuredClone(row); changed.gateEvents = [];
  await assert.rejects(gameApi.validateRecord(changed, { manifest, game, rules }), /gate rights or reserves/);
});
