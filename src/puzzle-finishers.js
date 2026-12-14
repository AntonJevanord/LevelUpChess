'use strict';

// A terminal solver node may have several equally correct mating moves.
// Check the requested move with the current rules; never trust pack metadata
// or relax a nonterminal solution choice.
function tryMatingFinisher({ game, node, goal, solverColor, uci, play }) {
  if (goal?.type !== 'mate' || !Array.isArray(node?.replies) || node.replies.length
    || game.turn() !== solverColor || game.isGameOver()) return null;
  const before = game.fen();
  let made, accepted = false;
  try {
    made = play(game, uci);
    if (!made) return null;
    accepted = game.turn() !== solverColor && game.isCheckmate();
    return accepted ? made : null;
  } finally {
    if (!accepted && made) {
      game.undo();
      if (game.fen() !== before) throw new Error('The mating-finisher check could not restore the puzzle.');
    }
  }
}

module.exports = { tryMatingFinisher };
