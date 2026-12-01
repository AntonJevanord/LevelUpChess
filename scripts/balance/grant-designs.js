'use strict';

// Movement candidates only. These are not registered release pieces, purchase
// levels, engine search priors or material estimates. K is nonroyal here.
const DESIGNS = [
  ['ferz', 'Diagonal step', 'F', 'leaper'],
  ['wazir', 'Orthogonal step', 'W', 'leaper'],
  ['dabbaba', 'Orthogonal two-square jump', 'D', 'leaper'],
  ['knight', 'Knight', 'N', 'leaper'],
  ['bishop', 'Bishop', 'B', 'rider'],
  ['rook', 'Rook', 'R', 'rider'],
  ['queen', 'Queen', 'Q', 'rider'],
  ['man', 'Nonroyal king steps', 'K', 'leaper'],
  ['camel', 'Camel', 'C', 'leaper'],
  ['forward-man', 'Three forward king steps', 'fFfW', 'leaper'],
  ['forward-knight', 'Four forward knight jumps', 'fhN', 'leaper'],
  ['alternating-half-knight', 'Tall backward and wide forward knight jumps', 'bNfsN', 'leaper'],
  ['diagonal-side-step', 'Diagonal and sideways steps', 'FsW', 'leaper'],
  ['king-knight', 'Nonroyal king and knight', 'KN', 'leaper'],
  ['vertical-diagonal-wide-knight', 'Vertical/diagonal steps and wide knight jumps', 'vWFsN', 'leaper'],
  ['forward-quarter-knight-back-bishop', 'Two wide forward jumps and backward bishop rays', 'fsNbB', 'compound'],
  ['forward-half-knight-back-bishop', 'Four forward jumps and backward bishop rays', 'fhNbB', 'compound'],
  ['wide-half-knight-back-bishop', 'Four wide jumps and backward bishop rays', 'sNbB', 'compound'],
].map(([id, label, movement, kind]) => Object.freeze({ id, label, movement, kind, royal: false }));
Object.freeze(DESIGNS);

const ALIASES = Object.freeze({ fsNbN: 'alternating-half-knight' });
const NOTATION_PROBES = Object.freeze([
  ['tall-forward', 'fN'], ['tall-backward', 'bN'], ['forward-half', 'fhN'],
  ['backward-half', 'bhN'], ['wide-both', 'sN'], ['wide-forward', 'fsN'],
  ['ignored-side-forward-order', 'sfN'], ['requested-side-forward-back-bishop', 'sfNbB'],
].map(([id, movement]) => Object.freeze({ id, movement })));
const NOTATION_NOTES = Object.freeze([
  'In the bundled engines fN/bN select two tall forward/backward jumps; fhN/bhN select four jumps in the corresponding half-board.',
  'sN selects four wide jumps. fsN selects the two wide forward jumps. bNfsN and fsNbN therefore have four jumps, not six.',
  'The sfN prefix order is ignored by the bundled engines. sfNbB consequently behaves as bB; do not silently use it for the intended compound.',
  'fsNbB adds two wide forward jumps to backward bishop rays. fhNbB or sNbB adds four knight directions to those rays.',
]);

// Proposed shared cases for a later cost-bracket screen. The completed
// initial-position pilot keeps its original schedule and is not extended here.
const OPENING_CASES = Object.freeze([
  ['start', []],
  ['open-e-pawns', ['e2e4', 'e7e5']],
  ['open-d-pawns', ['d2d4', 'd7d5']],
  ['open-g-pawns', ['g2g3', 'g7g6']],
].map(([id, moves]) => Object.freeze({ id, moves: Object.freeze(moves) })));

function getDesign(idOrMovement) {
  return DESIGNS.find(row => row.id === idOrMovement || row.movement === idOrMovement)
    || DESIGNS.find(row => row.id === ALIASES[idOrMovement]);
}

/** No-royal geometry probes, not a playable or collectible grant profile. */
function geometryConfig(rows = DESIGNS, prefix = 'grant-geometry') {
  if (!Array.isArray(rows) || !rows.length || !/^[a-z][a-z0-9-]*$/.test(prefix)
    || rows.some(row => !/^[a-z][a-z0-9-]*$/.test(row?.id || '') || !/^[a-zA-Z0-9]+$/.test(row?.movement || ''))
    || new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Choose distinct geometry candidates and a valid variant prefix.');
  return rows.map(row => `[${prefix}-${row.id}:chess]\ncustomPiece1 = a:${row.movement}\nking = -\npieceToCharTable = -\n`).join('\n');
}

module.exports = { DESIGNS, ALIASES, NOTATION_PROBES, NOTATION_NOTES, OPENING_CASES, getDesign, geometryConfig };
