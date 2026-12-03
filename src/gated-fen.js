'use strict';

// Some Seirawan WASM positions serialize an empty rights field after the
// final castling rook is captured. Repair that specific native output only;
// callers must still validate supplied FENs before constructing a board.
function canonicalGatedFen(serialized) {
  if (typeof serialized !== 'string') return serialized;
  return serialized.replace(/^(\S+ [wb])  (-|(?:[a-h][1-8])+)( \d+ [1-9]\d*)$/, '$1 - $2$3');
}

// Old owned collectors retain their exact rules and histories. Adapt their
// serialization for new analysis without editing the captured source runtime.
function canonicalGatedRules(rules) {
  return {
    ...rules,
    createBoard(fen) {
      const board = rules.createBoard(fen);
      return { ...board, fen: () => canonicalGatedFen(board.fen()) };
    },
    startingFen(...args) { return canonicalGatedFen(rules.startingFen(...args)); },
  };
}

module.exports = { canonicalGatedFen, canonicalGatedRules };
