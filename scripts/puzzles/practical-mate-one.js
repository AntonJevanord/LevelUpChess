'use strict';

// Optional exact mate-in-one check. No engine scores or supplied solution
// moves are used. Existing screeners and their saved identities are unchanged.
// Board outcome() must return null or {reason: string, result: '1-0' |
// '0-1' | '1/2-1/2'}. String-only outcomes require an explicit adapter.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const METHOD = 'all-legal-root-mate-one-v1';
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Mate-in-one check cancelled.'), { name: 'AbortError' });
}
function inventory(board) {
  const moves = board.moves();
  if (!Array.isArray(moves) || moves.some(move => typeof move !== 'string' || !MOVE.test(move))
    || new Set(moves).size !== moves.length) throw new Error('Invalid legal move inventory.');
  return moves;
}
function validateBoard(board) {
  if (!board || ['fen', 'turn', 'moves', 'push', 'outcome', 'dispose'].some(key => typeof board[key] !== 'function')) {
    throw new Error('A complete rules board is required.');
  }
}
function readOutcome(board) {
  const outcome = board.outcome();
  if (outcome != null && (typeof outcome !== 'object' || Array.isArray(outcome)
    || typeof outcome.reason !== 'string' || !outcome.reason
    || !['1-0', '0-1', '1/2-1/2'].includes(outcome.result))) {
    throw new Error('Unsupported outcome; structured reason and result are required.');
  }
  return outcome;
}

async function exactMateInOne(options = {}) {
  const { rules, fen, solverColor, signal, nodeLimit = 513 } = options;
  if (!rules?.createBoard || typeof fen !== 'string' || !fen.trim()
    || solverColor !== undefined && !['w', 'b'].includes(solverColor)
    || !Number.isSafeInteger(nodeLimit) || nodeLimit < 1 || nodeLimit > 513
    || Object.hasOwn(options, 'initialMoves') || Object.hasOwn(options, 'initialFen')) {
    throw new Error('Choose a fresh root FEN and a 1–513 node budget; source-history replay is not supported.');
  }
  cancelled(signal);
  const root = rules.createBoard(fen);
  try {
    validateBoard(root);
    const rootFen = root.fen(), color = solverColor || root.turn();
    if (!['w', 'b'].includes(color) || root.turn() !== color || readOutcome(root)) {
      throw new Error('Mate-in-one root must be a nonterminal solver turn.');
    }
    const legal = inventory(root), winningResult = color === 'w' ? '1-0' : '0-1';
    if (!legal.length) throw new Error('Mate-in-one root has no legal moves.');
    const matingMoves = [], examined = []; let nodes = 1;
    const receipt = (status, complete, reason) => ({ method: METHOD, status, complete,
      ...(reason ? { reason } : {}), rootFen, solverColor: color, legalMoveCount: legal.length,
      examinedMoves: examined, matingMoves, nodes,
      scope: 'All legal root moves checked for immediate checkmate in a fresh FEN rules context. No pre-root repetition/history or longer-mate claim.' });
    if (legal.length > 512) return receipt('inconclusive', false, 'legal-move-limit');
    for (const move of legal) {
      cancelled(signal);
      if (nodes >= nodeLimit) return receipt('inconclusive', false, 'node-limit');
      const child = rules.createBoard(rootFen); nodes++;
      try {
        validateBoard(child);
        if (!child.push(move)) throw new Error('Rules rejected a listed legal move.');
        if (child.turn() === color || !['w', 'b'].includes(child.turn())) throw new Error('Solver move did not change turns.');
        const outcome = readOutcome(child), replies = inventory(child);
        const checked = typeof child.isCheck === 'function' ? child.isCheck() : undefined;
        if (checked !== undefined && typeof checked !== 'boolean') throw new Error('Invalid check status.');
        const declaredMate = outcome?.reason === 'checkmate';
        if (declaredMate && (outcome.result !== winningResult || replies.length || checked === false)) {
          throw new Error('Inconsistent checkmate outcome.');
        }
        if (!replies.length && checked === true && outcome && !declaredMate) {
          throw new Error('Inconsistent checked terminal outcome.');
        }
        if (!replies.length && !declaredMate && checked === undefined && !outcome?.reason) {
          throw new Error('Terminal position has no check or outcome evidence.');
        }
        if (declaredMate || !outcome && !replies.length && checked === true) matingMoves.push(move);
        examined.push(move);
      } finally { child?.dispose?.(); }
      if (examined.length % 32 === 0) { await yieldTurn(); cancelled(signal); }
    }
    return receipt(matingMoves.length === 1 ? 'unique-mate-in-one'
      : matingMoves.length > 1 ? 'ambiguous-mate-in-one' : 'no-mate-in-one', true);
  } finally { root?.dispose?.(); }
}

module.exports = { METHOD, exactMateInOne };
