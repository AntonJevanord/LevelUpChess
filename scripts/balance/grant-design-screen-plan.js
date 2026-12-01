'use strict';

// A new bounded screen. Nominal purchase costs are hypotheses, not changes to
// the earlier pilot, public roster or deployed-piece material estimates.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const release = require('../../src/release-roster-v19');
const roster = require('../../src/designs-v19-expanded');
const { getDesign } = require('../../src/design-catalog');
const { TRIALS, revisionProbes } = require('../../src/balance-designs-grant-screen');
const { createDesignRegistry } = require('./design-registry');
const { compileGatedProfile, POLICY } = require('./grant-gating');
const { boardArmy, SETTINGS, HOME } = require('./gated-grants-plan');
const { OPENING_CASES } = require('./grant-designs');

const FORMAT = 'levelup-grant-design-screen-plan-001';
const ID = 'grant-design-screen-001';
const VALUE_FILE = 'experiments/designs/grant-screen-values-001.json';
const VALUE_SHA256 = '758dc39657b4f2d52225a9367e50e414f37f513df72ea45ee1f90e6868bdfe1c';
const FAMILIES = Object.freeze(['pawn', 'knight', 'bishop', 'rook', 'queen']);
const sha = input => createHash('sha256').update(typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input)).digest('hex');
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
};

function readPriors() {
  const raw = fs.readFileSync(path.resolve(__dirname, '../..', VALUE_FILE));
  if (sha(raw) !== VALUE_SHA256) throw new Error('The frozen grant movement-prior receipt changed.');
  const receipt = JSON.parse(raw);
  if (receipt.schemaVersion !== 1 || receipt.format !== 'levelup-grant-static-search-values-query'
    || !Array.isArray(receipt.rows) || receipt.rows.length !== TRIALS.length
    || new Set(receipt.rows.map(row => row.movement)).size !== TRIALS.length) throw new Error('The grant prior receipt has different movement coverage.');
  const priors = {};
  for (const trial of TRIALS) {
    const row = receipt.rows.find(row => row.movement === trial.movement);
    if (!row || row.diagnosticVersion !== 1) throw new Error(`Missing movement prior: ${trial.movement}.`);
    const prior = { mg: row.white.rawMg, eg: row.white.rawEg };
    for (const color of ['white', 'black']) for (const field of ['rawMg', 'captureMg', 'evalMg', 'rawEg', 'captureEg', 'evalEg']) {
      const value = row[color][field], expected = field.endsWith('Mg') ? prior.mg : prior.eg;
      if (!Number.isSafeInteger(value) || value < 1 || value > 10000 || value !== expected) throw new Error(`Inconsistent raw grant prior: ${trial.movement}.`);
    }
    priors[trial.id] = prior;
  }
  return { priors, source: { file: VALUE_FILE, sha256: VALUE_SHA256,
    nativeQueryEngineSha256: receipt.engineSha256, type: 'frozen-automatic-native-movement-priors' } };
}

function packages(cost) {
  if (!Number.isInteger(cost) || cost < 1 || cost > 6) throw new Error('Choose grant cost 1 through 6.');
  if (cost <= 3) return release.tier(cost).map(body => ({ kind: `single-l${cost}`, pieces: [body] }));
  const first = cost === 4 ? 1 : cost === 5 ? 2 : 3;
  return FAMILIES.map((family, index) => ({ kind: `cyclic-l${first}-l3`, pieces: [
    release.tier(first).find(body => body.family === family),
    release.tier(3).find(body => body.family === FAMILIES[(index + 1) % FAMILIES.length]),
  ] }));
}

