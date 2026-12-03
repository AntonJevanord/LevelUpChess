'use strict';

const source = require('../experiments/designs/grant-six-followup-001.json');
const previous = require('./balance-designs-roster-revision');
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const TRIALS = freeze(source.trials);
const previousIds = new Set(previous.NEW_DEFINITIONS.map(row => row.id));
const NEW_DEFINITIONS = freeze([...previous.NEW_DEFINITIONS, ...TRIALS.filter(row => !previousIds.has(row.id)).map(trial => ({
  id: trial.id, family: 'king', level: 6, revision: 1, movement: trial.movement,
  legacyType: trial.legacyType, legacySlot: trial.legacySlot, placement: 'reserve',
  roles: { pawn: false, castlingRook: false, enPassant: false }, inheritLegacyProbes: false,
}))]);

// Rank 2 already has the previous movement probes. Append these only for the
// four new semantic definitions, keeping its existing profile byte-for-byte.
function followupProbes(profile) {
  const { placementFromMap } = require('./profile-fen');
  const ids = new Set(TRIALS.filter(row => !previousIds.has(row.id)).map(row => row.id)), probes = [];
  const reflect = square => square[0] + (9 - Number(square[1]));
  const swap = piece => piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase();
  for (const [letter, body] of Object.entries(profile.definitionsByLetter || {})) {
    if (!ids.has(body.id)) continue;
    const frames = [
      ['clear movement', { a1: 'K', h7: 'k', d4: letter.toUpperCase() }],
      ['adjacent blockers', { a1: 'K', h7: 'k', d4: letter.toUpperCase(),
        c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' }],
      ['jump captures and blocked rays', { a1: 'K', h7: 'k', d4: letter.toUpperCase(),
        d5: 'P', d7: 'p', b3: 'p', b5: 'p', a3: 'p', a5: 'p', g3: 'p', g5: 'p',
        a4: 'p', g4: 'p', c2: 'p', e2: 'p', c6: 'p', e6: 'p', c5: 'p', e5: 'p', d3: 'p' }],
    ];
    for (const [name, pieces] of frames) for (const black of [false, true]) {
      const map = new Map(Object.entries(pieces).map(([square, piece]) => black ? [reflect(square), swap(piece)] : [square, piece]));
      probes.push({ name: `${body.id}: ${black ? 'Black' : 'White'} ${name}`,
        fen: `${placementFromMap(map)} ${black ? 'b' : 'w'} - - 0 1` });
    }
  }
  return probes;
}
module.exports = { TRIALS, NEW_DEFINITIONS, followupProbes };
