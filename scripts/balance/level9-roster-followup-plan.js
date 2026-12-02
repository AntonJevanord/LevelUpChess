'use strict';

// New movement identities and a separate fixed schedule. The earlier gold
// experiment remains intact and is not silently relabeled as these revisions.
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const release = require('../../src/release-roster-v19');
const roster = require('../../src/designs-v19-expanded');
const { createDesignRegistry } = require('./design-registry');
const { compileDesignProfile } = require('./design-profile');
const shared = require('./grant-roster-study-plan');

const FORMAT = 'levelup-level9-roster-followup-plan-001';
const ID = 'level9-roster-followup-001';
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

let cached;
function buildPlan() {
  if (cached) return cached;
  const { GOLD_TRIALS, revisionProbes } = require('../../src/balance-designs-roster-revision');
  const context = require('./roster-revision-context').readContext();
  if (!isDeepStrictEqual(context.settings, shared.SETTINGS)) throw new Error('The frozen revised L9 protocol differs from its declared settings.');
  const bodies = shared.releaseBodies();
  const groups = GOLD_TRIALS.map(trial => {
    if (trial.level !== 9 || !shared.HOME[trial.family]) throw new Error('The revised L9 screen requires five board families at nominal cost nine.');
    const id = trial.key, searchPrior = context.priors[trial.id];
    if (!searchPrior) throw new Error('A revised L9 movement has no frozen search prior.');
    const candidateArmy = { upgrades: { [shared.HOME[trial.family]]: trial.id }, remove: [], reserve: [] };
    const registryDefinition = { schemaVersion: 3, comparisons: bodies.map((body, index) => ({
      id: `catalog-${index + 1}`, armyA: candidateArmy, armyB: shared.boardArmy([body]),
    })) };
    const registry = createDesignRegistry(registryDefinition);
    if (registry.definitions.length !== 16 || registry.definitions.some(body => body.placement !== 'replace')) throw new Error('Each revised L9 profile needs fifteen reference types and one replacement.');
    const evaluation = { pieceValues: Object.fromEntries([...bodies.map(body => [body.id, body.prior]), [trial.id, searchPrior]]) };
    const base = compileDesignProfile(registry, evaluation);
    const profile = { ...base, capabilityProbes: [...base.capabilityProbes, ...revisionProbes(base)] };
    const comparisons = shared.packages(9).map(row => {
      if (row.pieces.reduce((sum, body) => sum + body.level, 0) !== 9) throw new Error('A revised L9 opponent has a different purchase budget.');
      const army = shared.boardArmy(row.pieces);
      return { id: 'c' + sha([ID, trial.id, army]).slice(0, 20), groupId: id, kind: row.kind,
        label: `${trial.label} versus ${row.pieces.map(body => body.label).join(' + ')}`,
        boardLabel: row.pieces.map(body => body.label).join(' + '), boardPieces: row.pieces,
        boardArmy: army, grantArmy: candidateArmy, upgradePoints: 9 };
    });
    const schedule = shared.scheduleComparisons(ID, id, comparisons, context.focusOpenings);
    return { id, grant: { ...trial, cost: 9, searchPrior, priorStatus: 'frozen-native-movement-heuristic' },
      registryDefinition, registry, profile, comparisons, schedule };
  });
  const schedule = groups.flatMap(group => group.schedule);
  if (groups.length !== 5 || new Set(groups.map(group => group.grant.family)).size !== 5
    || groups.some(group => group.comparisons.length !== 5 || group.schedule.length !== 160)
    || schedule.length !== 800 || new Set(schedule.map(game => game.id)).size !== schedule.length) throw new Error('The revised five-piece L9 schedule changed or repeats games.');
  const declaration = { schemaVersion: 1, format: FORMAT, id: ID, studyKind: 'board-upgrade',
    question: 'Screen five changed nominal L9 board replacements against the same fixed three-L3 opponents and sixteen cases used in the earlier gold screen.',
    roster: { id: release.ID, bodies }, sources: [roster.getRosterReceipt(), roster.getValueReceipt(), context.source],
    settings: shared.SETTINGS, policy: { ordinaryRoyalKing: true, boardReplacements: true, reserves: false, drops: false },
    openings: context.focusOpenings,
    valuePolicy: 'Reference upgrades retain roster-005 search values. Revised movements use their newly archived automatic raw MG/EG priors, explicitly applied to all capture/evaluation tables for both colors. These are controlled search settings, not fitted material strengths or approved prices. Differences from the earlier gold screen can include both movement and its declared prior; the quiet-heavy God pawn remains heuristic-sensitive.',
    opponentPolicy: 'Five unchanged cyclic distinct-family three-L3 packages, total upgrade budget nine. Each family appears three times; every package contains at most one queen. This is a fixed basket, not every legal nine-point army.',
    placementPolicy: 'Candidates replace c2/b1/c1/a1/d1 by family. Opponents use those fixed homes on three distinct families. Black mirrors the relative White homes. Ordinary material counts and royal kings remain.',
    openingPolicy: 'Reuse the earlier sixteen declared ordinary-pawn prefixes to compare changed movements on matching contexts. Every candidate has a new semantic identity, so none of these new strength games duplicates an unchanged design. Prefixes preserve royal/castling safety and do not force an upgrade move or capture. Related deliberate cases are not independent random opening samples.',
    baselineEvidence: 'Earlier outcomes supplied as aggregate reports provide descriptive context only. Original game histories for those reports were not supplied here; this declaration does not claim independent replay validation or pool their records with the new revisions.',
    groups, schedule, comparisonCount: 25, scheduledGames: schedule.length };
  cached = freeze({ ...declaration, hash: sha(declaration) }); return cached;
}

module.exports = { FORMAT, ID, buildPlan };
