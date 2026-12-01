'use strict';

// Composition counting only. Exact designs, placements, gate rights, priors,
// opening cases and executable experiment identity must be declared later.
const FAMILIES = Object.freeze(['pawn', 'knight', 'bishop', 'rook', 'queen', 'king']);
const CAPACITIES = Object.freeze({ pawn: 8, knight: 2, bishop: 2, rook: 2, queen: 1, king: 1 });
const TAG = Object.freeze({ pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' });

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}

function describe(purchases, recipe) {
  const counts = Object.fromEntries(FAMILIES.map(family => [family, 0]));
  for (const purchase of purchases) counts[purchase.family]++;
  const unavailable = FAMILIES.filter(family => counts[family] > CAPACITIES[family]);
  const key = purchases.map(({ family, level }) => TAG[family] + level).join('-');
  return { key, recipe, purchases, points: purchases.reduce((sum, row) => sum + row.level, 0),
    ...(unavailable.length ? { unavailable,
      reason: unavailable.map(family => family === 'king'
        ? 'Only one king upgrade/grant may be purchased per army.'
        : `A standard army has only ${CAPACITIES[family]} ${family} starting piece${CAPACITIES[family] === 1 ? '' : 's'}.`).join(' ') } : {}) };
}

/** Enumerate the user's particular six-point recipe, not every way to spend six.
 * Purchases identify only family and tier. Pawns may occupy up to eight homes;
 * a king-family purchase grants one gated piece and keeps the royal king. */
function enumerateSixPointArmies() {
  const all = [];
  for (const one of FAMILIES) for (const two of FAMILIES) for (const three of FAMILIES) {
    all.push(describe([{ family: one, level: 1 }, { family: two, level: 2 },
      { family: three, level: 3 }], 'one-each-level'));
  }
  for (const family of FAMILIES) {
    all.push(describe([{ family, level: 2 }, { family: 'king', level: 4 }], 'king4-plus-level2'));
    all.push(describe([{ family, level: 1 }, { family: 'king', level: 5 }], 'king5-plus-level1'));
  }
  all.push(describe([{ family: 'king', level: 6 }], 'king6'));
  const armies = all.filter(row => !row.unavailable), unavailable = all.filter(row => row.unavailable);
  const counts = Object.fromEntries(['one-each-level', 'king4-plus-level2', 'king5-plus-level1', 'king6']
    .map(recipe => [recipe, armies.filter(row => row.recipe === recipe).length]));
  return freeze({ format: 'levelup-six-point-recipe-count-001', capacity: CAPACITIES,
    scope: 'One L1 + one L2 + one L3, or K4 + one nonking L2, K5 + one nonking L1, or K6. Placements are not enumerated.',
    armies, unavailable, counts });
}

/** One unordered opponent pairing receives two physical-color games.
 * The reciprocal table cell reuses those games; it is not a second matchup. */
function matchupCounts(armyCount, { cases = 1, selfControls = 0 } = {}) {
  if (!Number.isSafeInteger(armyCount) || armyCount < 1 || !Number.isSafeInteger(cases) || cases < 1
    || ![0, 1, 2].includes(selfControls)) throw new Error('Choose a positive army/case count and zero, one or two self-control games per army and case.');
  const pairings = armyCount * (armyCount - 1) / 2;
  const competitiveGames = pairings * 2 * cases, controlGames = armyCount * selfControls * cases;
  if (![pairings, competitiveGames, controlGames, competitiveGames + controlGames].every(Number.isSafeInteger)) {
    throw new Error('The requested matchup count exceeds safe integer precision.');
  }
  return { armies: armyCount, cases, competitivePairings: pairings,
    competitiveGames, selfControlGames: controlGames, totalGames: competitiveGames + controlGames };
}

if (require.main === module) {
  const plan = enumerateSixPointArmies();
  process.stdout.write(JSON.stringify({ compositionCounts: plan.counts,
    unavailableCompositions: plan.unavailable.length,
    withoutSelfControls: matchupCounts(plan.armies.length),
    withOneSelfControl: matchupCounts(plan.armies.length, { selfControls: 1 }),
    note: plan.scope }, null, 2) + '\n');
}

module.exports = { FAMILIES, CAPACITIES, enumerateSixPointArmies, matchupCounts };
