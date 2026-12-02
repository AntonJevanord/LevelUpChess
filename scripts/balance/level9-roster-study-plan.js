'use strict';

const { createHash } = require('node:crypto');
const release = require('../../src/release-roster-v19');
const roster = require('../../src/designs-v19-expanded');
const { createDesignRegistry } = require('./design-registry');
const { compileDesignProfile } = require('./design-profile');
const shared = require('./grant-roster-study-plan');

const FORMAT = 'levelup-level9-roster-study-plan-001';
const ID = 'level9-roster-study-001';
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

let cached;
function buildPlan() {
  if (cached) return cached;
  const { L9_TRIALS, revisionProbes } = require('../../src/balance-designs-roster-study');
  const context = require('./roster-study-context').readContext();
  if (sha(context.settings) !== sha(shared.SETTINGS)) throw new Error('The frozen L9 protocol differs from the declared search settings.');
  const bodies = shared.releaseBodies();
  const groups = L9_TRIALS.map(trial => {
    if (trial.level !== 9 || !shared.HOME[trial.family]) throw new Error('The L9 screen requires five ordinary board families at cost nine.');
    const id = trial.key, searchPrior = context.priors[trial.id];
    if (!searchPrior) throw new Error('A level-nine movement has no frozen search prior.');
    const candidateArmy = { upgrades: { [shared.HOME[trial.family]]: trial.id }, remove: [], reserve: [] };
    const registryDefinition = { schemaVersion: 3, comparisons: bodies.map((body, index) => ({
      id: `catalog-${index + 1}`, armyA: candidateArmy, armyB: shared.boardArmy([body]),
    })) };
    const registry = createDesignRegistry(registryDefinition);
    if (registry.definitions.length !== 16 || registry.definitions.some(body => body.placement !== 'replace')) throw new Error('Each board-only L9 group needs fifteen reference types and one replacement.');
    const evaluation = { pieceValues: Object.fromEntries([...bodies.map(body => [body.id, body.prior]), [trial.id, searchPrior]]) };
    const base = compileDesignProfile(registry, evaluation);
    const profile = { ...base, capabilityProbes: [...base.capabilityProbes, ...revisionProbes(base)] };
    const comparisons = shared.packages(9).map(row => {
      if (row.pieces.reduce((sum, body) => sum + body.level, 0) !== 9) throw new Error('An L9 opponent has a different upgrade budget.');
      const army = shared.boardArmy(row.pieces);
      return { id: 'c' + sha([ID, trial.id, army]).slice(0, 20), groupId: id, kind: row.kind,
        label: `${trial.label} versus ${row.pieces.map(body => body.label).join(' + ')}`,
        boardLabel: row.pieces.map(body => body.label).join(' + '), boardPieces: row.pieces,
        boardArmy: army,
        // The shared runner's internal side-A field predates board-only use.
        // It remains an ordinary one-piece replacement with an empty reserve.
        grantArmy: candidateArmy, upgradePoints: 9 };
    });
    const schedule = shared.scheduleComparisons(ID, id, comparisons, context.openings);
    return { id, grant: { ...trial, cost: 9, searchPrior, priorStatus: 'frozen-native-movement-heuristic' },
      registryDefinition, registry, profile, comparisons, schedule };
  });
  const schedule = groups.flatMap(group => group.schedule);
  if (groups.length !== 5 || new Set(groups.map(group => group.grant.family)).size !== 5
    || groups.some(group => group.comparisons.length !== 5 || group.schedule.length !== 160)
    || schedule.length !== 800 || new Set(schedule.map(game => game.id)).size !== schedule.length) throw new Error('The five-piece L9 screen changed or repeats games.');
  const declaration = { schemaVersion: 1, format: FORMAT, id: ID, studyKind: 'board-upgrade',
    question: 'Screen the five nominal level-nine board replacements from the corrected sandbox against five equal-budget three-L3 packages.',
    roster: { id: release.ID, bodies }, sources: [roster.getRosterReceipt(), roster.getValueReceipt(), context.source],
    settings: shared.SETTINGS, policy: { ordinaryRoyalKing: true, boardReplacements: true, reserves: false, drops: false },
    openings: context.openings,
    valuePolicy: 'Reference board upgrades retain roster-005 values. Each new movement has a frozen native automatic MG/EG prior, manually applied to all capture/evaluation tables for both colors. These values are not fitted strengths. The quiet-heavy God pawn may be especially sensitive to the heuristic search policy. Level nine is the purchase cost of the upgrade, not the total material of the replacement piece.',
    opponentPolicy: 'Five cyclic distinct-family three-L3 packages, each at total upgrade cost nine. The pawn/knight/bishop/rook/queen cycle gives each family three appearances; every package has at most one queen. This is a small package screen, not every possible army.',
    placementPolicy: 'Single L9 candidates replace c2/b1/c1/a1/d1 according to family. Three-L3 opponents use those same fixed homes on distinct families. Black mirrors the relative White homes. Ordinary starting material and royal kings are retained.',
    openingPolicy: 'Sixteen new shared ordinary-pawn prefixes from the frozen source context. They do not force any upgraded piece to move, do not capture or give check, and preserve castling rights. Related deliberate cases are not independent random opening draws. Earlier study outcomes are not relabeled or automatically pooled.',
    groups, schedule, comparisonCount: 25, scheduledGames: schedule.length };
  cached = freeze({ ...declaration, hash: sha(declaration) }); return cached;
}

module.exports = { FORMAT, ID, buildPlan };
