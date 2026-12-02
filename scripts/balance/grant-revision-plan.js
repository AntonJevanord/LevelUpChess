'use strict';

// Shared construction for the new rank focus and selected-roster confirmation.
// Older schedules, histories and semantic definitions retain their identities.
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const release = require('../../src/release-roster-v19');
const roster = require('../../src/designs-v19-expanded');
const shared = require('./grant-roster-study-plan');
const { createDesignRegistry } = require('./design-registry');
const { compileGatedProfile, POLICY } = require('./grant-gating');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function buildGrantRevisionPlan({ id, format, question, trials, openings, context, selection }) {
  if (!Array.isArray(trials) || !trials.length || new Set(trials.map(row => row.id)).size !== trials.length
    || !isDeepStrictEqual(context.settings, shared.SETTINGS)) throw new Error('Choose distinct frozen grant trials and the declared search settings.');
  const { revisionProbes } = require('../../src/balance-designs-roster-revision');
  const bodies = shared.releaseBodies();
  const groups = trials.map(trial => {
    if (trial.family !== 'king' || !Number.isInteger(trial.level) || trial.level < 1 || trial.level > 9) throw new Error('Grant revisions require a numbered nonroyal reserve design.');
    const groupId = `l${trial.level}-${trial.key}`, searchPrior = context.priors[trial.id];
    if (!searchPrior) throw new Error(`Missing frozen search prior: ${trial.id}.`);
    const grantArmy = { upgrades: {}, remove: [], reserve: [{ id: trial.id, count: 1 }] };
    const registryDefinition = { schemaVersion: 3, comparisons: bodies.map((body, index) => ({
      id: `catalog-${index + 1}`, armyA: grantArmy, armyB: shared.boardArmy([body]),
    })) };
    const registry = createDesignRegistry(registryDefinition);
    if (registry.definitions.length !== 16 || registry.definitions.filter(body => body.placement === 'reserve').length !== 1) throw new Error('A grant revision needs fifteen reference definitions and one reserve design.');
    const evaluation = { pieceValues: Object.fromEntries([...bodies.map(body => [body.id, body.prior]), [trial.id, searchPrior]]) };
    const base = compileGatedProfile(registry, evaluation);
    const profile = { ...base, capabilityProbes: [...base.capabilityProbes, ...revisionProbes(base)] };
    const comparisons = shared.packages(trial.level).map(row => {
      const boardArmy = shared.boardArmy(row.pieces);
      if (row.pieces.reduce((sum, body) => sum + body.level, 0) !== trial.level) throw new Error('A grant opponent changed its upgrade budget.');
      return { id: 'c' + sha([id, trial.id, boardArmy]).slice(0, 20), groupId,
        kind: row.kind, label: `${trial.label} versus ${row.pieces.map(body => body.label).join(' + ')}`,
        boardLabel: row.pieces.map(body => body.label).join(' + '), boardPieces: row.pieces,
        boardArmy, grantArmy, upgradePoints: trial.level };
    });
    const schedule = shared.scheduleComparisons(id, groupId, comparisons, openings);
    return { id: groupId, grant: { ...trial, cost: trial.level, searchPrior, priorStatus: 'frozen-native-movement-heuristic' },
      registryDefinition, registry, profile, comparisons, schedule };
  });
  const schedule = groups.flatMap(group => group.schedule);
  if (groups.some(group => group.comparisons.length !== 5 || group.schedule.length !== 160)
    || new Set(schedule.map(game => game.id)).size !== schedule.length) throw new Error('A grant revision repeats a game or changes its declared coverage.');
  const declaration = { schemaVersion: 1, format, id, question,
    roster: { id: release.ID, bodies }, sources: [roster.getRosterReceipt(), roster.getValueReceipt(), context.source],
    settings: shared.SETTINGS, policy: POLICY, openings,
    openingProtocol: { forcedPliesByCase: Object.fromEntries(openings.map(row => [row.id, row.moves.length])),
      ordinaryPawnMovesOnly: true, preserveAllGateRights: true, preserveReserve: true,
      declaration: 'Scheduled openingMoves define this collection. The shared deployment policy retains its original pilot zero-prefix metadata, which does not set this study casebook.' },
    valuePolicy: 'The fifteen reference bodies retain roster-005 MG/EG priors. Unchanged grants retain their recorded movement priors; revised shapes use the frozen native static query. Every capture/evaluation table and both colors are manually verified. These are controlled search settings, not fitted material values or approved prices.',
    opponentPolicy: 'Five frozen same-cost board packages per candidate, using the selected release roster and unchanged cyclic distinct-family baskets. Cost-six candidates all face the same five two-L3 packages. Cross-cost rows do not rank grants on one unconditional strength scale.',
    placementPolicy: 'Relative White homes c2/b1/c1/a1/d1 for pawn/knight/bishop/rook/queen; Black mirrors. Distinct-family packages preserve standard starting capacities. Fixed placements are not additional independent samples.',
    openingPolicy: 'Sixteen declared shared ordinary-pawn cases preserve reserve and back-rank development rights; no forced upgraded-piece move, capture or check. Report both physical colors and each opponent/case. Related deliberate prefixes are not independent random opening draws. Previous histories remain in their original studies.',
    ...(selection ? { selection } : {}), groups, schedule,
    comparisonCount: groups.length * 5, scheduledGames: schedule.length };
  return freeze({ ...declaration, hash: sha(declaration) });
}
module.exports = { buildGrantRevisionPlan };
