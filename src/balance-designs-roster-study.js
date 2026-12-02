'use strict';

// Fixed identities for the two INI-derived studies, registered only in their
// owned overlays. The working sandbox is intentionally not read at runtime.
const source = require('../experiments/designs/roster-study-001.json');
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const GRANT_TRIALS = freeze(source.grants), L9_TRIALS = freeze(source.level9);
const NEW_DEFINITIONS = freeze([...GRANT_TRIALS, ...L9_TRIALS].map(trial => ({
  id: trial.id, family: trial.family, level: trial.level, revision: 1,
  movement: trial.movement, legacyType: trial.legacyType, legacySlot: trial.legacySlot,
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
      ['blocked paths and jump reach', { a1: 'K', h7: 'k', d4: letter.toUpperCase(),
        c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' }],
      ['enemy capture destinations', { a1: 'K', h7: 'k', d4: letter.toUpperCase(),
        b3: 'p', b5: 'p', c2: 'p', c6: 'p', e2: 'p', e6: 'p', f3: 'p', f5: 'p' }],
    ];
    if (body.movement.includes('i')) for (const rank of [1, 2, 3]) {
      frames.push([`home-region quiet reach from rank ${rank}`, { a1: 'K', h7: 'k', ['d' + rank]: letter.toUpperCase() }]);
      frames.push([`home-region forward blockers on rank ${rank}`, { a1: 'K', h7: 'k', ['d' + rank]: letter.toUpperCase(), ['d' + (rank + 1)]: 'P' }]);
    }
    for (const [name, pieces] of frames) for (const black of [false, true]) {
      const map = new Map(Object.entries(pieces).map(([square, piece]) => black ? [reflect(square), swap(piece)] : [square, piece]));
      probes.push({ name: `${body.id}: ${black ? 'Black' : 'White'} ${name}`,
        fen: `${placementFromMap(map)} ${black ? 'b' : 'w'} - - 0 1` });
    }
  }
  return probes;
}
module.exports = { TRIALS: GRANT_TRIALS, GRANT_TRIALS, L9_TRIALS, NEW_DEFINITIONS, revisionProbes };
