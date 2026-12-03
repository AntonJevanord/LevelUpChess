'use strict';

// The named working grant identities remain separate from historical drop
// libraries. Only the private build compiler registers these definitions.
const names = require('../experiments/designs/grant-names-001.json').grants;
const revision = require('../experiments/designs/roster-revision-001.json');
const six = require('../experiments/designs/grant-six-followup-001.json');
const release = require('./release-roster-v19');
const expanded = require('./designs-v19-expanded');
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
};
const trials = [...revision.selectedGrants, ...six.trials];
const GRANTS = freeze(names.map(name => {
  const body = trials.find(row => row.id === name.designId);
  const prior = revision.priors[body?.id] || six.priors[body?.id];
  if (!body || body.movement !== name.movement || body.level !== name.cost || !prior) throw new Error('The named gated grant declaration changed.');
  return { ...name, id: body.id, family: 'king', level: body.level, prior,
    definition: { id: body.id, family: 'king', level: body.level, revision: 1,
      movement: body.movement, legacyType: body.legacyType, legacySlot: body.legacySlot,
      placement: 'reserve', roles: { pawn: false, castlingRook: false, enPassant: false }, inheritLegacyProbes: false } };
}));
const NEW_DEFINITIONS = freeze(GRANTS.map(row => row.definition));
const BOARD = freeze(release.BODIES.map(body => {
  const recorded = expanded.ALL_BODIES.find(row => row.id === body.id);
  if (!recorded) throw new Error('A selected gated board design is missing.');
  return { ...body, prior: recorded.prior };
}));
const grantColors = ['blue', 'green', 'yellow', 'orange', 'red', 'purple', 'bronze', 'silver', 'gold'];
const library = (id, name, boards, grants, edition) => freeze({
  id, name, generation: 19, edition, gated: true, rosterRevision: 'v19-gated-001',
  designIds: [...boards.map(row => row.id), ...grants.map(row => row.id)],
  evaluation: { pieceValues: Object.fromEntries([...boards, ...grants].map(row => [row.id, row.prior])) },
  presentation: Object.fromEntries([
    ...boards.map(row => [row.id, { name: row.label, accent: ['', 'blue', 'orange', 'purple'][row.level], status: 'accepted' }]),
    ...grants.map(row => [row.id, { name: row.name, accent: grantColors[row.cost - 1], status: 'working' }]),
  ]),
  json: `src/playable-${id}-profile.json`, ini: `variants/levelup-playable-${id}.ini`,
});
const LIBRARIES = freeze([
  library('v19-gated-launch', 'Seirawan launch roster', BOARD, GRANTS.filter(row => [1, 4, 6].includes(row.cost)), 30),
  ...[1, 2, 3].map(level => library(`v19-gated-level${level}`, `Seirawan grants · level ${level} board roster`,
    BOARD.filter(row => row.level === level), GRANTS, 26 - level)),
]);
const DESCRIPTIONS = freeze({
  1: 'Move or capture one square diagonally. From either home rank, also move two clear squares forward without capturing.',
  2: 'Jump two files sideways and one rank forward, or make any backward knight jump. Also jump exactly two squares straight forward. All jumps can capture.',
  3: 'Move or capture one square orthogonally, or jump exactly two squares orthogonally.',
  4: 'Move or capture up to two clear squares straight or diagonally forward. Also make tall backward knight jumps.',
  5: 'Move or capture one square in any direction, or jump exactly two squares orthogonally.',
  6: 'Move or capture one square in any direction. Also slide any clear distance diagonally forward or straight backward.',
  7: 'Move or capture one square in any direction, or make any knight jump.',
  8: 'Move or capture along clear bishop diagonals, or make any knight jump.',
  9: 'Move or capture any clear distance along a rank, file or diagonal.',
});
module.exports = { GRANTS, BOARD, NEW_DEFINITIONS, LIBRARIES, DESCRIPTIONS };