let cached;
function buildPlan() {
  if (cached) return cached;
  require('./v19-panel-expanded-plan').verifyFrozenInputs();
  const { priors, source } = readPriors();
  const bodies = release.BODIES.map(body => {
    const recorded = roster.ALL_BODIES.find(row => row.id === body.id), definition = getDesign(body.id);
    if (!recorded || !definition || recorded.movement !== definition.movement
      || definition.family !== body.family || definition.level !== body.level || definition.placement !== 'replace') throw new Error('The selected board package changed its frozen tested behavior.');
    return { ...body, movement: definition.movement, prior: recorded.prior };
  });
  const groups = TRIALS.map(trial => {
    const id = `l${trial.level}-${trial.key}`, searchPrior = priors[trial.id];
    const grantArmy = { upgrades: {}, remove: [], reserve: [{ id: trial.id, count: 1 }] };
    const registryDefinition = { schemaVersion: 3, comparisons: bodies.map((body, index) => ({
      id: `catalog-${index + 1}`, armyA: grantArmy, armyB: boardArmy([body]),
    })) };
    const registry = createDesignRegistry(registryDefinition);
    if (registry.definitions.length !== 16 || registry.definitions.filter(body => body.placement === 'reserve').length !== 1) throw new Error('A grant screen group must own fifteen board types and one grant.');
    const evaluation = { pieceValues: Object.fromEntries([
      ...bodies.map(body => [body.id, body.prior]), [trial.id, searchPrior],
    ]) };
    const base = compileGatedProfile(registry, evaluation);
    const profile = { ...base, capabilityProbes: [...base.capabilityProbes, ...revisionProbes(base)] };
    const comparisons = packages(trial.level).map(row => {
      const board = boardArmy(row.pieces), comparisonId = 'c' + sha([ID, trial.id, board]).slice(0, 20);
      return { id: comparisonId, groupId: id, kind: row.kind,
        label: `${trial.movement} grant versus ${row.pieces.map(body => body.label).join(' + ')}`,
        boardLabel: row.pieces.map(body => body.label).join(' + '),
        boardPieces: row.pieces, boardArmy: board, grantArmy, upgradePoints: trial.level };
    });
    const schedule = OPENING_CASES.flatMap(opening => comparisons.flatMap(comparison => ['w', 'b'].map(aColor => {
      const pairId = `${comparison.id}_${opening.id}`;
      return { id: `${pairId}_${aColor}`, pairId, groupId: id, comparisonId: comparison.id,
        aColor, openingId: opening.id, openingMoves: [...opening.moves] };
    })));
    return { id, grant: { ...trial, cost: trial.level, searchPrior, priorStatus: 'frozen-native-movement-heuristic' },
      registryDefinition, registry, profile, comparisons, schedule };
  });
  const schedule = groups.flatMap(group => group.schedule);
  if (groups.length !== 18 || [1, 2, 3, 4, 5, 6].some(cost => groups.filter(group => group.grant.cost === cost).length !== 3)
    || groups.some(group => group.comparisons.length !== 5 || group.schedule.length !== 40)
    || schedule.length !== 720 || new Set(schedule.map(game => game.id)).size !== schedule.length) throw new Error('The independent grant screen schedule changed or duplicates games.');
  const declaration = { schemaVersion: 1, format: FORMAT, id: ID,
    question: 'Screen three simple full-move/full-capture nonroyal grants per nominal cost under Seirawan gating, against shared equal-budget board packages.',
    roster: { id: release.ID, bodies }, sources: [roster.getRosterReceipt(), roster.getValueReceipt(), source],
    settings: SETTINGS, policy: POLICY, openings: OPENING_CASES,
    openingProtocol: {
      forcedPliesByCase: Object.fromEntries(OPENING_CASES.map(opening => [opening.id, opening.moves.length])),
      ordinaryPawnMovesOnly: true, preserveAllGateRights: true, preserveReserve: true,
      declaration: 'The schedule openingMoves defines collection prefixes. The shared deployment policy retains its original pilot forcedOpeningMoves=0 metadata; that field is not the collection opening setting for this separate screen.',
    },
    valuePolicy: 'Freeze override-free native MG/EG movement heuristics from the archived query, then manually apply and verify all capture/evaluation tables for both colors. They are search priors, not purchase costs or fitted strengths. Board priors retain roster-005 values. WD changes from the earlier pilot 563/635 to 773/866; no old games are pooled.',
    openingPolicy: 'Four shared cases: untouched start and ordinary pawn-only e/d/g prefixes. No forced upgraded-piece movement, captures, royal checks, reserve use or lost back-rank gate rights. Cases are deliberate related contexts, not independent random opening draws; report untouched and pawn-developed cohorts separately.',
    placementPolicy: `Relative White homes: pawn ${HOME.pawn}, knight ${HOME.knight}, bishop ${HOME.bishop}, rook ${HOME.rook}, queen ${HOME.queen}. Higher-cost packages use adjacent families in the declared pawn/knight/bishop/rook/queen cycle; each family appears twice and no package purchases two queens. Homes are fixed, not separately sampled.`,
    opponentPolicy: 'Costs 1-3 each face all five selected single upgrades at that cost. Costs 4/5/6 face five cyclic L1+L3/L2+L3/L3+L3 packages. This is a bounded basket screen, not every equal-cost army or a cross-cost ranking.',
    groups, schedule, comparisonCount: 90, scheduledGames: schedule.length };
  cached = freeze({ ...declaration, hash: sha(declaration) });
  return cached;
}

module.exports = { FORMAT, ID, SETTINGS, VALUE_FILE, VALUE_SHA256, FAMILIES, OPENING_CASES, readPriors, packages, buildPlan };
