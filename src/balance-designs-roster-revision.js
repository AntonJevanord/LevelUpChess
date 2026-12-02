'use strict';

const source = require('../experiments/designs/roster-revision-001.json');
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const SELECTED_GRANTS = freeze(source.selectedGrants), RANK_TRIALS = freeze(source.rankTrials), GOLD_TRIALS = freeze(source.goldTrials);
const NEW_DEFINITIONS = freeze([...SELECTED_GRANTS, ...RANK_TRIALS, ...GOLD_TRIALS].map(trial => ({
  id: trial.id, family: trial.family, level: trial.level, revision: 1, movement: trial.movement,
  legacyType: trial.legacyType, legacySlot: trial.legacySlot,
  placement: trial.family === 'king' ? 'reserve' : 'replace',
  roles: { pawn: trial.family === 'pawn', castlingRook: trial.family === 'rook', enPassant: trial.family === 'pawn' },
  inheritLegacyProbes: false,
})));
function revisionProbes(profile) {
  const { placementFromMap } = require('./profile-fen');
  const ids = new Set(NEW_DEFINITIONS.map(row => row.id)), probes = [];
  const reflect = square => square[0] + (9 - Number(square[1]));
  const swap = piece => piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase();
  for (const [letter, body] of Object.entries(profile.definitionsByLetter || {})) {
    if (!ids.has(body.id)) continue;
    const frames = [
      ['clear movement', { a1: 'K', h7: 'k', d4: letter.toUpperCase() }],
      ['adjacent blockers', { a1: 'K', h7: 'k', d4: letter.toUpperCase(),
        c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' }],
      ['jump captures and blocked vertical lines', { a1: 'K', h7: 'k', d4: letter.toUpperCase(),
        d5: 'P', d7: 'p', b3: 'p', b5: 'p', a3: 'p', a5: 'p', g3: 'p', g5: 'p' }],
    ];
    if (body.movement.includes('i')) for (const rank of [1, 2, 3]) frames.push(
      [`initial region rank ${rank}`, { a1: 'K', h7: 'k', ['d' + rank]: letter.toUpperCase() }],
      [`initial blocked path rank ${rank}`, { a1: 'K', h7: 'k', ['d' + rank]: letter.toUpperCase(), ['d' + (rank + 1)]: 'P' }],
    );
    for (const [name, pieces] of frames) for (const black of [false, true]) {
      const map = new Map(Object.entries(pieces).map(([square, piece]) => black ? [reflect(square), swap(piece)] : [square, piece]));
      probes.push({ name: `${body.id}: ${black ? 'Black' : 'White'} ${name}`,
        fen: `${placementFromMap(map)} ${black ? 'b' : 'w'} - - 0 1` });
    }
  }
  return probes;
}
module.exports = { SELECTED_GRANTS, RANK_TRIALS, GOLD_TRIALS, NEW_DEFINITIONS, revisionProbes };
