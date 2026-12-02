'use strict';

// A new grant-roster study. Earlier fixed schedules, definitions, prices and
// journals remain independent. Opponents retain the tested release roster.
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const release = require('../../src/release-roster-v19');
const roster = require('../../src/designs-v19-expanded');
const { getDesign } = require('../../src/design-catalog');
const { createDesignRegistry } = require('./design-registry');
const { compileGatedProfile, POLICY } = require('./grant-gating');

const FORMAT = 'levelup-grant-roster-study-plan-001';
const ID = 'grant-roster-study-001';
const SETTINGS = Object.freeze({ nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
const HOME = Object.freeze({ pawn: 'c2', knight: 'b1', bishop: 'c1', rook: 'a1', queen: 'd1' });
const FAMILIES = Object.freeze(['pawn', 'knight', 'bishop', 'rook', 'queen']);
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

/** One, two or three selected upgrades on distinct ordinary starting homes. */
function boardArmy(pieces) {
  if (!Array.isArray(pieces) || pieces.length < 1 || pieces.length > 3
    || pieces.some(body => !release.includes(body.id, body.level) || !HOME[body.family])
    || new Set(pieces.map(body => body.family)).size !== pieces.length) throw new Error('Choose one to three selected release upgrades from distinct families.');
  const upgrades = {};
  for (const piece of [...pieces].sort((a, b) => b.level - a.level || a.id.localeCompare(b.id))) upgrades[HOME[piece.family]] = piece.id;
  return { upgrades, remove: [], reserve: [] };
}

/** Five fixed equal-cost opponents. Triples never require an extra queen. */
function packages(cost) {
  if (!Number.isInteger(cost) || cost < 1 || cost > 9) throw new Error('Choose a trial cost from 1 through 9.');
  if (cost <= 3) return release.tier(cost).map(body => ({ kind: `single-l${cost}`, pieces: [body] }));
  const levels = cost <= 6 ? [cost - 3, 3] : [cost - 6, 3, 3];
  return FAMILIES.map((_family, index) => ({ kind: `cyclic-${levels.map(level => 'l' + level).join('-')}`,
    pieces: levels.map((level, offset) => release.tier(level).find(body => body.family === FAMILIES[(index + offset) % FAMILIES.length])) }));
}

function releaseBodies() {
  require('./v19-panel-expanded-plan').verifyFrozenInputs();
  return release.BODIES.map(body => {
    const recorded = roster.ALL_BODIES.find(row => row.id === body.id), definition = getDesign(body.id);
    if (!recorded || !definition || definition.family !== body.family || definition.level !== body.level
      || definition.placement !== 'replace' || definition.movement !== recorded.movement) throw new Error('A frozen release opponent changed its tested definition.');
    return { ...body, movement: definition.movement, prior: recorded.prior };
  });
}

function scheduleComparisons(studyId, groupId, comparisons, openings) {
  if (typeof studyId !== 'string' || !studyId || !Array.isArray(openings) || openings.length !== 16
    || new Set(openings.map(row => row.id)).size !== openings.length) throw new Error('A roster study requires its declared sixteen distinct opening cases.');
  return openings.flatMap(opening => comparisons.flatMap(comparison => ['w', 'b'].map(aColor => {
    const pairId = `${comparison.id}_${opening.id}`;
    return { id: `${pairId}_${aColor}`, pairId, groupId, comparisonId: comparison.id,
      aColor, openingId: opening.id, openingMoves: [...opening.moves] };
  })));
}

let cached;
function buildPlan() {
  if (cached) return cached;
  const { GRANT_TRIALS: TRIALS, revisionProbes } = require('../../src/balance-designs-roster-study');
  const context = require('./roster-study-context').readContext();
  if (!isDeepStrictEqual(context.settings, SETTINGS)) throw new Error('The frozen roster protocol differs from its declared search settings.');
  const bodies = releaseBodies();
  const groups = TRIALS.map(trial => {
    const id = `l${trial.level}-${trial.key}`, searchPrior = context.priors[trial.id];
    if (!searchPrior) throw new Error('A declared grant movement has no frozen search prior.');
    const grantArmy = { upgrades: {}, remove: [], reserve: [{ id: trial.id, count: 1 }] };
    const registryDefinition = { schemaVersion: 3, comparisons: bodies.map((body, index) => ({
      id: `catalog-${index + 1}`, armyA: grantArmy, armyB: boardArmy([body]),
    })) };
    const registry = createDesignRegistry(registryDefinition);
    if (registry.definitions.length !== 16 || registry.definitions.filter(body => body.placement === 'reserve').length !== 1) throw new Error('Each grant group needs fifteen board definitions and one finite grant.');
    const evaluation = { pieceValues: Object.fromEntries([...bodies.map(body => [body.id, body.prior]), [trial.id, searchPrior]]) };
    const base = compileGatedProfile(registry, evaluation);
    const profile = { ...base, capabilityProbes: [...base.capabilityProbes, ...revisionProbes(base)] };
    const comparisons = packages(trial.level).map(row => {
      if (row.pieces.reduce((sum, body) => sum + body.level, 0) !== trial.level) throw new Error('A grant opponent has a different upgrade budget.');
      const board = boardArmy(row.pieces);
      return { id: 'c' + sha([ID, trial.id, board]).slice(0, 20), groupId: id, kind: row.kind,
        label: `${trial.label} versus ${row.pieces.map(body => body.label).join(' + ')}`,
        boardLabel: row.pieces.map(body => body.label).join(' + '), boardPieces: row.pieces,
        boardArmy: board, grantArmy, upgradePoints: trial.level };
    });
    const schedule = scheduleComparisons(ID, id, comparisons, context.openings);
    return { id, grant: { ...trial, cost: trial.level, searchPrior, priorStatus: 'frozen-native-movement-heuristic' },
      registryDefinition, registry, profile, comparisons, schedule };
  });
  const schedule = groups.flatMap(group => group.schedule);
  if (groups.length !== 17 || groups.some(group => group.comparisons.length !== 5 || group.schedule.length !== 160)
    || schedule.length !== 2720 || new Set(schedule.map(game => game.id)).size !== schedule.length) throw new Error('The large grant roster schedule changed or repeats games.');
  const declaration = { schemaVersion: 1, format: FORMAT, id: ID,
    question: 'Compare the seventeen corrected INI grant designs at trial costs one through nine against fixed equal-cost board packages over a new shared casebook.',
    roster: { id: release.ID, bodies }, sources: [roster.getRosterReceipt(), roster.getValueReceipt(), context.source],
    settings: SETTINGS, policy: POLICY, openings: context.openings,
    openingProtocol: { forcedPliesByCase: Object.fromEntries(context.openings.map(row => [row.id, row.moves.length])),
      ordinaryPawnMovesOnly: true, preserveAllGateRights: true, preserveReserve: true,
      declaration: 'The schedule defines collection prefixes. The reused physical deployment policy retains its old pilot zero-prefix metadata, which does not set this study casebook.' },
    valuePolicy: 'Board opponents retain roster-005 MG/EG priors. Each grant movement uses a frozen native automatic search prior from the corrected INI receipt, manually applied to every capture/evaluation table for both colors. These are controlled engine values, not fitted material strengths or approved costs.',
    opponentPolicy: 'Five selected single upgrades at costs 1-3; cyclic L1+L3, L2+L3 and L3+L3 packages at costs 4-6; cyclic distinct-family L1+L3+L3, L2+L3+L3 and L3+L3+L3 at costs 7-9. Each family has equal appearance coverage within its basket. These samples are not every legal equal-cost army.',
    placementPolicy: 'Relative White homes c2/b1/c1/a1/d1 for pawn/knight/bishop/rook/queen. Cyclic packages use distinct families, so no extra queen or third minor/rook is required. Black mirrors the homes. Placements are fixed rather than independent samples.',
    openingPolicy: 'Sixteen newly declared shared pawn-only prefixes. They preserve pockets, ordinary royal kings and every back-rank development gate; no forced upgrade move, capture or check is permitted. Previous study cases and outcomes remain independent and are not relabeled or automatically pooled.',
    groups, schedule, comparisonCount: 85, scheduledGames: schedule.length };
  cached = freeze({ ...declaration, hash: sha(declaration) }); return cached;
}

module.exports = { FORMAT, ID, SETTINGS, HOME, FAMILIES, boardArmy, packages, releaseBodies, scheduleComparisons, buildPlan };
