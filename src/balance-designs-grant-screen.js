'use strict';

// Independent, full move-and-capture grant hypotheses. These definitions are
// registered only in this experiment's owned research overlay, never live.
const TRIALS = [
  ['forward-man', 1, 'Three forward steps', 'fFfW'],
  ['ferz', 1, 'Diagonal steps', 'F'],
  ['half-knight', 1, 'Wide forward and tall backward jumps', 'fsNbN'],
  ['ferz-side', 2, 'Diagonal and sideways steps', 'FsW'],
  ['side-horse', 2, 'Sideways steps and blocked wide knight moves', 'sWsnN'],
  ['forward-knight-back-ferz', 2, 'Forward knight jumps and backward diagonal steps', 'fhNbF'],
  ['warden', 3, 'Orthogonal one- and two-square jumps', 'WD'],
  ['man', 3, 'Nonroyal king steps', 'K'],
  ['camel', 3, 'Camel jumps', 'C'],
  ['vertical-step-wide-knight', 4, 'Diagonal and vertical steps with wide knight jumps', 'FvWsN'],
  ['forward-knight-back-king-range', 4, 'Forward knight jumps and two-square backward king lines', 'fhNbK2'],
  ['grounded-knight-dabbaba', 4, 'Blocked knight and orthogonal two-square moves', 'nNnD'],
  ['knight-dabbaba', 5, 'Knight and orthogonal two-square jumps', 'ND'],
  ['knight-alfil', 5, 'Knight and diagonal two-square jumps', 'NA'],
  ['king-dabbaba', 5, 'King steps and orthogonal two-square jumps', 'KD'],
  ['king-knight', 6, 'King steps and knight jumps', 'KN'],
  ['king-dabbaba-alfil', 6, 'King steps and all two-square orthogonal/diagonal jumps', 'KDA'],
  ['knight-ferz-alfil', 6, 'Knight jumps and one- or two-square diagonal moves', 'NFA'],
].map(([key, level, label, movement]) => Object.freeze({ key, level, label, movement,
  id: `king.grant-screen-${key}@1` }));
Object.freeze(TRIALS);

const letters = [...'abcdefghijklmnopqrstuvwxyz'].filter(letter => !'pnbrqk'.includes(letter));
const NEW_DEFINITIONS = Object.freeze(TRIALS.map((trial, index) => Object.freeze({
  id: trial.id, family: 'king', level: trial.level, revision: 1,
  movement: trial.movement, legacyType: letters[index], legacySlot: index + 1,
  placement: 'reserve', roles: Object.freeze({ pawn: false, castlingRook: false, enPassant: false }),
  inheritLegacyProbes: false,
})));

function revisionProbes(profile) {
  const { placementFromMap } = require('./profile-fen');
  const ids = new Set(NEW_DEFINITIONS.map(row => row.id)), probes = [];
  const reflect = square => square[0] + (9 - Number(square[1]));
  const swap = piece => piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase();
  for (const [letter, definition] of Object.entries(profile.definitionsByLetter || {})) {
    if (!ids.has(definition.id)) continue;
    const type = letter.toUpperCase();
    const frames = [
      ['open movement', { a1: 'K', h8: 'k', d4: type }],
      ['all adjacent paths blocked by friendly pieces', { a1: 'K', h8: 'k', d4: type,
        c3: 'P', c4: 'P', c5: 'P', d3: 'P', d5: 'P', e3: 'P', e4: 'P', e5: 'P' }],
      ['orthogonal paths blocked', { a1: 'K', h8: 'k', d4: type,
        c4: 'P', d3: 'P', d5: 'P', e4: 'P' }],
      ['capture destinations and clear paths', { a1: 'K', h8: 'k', d4: type,
        b3: 'p', b5: 'p', c2: 'p', c6: 'p', e2: 'p', e6: 'p', f3: 'p', f5: 'p' }],
      ['royal safety still constrains the nonroyal grant', { d1: 'K', h8: 'k', d4: type, d8: 'r' }],
      ['knight-home activation behind starting pawns', { e1: 'K', e8: 'k', b1: type,
        a1: 'R', c1: 'B', a2: 'P', b2: 'P', c2: 'P', d2: 'P' }],
    ];
    for (const [name, pieces] of frames) for (const black of [false, true]) {
      const map = new Map(Object.entries(pieces).map(([square, piece]) => black
        ? [reflect(square), swap(piece)] : [square, piece]));
      probes.push({ name: `${definition.id}: ${black ? 'Black' : 'White'} ${name}`,
        fen: `${placementFromMap(map)} ${black ? 'b' : 'w'} - - 0 1` });
    }
  }
  return probes;
}

module.exports = { TRIALS, NEW_DEFINITIONS, revisionProbes };
