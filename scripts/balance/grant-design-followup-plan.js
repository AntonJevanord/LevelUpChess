'use strict';

// Expand only changed movements; the original 720-game declaration is reused
// for frozen opponent/opening context, never rescheduled or rewritten.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const original = require('./grant-design-screen-plan');
const { TRIALS, revisionProbes } = require('../../src/balance-designs-grant-followup');
const { createDesignRegistry } = require('./design-registry');
const { compileGatedProfile } = require('./grant-gating');

const FORMAT = 'levelup-grant-design-followup-plan-001';
const ID = 'grant-design-followup-001';
const VALUE_FILE = 'experiments/designs/grant-followup-values-001.json';
const VALUE_SHA256 = '82db4517b58478509cf9d896fced2d015e54c17da1eb965d5b0bc618262b78d1';
const sha = input => createHash('sha256').update(typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function readPriors() {
  const raw = fs.readFileSync(path.resolve(__dirname, '../..', VALUE_FILE));
  if (sha(raw) !== VALUE_SHA256) throw new Error('The frozen follow-up movement-prior receipt changed.');
  const receipt = JSON.parse(raw);
  if (receipt.schemaVersion !== 1 || receipt.format !== 'levelup-grant-static-search-values-query'
    || receipt.rows?.length !== 5 || new Set(receipt.rows.map(row => row.movement)).size !== 5) throw new Error('The follow-up prior receipt has different coverage.');
  const priors = Object.fromEntries(TRIALS.map(trial => {
    const row = receipt.rows.find(value => value.movement === trial.movement);
    if (!row || row.diagnosticVersion !== 1) throw new Error(`Missing follow-up prior: ${trial.movement}.`);
    const prior = { mg: row.white.rawMg, eg: row.white.rawEg };
    for (const color of ['white', 'black']) for (const field of ['rawMg', 'captureMg', 'evalMg', 'rawEg', 'captureEg', 'evalEg']) {
      const value = row[color][field];
      if (!Number.isSafeInteger(value) || value < 1 || value > 10000 || value !== (field.endsWith('Mg') ? prior.mg : prior.eg)) throw new Error('An archived follow-up movement prior is inconsistent.');
    }
    return [trial.id, prior];
  }));
  return { priors, source: { file: VALUE_FILE, sha256: VALUE_SHA256,
    nativeQueryEngineSha256: receipt.engineSha256, type: 'frozen-automatic-native-movement-priors' } };
}
let cached;
function buildPlan() {
  if (cached) return cached;
  const parent = original.buildPlan(), { priors, source } = readPriors();
  const groups = TRIALS.map(trial => {
    const baseline = parent.groups.find(group => group.grant.id === trial.baselineId);
    if (!baseline || baseline.grant.cost !== trial.level) throw new Error('A follow-up must retain its baseline purchase cost.');
    const id = `l${trial.level}-${trial.key}`, searchPrior = priors[trial.id];
    const grantArmy = { upgrades: {}, remove: [], reserve: [{ id: trial.id, count: 1 }] };
    const registryDefinition = { schemaVersion: 3, comparisons: baseline.registryDefinition.comparisons.map(row => ({
      ...row, armyA: grantArmy,
    })) };
    const registry = createDesignRegistry(registryDefinition);
    const pieceValues = Object.fromEntries(Object.entries(baseline.profile.evaluation.pieceValues)
      .filter(([key]) => key !== trial.baselineId));
    pieceValues[trial.id] = searchPrior;
    const base = compileGatedProfile(registry, { pieceValues });
    const profile = { ...base, capabilityProbes: [...base.capabilityProbes, ...revisionProbes(base)] };
    const comparisons = baseline.comparisons.map(row => ({ ...row,
      id: 'c' + sha([ID, trial.id, row.boardArmy]).slice(0, 20), groupId: id, grantArmy,
      label: `${trial.movement} grant versus ${row.boardLabel}`,
    }));
    const schedule = parent.openings.flatMap(opening => comparisons.flatMap(comparison => ['w', 'b'].map(aColor => {
      const pairId = `${comparison.id}_${opening.id}`;
      return { id: `${pairId}_${aColor}`, pairId, groupId: id, comparisonId: comparison.id,
        aColor, openingId: opening.id, openingMoves: [...opening.moves] };
    })));
    const allocations = new Map(registry.allocations.map(row => [row.id, row]));
    for (const allocation of baseline.registry.allocations) {
      const current = allocations.get(allocation.id === trial.baselineId ? trial.id : allocation.id);
      if (current?.letter !== allocation.letter || current?.slot !== allocation.slot) throw new Error('The follow-up changed an unchanged board or baseline grant allocation.');
    }
    if (registry.definitions.length !== 16) throw new Error('A follow-up profile must retain fifteen board definitions plus one grant.');
    return { id, grant: { ...trial, cost: trial.level, searchPrior, priorStatus: 'frozen-native-movement-heuristic' },
      registryDefinition, registry, profile, comparisons, schedule };
  });
  const schedule = groups.flatMap(group => group.schedule);
  if (groups.length !== 5 || schedule.length !== 200 || new Set(schedule.map(game => game.id)).size !== 200) throw new Error('The five-design follow-up schedule changed or repeats games.');
  const declaration = { schemaVersion: 1, format: FORMAT, id: ID,
    question: 'Compare two home-rank F boosts, a forward-jump half-knight, a forward-only knight/ferz and the rotated fourth-level grant with their existing baselines.',
    parent: { id: parent.id, hash: parent.hash, reuse: 'Existing parent games remain in their own journal; the offline comparison reads or copies them without replaying strength games.' },
    roster: parent.roster, sources: [...parent.sources, source], settings: parent.settings, policy: parent.policy,
    openings: parent.openings, openingProtocol: parent.openingProtocol, openingPolicy: parent.openingPolicy,
    placementPolicy: parent.placementPolicy, opponentPolicy: parent.opponentPolicy,
    valuePolicy: 'Retain the first screen board priors. Freeze each new movement native MG/EG heuristic from its query, including home-rank configuration, and verify all six manual tables for both colors. The F variants retain 373/416, forward-only knight/ferz 569/637 and rotated L4 717/772. Starfish changes from its baseline 373/416 to 470/525. Values are search priors, not material estimates; the starfish comparison changes both movement and its declared search prior.',
    movementNotes: 'The i quiet boosts apply while the grant is on either home rank, including after a return. FimfnD adds quiet forward two with a clear intermediate square and preserves square color. FimfW2 adds quiet forward one or two and can change square color. Neither quiet addition captures. Other added components move and capture. bhNfK2 swaps both forward/backward roles of fhNbK2.',
    parked: [{ id: 'king.grant-screen-king-knight@1', movement: 'KN', possibleFutureCost: 7,
      status: 'Deferred pricing hypothesis; no level-seven games are scheduled and the historical cost-six definition is unchanged.' }],
    groups, schedule, comparisonCount: 25, scheduledGames: schedule.length };
  cached = freeze({ ...declaration, hash: sha(declaration) }); return cached;
}
module.exports = { FORMAT, ID, VALUE_FILE, VALUE_SHA256, readPriors, buildPlan };
