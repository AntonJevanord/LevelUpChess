'use strict';

// A bounded puzzle-source experiment, separate from every balance campaign.
const { createHash } = require('node:crypto');
const PROFILE = require('../../src/playable-v19-gated-launch-profile.json');
const FORMAT = 'levelup-puzzle-family-plan-001';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const OPENINGS = Object.freeze([
  ['start', []], ['open-e', ['e2e4', 'e7e5']], ['open-d', ['d2d4', 'd7d5']],
  ['open-c', ['c2c4', 'c7c5']], ['quiet-e', ['e2e3', 'e7e6']],
  ['fianchetto', ['g2g3', 'g7g6']],
  ['e-d', ['e2e4', 'e7e5', 'd2d3', 'd7d6']],
  ['d-e', ['d2d4', 'd7d5', 'e2e3', 'e7e6']],
].map(([id, moves]) => Object.freeze({ id, moves: Object.freeze(moves) })));
const COHORTS = Object.freeze([
  ...[4, 8, 12, 16, 20].map(skill => ({ id: `equal-${skill}`, label: `Skill ${skill} / ${skill}`, skillA: skill, skillB: skill, orientations: ['w'] })),
  ...[4, 8, 12, 16].map(skill => ({ id: `mixed-${skill}-20`, label: `Skill ${skill} versus 20`, skillA: skill, skillB: 20, orientations: ['w', 'b'] })),
].map(row => Object.freeze({ ...row, orientations: Object.freeze(row.orientations) })));
const HOMES = Object.freeze({ pawn: ['a2', 'b2', 'c2', 'd2', 'e2', 'f2', 'g2', 'h2'],
  knight: ['b1', 'g1'], bishop: ['c1', 'f1'], rook: ['a1', 'h1'], queen: ['d1'] });
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
function targets(profile = PROFILE) {
  return profile.registry.definitions.filter(body => HOMES[body.family]).map(body => ({
    ...body, name: profile.presentation?.[body.id]?.name || body.id,
  }));
}
function buildPlan(request = 'Pegasus', profile = PROFILE) {
  if (typeof request !== 'string' || !request.trim()) throw new Error('Choose a named board upgrade for puzzle collection.');
  const target = targets(profile).find(row => row.id === request || row.name.toLowerCase() === request.toLowerCase());
  if (!target) throw new Error('Choose a board upgrade in the Seirawan launch roster; grants need a separate puzzle baseline.');
  const army = { upgrades: Object.fromEntries(HOMES[target.family].map(square => [square, target.id])), remove: [], reserve: [] };
  const id = `puzzle-family-${target.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-v20-001`;
  const units = [], schedule = [];
  for (const cohort of COHORTS) for (const opening of OPENINGS) {
    const unitId = `${cohort.id}_${opening.id}`;
    const games = cohort.orientations.map(aColor => ({
      id: `${unitId}_${aColor}`, unitId, cohortId: cohort.id, openingId: opening.id,
      openingMoves: [...opening.moves], aColor,
      whiteStrength: { skill: aColor === 'w' ? cohort.skillA : cohort.skillB },
      blackStrength: { skill: aColor === 'b' ? cohort.skillA : cohort.skillB },
    }));
    schedule.push(...games); units.push({ id: unitId, gameIds: games.map(game => game.id) });
  }
  units.sort((a, b) => hash([id, a.id]).localeCompare(hash([id, b.id])));
  const declaration = { schemaVersion: 1, format: FORMAT, id, purpose: 'puzzle-only',
    target: { id: target.id, name: target.name, family: target.family, level: target.level, movement: target.movement },
    profile, army, openings: OPENINGS, cohorts: COHORTS,
    settings: { nodes: 20000, threads: 1, hashMb: 32, maxPlies: 400 },
    policy: 'Both sides replace every starting piece of the selected family. No reserves, extra pieces or balance result are created. Shared pawn prefixes diversify the deterministic strong cohort; weaker Skill Level play can still be stochastic. Prefix plies are excluded by puzzle mining. Game-generation strength is separate from strong screening and proof.',
    upgradedPiecesPerSide: HOMES[target.family].length, totalUpgradedPieces: 2 * HOMES[target.family].length,
    scheduledGames: schedule.length, units, schedule };
  if (schedule.length !== 104 || units.length !== 72 || new Set(schedule.map(row => row.id)).size !== 104) throw new Error('Puzzle family pilot coverage changed.');
  return freeze({ ...declaration, hash: hash(declaration) });
}
module.exports = { FORMAT, PROFILE, OPENINGS, COHORTS, HOMES, targets, buildPlan };
