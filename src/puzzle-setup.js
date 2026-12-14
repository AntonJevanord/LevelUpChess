const UCI = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;

// An optional opponent move is part of the source history, rather than an
// extra move applied after the puzzle root. Keep the original FEN and every
// move so special rights, including en passant, survive replay.
export function validatePuzzleSetup(pack) {
  for (const puzzle of pack.puzzles) {
    if (!Object.hasOwn(puzzle, 'setupMove')) continue;
    if (typeof puzzle.setupMove !== 'string' || !UCI.test(puzzle.setupMove)
      || puzzle.initialMoves.at(-1) !== puzzle.setupMove) {
      throw new Error('Puzzle pack: setup move must be the last source-history move.');
    }
  }
  return pack;
}
