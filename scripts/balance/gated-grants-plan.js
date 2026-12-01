'use strict';

// A new research context: one gated grant versus equal-cost board packages.
// This declaration does not alter the playable roster or any earlier result.
const { createHash } = require('node:crypto');
const release = require('../../src/release-roster-v19');
const roster = require('../../src/designs-v19-expanded');
const { getDesign } = require('../../src/design-catalog');
const { createDesignRegistry } = require('./design-registry');
const { GRANTS, POLICY, compileGatedProfile } = require('./grant-gating');

const FORMAT = 'levelup-gated-grants-pilot-plan-001';
const ID = 'gated-grants-pilot-001';
const SETTINGS = Object.freeze({ nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
const HOME = Object.freeze({ pawn: 'c2', knight: 'b1', bishop: 'c1', rook: 'a1', queen: 'd1' });
const HOMES = Object.freeze({ pawn: Object.freeze(['c2', 'e2']), knight: Object.freeze(['b1', 'g1']),
  bishop: Object.freeze(['c1', 'f1']), rook: Object.freeze(['a1', 'h1']) });
const EXTRA_PRIORS = Object.freeze({
  4: Object.freeze({ mg: 751, eg: 847 }),
  5: Object.freeze({ mg: 938, eg: 1058 }),
  6: Object.freeze({ mg: 1126, eg: 1270 }),
});
const COUNTS = Object.freeze([5, 19, 29, 38, 24, 14]);
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}

function validPackage(pieces) {
  return pieces.length === 1 || pieces.length === 2
    && !(pieces[0].family === 'queen' && pieces[1].family === 'queen');
}

/** Exact home choices are part of this declaration, not separate game cases.
 * Higher-tier purchases occupy the first home when two families coincide. */
function boardArmy(pieces) {
  if (!Array.isArray(pieces) || !validPackage(pieces)
    || pieces.some(piece => !release.includes(piece.id, piece.level))) throw new Error('Select a valid one- or two-piece release board package.');
  const ordered = [...pieces].sort((a, b) => b.level - a.level || a.id.localeCompare(b.id));
  const upgrades = {};
  if (ordered.length === 2 && ordered[0].family === ordered[1].family) {
    const homes = HOMES[ordered[0].family];
    if (!homes) throw new Error('This family has no second ordinary starting home.');
    ordered.forEach((piece, index) => { upgrades[homes[index]] = piece.id; });
  } else for (const piece of ordered) upgrades[HOME[piece.family]] = piece.id;
  return { upgrades, remove: [], reserve: [] };
}

function packages() {
  const rows = [];
  const single = level => release.tier(level).forEach(piece => rows.push({ kind: `single-l${level}`, pieces: [piece] }));
  const pairs = (one, two) => {
    const first = release.tier(one), second = release.tier(two);
    for (let a = 0; a < first.length; a++) for (let b = one === two ? a : 0; b < second.length; b++) {
      const pieces = [first[a], second[b]];
      if (validPackage(pieces)) rows.push({ kind: `pair-l${one}-l${two}`, pieces });
    }
  };
  single(1); single(2); single(3);
  pairs(1, 1); pairs(1, 2); pairs(2, 2); pairs(1, 3); pairs(2, 3); pairs(3, 3);
  return rows;
}

let cached;
function buildPlan() {
  if (cached) return cached;
  require('./v19-panel-expanded-plan').verifyFrozenInputs();
  const bodies = release.BODIES.map(body => {
    const source = roster.ALL_BODIES.find(row => row.id === body.id), design = getDesign(body.id);
    if (!source || !design || design.family !== body.family || design.level !== body.level
      || design.placement !== 'replace' || source.movement !== design.movement) throw new Error('The proposed board roster does not match its frozen tested designs.');
    return { ...body, movement: design.movement, prior: source.prior };
  });
  const candidates = packages();
  const groups = GRANTS.map(grant => {
    const id = `g${grant.cost}`;
    const searchPrior = grant.knownSearchPrior || EXTRA_PRIORS[grant.cost];
    const grantArmy = { upgrades: {}, remove: [], reserve: [{ id: grant.id, count: 1 }] };
    // Registry construction is deliberately separate from the played basket.
    // All groups have the same fifteen board types plus this one grant, even
    // when a low-cost basket does not use the higher-tier types on the board.
    const registryDefinition = { schemaVersion: 3, comparisons: bodies.map((body, index) => ({
      id: `catalog-${index + 1}`, armyA: grantArmy, armyB: boardArmy([body]),
    })) };
    const registry = createDesignRegistry(registryDefinition);
    const evaluation = { pieceValues: Object.fromEntries([...bodies.map(body => [body.id, body.prior]), [grant.id, searchPrior]]) };
    const profile = compileGatedProfile(registry, evaluation);
    if (registry.definitions.length !== 16 || registry.definitions.filter(body => body.family === 'king').length !== 1) throw new Error('A gated grant group must contain fifteen board definitions and one grant.');
    const comparisons = candidates.filter(row => row.pieces.reduce((sum, body) => sum + body.level, 0) === grant.cost)
      .map(row => {
        const board = boardArmy(row.pieces);
        const comparisonId = 'c' + sha([grant.id, board]).slice(0, 20);
        return { id: comparisonId, groupId: id, kind: row.kind,
          label: `${grant.label} versus ${row.pieces.map(body => body.label).join(' + ')}`,
          boardLabel: row.pieces.map(body => body.label).join(' + '),
          boardPieces: row.pieces, boardArmy: board, grantArmy, upgradePoints: grant.cost };
      });
    const schedule = comparisons.flatMap(comparison => ['w', 'b'].map(aColor => ({
      id: `${comparison.id}_${aColor}`, pairId: comparison.id, groupId: id,
      comparisonId: comparison.id, aColor, openingId: 'start', openingMoves: [],
    })));
    return { id, grant: { ...grant, searchPrior, priorStatus: grant.knownSearchPrior ? 'historical-search-prior' : 'provisional-cost-scaled-warden' },
      registryDefinition, registry, profile, comparisons, schedule };
  });
  if (groups.some((group, index) => group.comparisons.length !== COUNTS[index])) throw new Error('The gated grant comparison baskets changed.');
  const schedule = groups.flatMap(group => group.schedule);
  if (schedule.length !== 258 || new Set(schedule.map(row => row.id)).size !== schedule.length) throw new Error('The gated grant pilot schedule changed or repeats games.');
  const valuePolicy = 'Board search values retain the frozen roster-005 priors. Grant costs 1–3 retain their historical applied priors. Costs 4–6 provisionally scale Warden 563/635 by cost/3, rounded. These are controlled engine search settings, not fitted material strengths or validated grant prices.';
  const declaration = { schemaVersion: 1, format: FORMAT, id: ID,
    roster: { id: release.ID, bodies }, sources: [roster.getRosterReceipt(), roster.getValueReceipt()],
    settings: SETTINGS, policy: POLICY, valuePolicy,
    openingPolicy: 'One initial-position case, no forced opening moves. One game per physical color and comparison. Repeating this case is not independent opening evidence.',
    placementPolicy: 'Relative White homes are c2/b1/c1/a1/d1. Same-family purchases use c2/e2, b1/g1, c1/f1 or a1/h1; the higher tier occupies the first home. Home placements are not varied in this pilot.',
    groups, schedule, comparisonCount: 129, scheduledGames: schedule.length };
  cached = freeze({ ...declaration, hash: sha(declaration) });
  return cached;
}

module.exports = { FORMAT, ID, SETTINGS, HOME, HOMES, COUNTS, EXTRA_PRIORS, boardArmy, buildPlan };
