'use strict';

// Proposed board release selection. This does not alter any playable library,
// frozen reference, purchase price, grant policy or historical experiment.
const TIERS = [
  { level: 1, bodies: [
    ['Strider', 'pawn.blue@5', 'pawn'],
    ['Cavalier', 'knight.wazzap@1', 'knight'],
    ['Acolyte', 'bishop.blue@3', 'bishop'],
    ['Halberdier', 'rook.blue@3', 'rook'],
    ['Duchess', 'queen.level1-wide-forward-knight@1', 'queen'],
  ] },
  { level: 2, bodies: [
    ['Flanker', 'pawn.rank-current@1', 'pawn'],
    ['Nightrider', 'knight.nightrider-level2@1', 'knight'],
    ['Prelate', 'bishop.orange@2', 'bishop'],
    ['Wayfarer', 'rook.orange@2', 'rook'],
    ['Matriarch', 'queen.level2-side-knight-side-dabbaba-alfil@1', 'queen'],
  ] },
  { level: 3, bodies: [
    ['Ranger', 'pawn.purple@13', 'pawn'],
    ['Pegasus', 'knight.level3-nad@1', 'knight'],
    ['Crusader', 'bishop.purple@13', 'bishop'],
    ['Vanguard', 'rook.purple@10', 'rook'],
    ['Amazon', 'queen.purple@1', 'queen'],
  ] },
].map(tier => Object.freeze({ level: tier.level, bodies: Object.freeze(tier.bodies.map(([label, id, family]) => Object.freeze({ label, id, family, level: tier.level }))) }));
Object.freeze(TIERS);
const BODIES = Object.freeze(TIERS.flatMap(tier => tier.bodies));
const ID = 'proposed-release-board-v19-001';
const includes = (id, level) => BODIES.some(body => body.id === id && (level === undefined || body.level === level));
const tier = level => TIERS.find(row => row.level === Number(level))?.bodies;
const selected = row => includes(row.designL1 || row.level1_id, 1)
  && includes(row.designL2 || row.level2_id, 2) && includes(row.designL3 || row.level3_id, 3);
module.exports = { ID, TIERS, BODIES, includes, tier, selected };
