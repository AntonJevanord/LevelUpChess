'use strict';

// A deliberately small defensive goal: keep one tracked unit out of reach of
// the opponent's very next legal capture. This is neither a material-balance
// theorem nor a claim that the unit survives later play.
const { pieceMap } = require('./profile-fen');

const METHOD = 'exhaustive-immediate-piece-rescue-v1';
const SCOPE = 'immediate-capture';
const LIMIT = 100000;
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const colorOf = letter => letter === letter.toUpperCase() ? 'w' : 'b';
function cancelled() { const error = new Error('Rescue verification cancelled.'); error.name = 'AbortError'; return error; }
function validateInput({ fen, square, solverColor, initialFen, initialMoves = [], nodeLimit = LIMIT } = {}) {
  if (typeof fen !== 'string' || fen.trim().split(/\s+/).length !== 6 || !/^[a-h][1-8]$/.test(square || '')
    || solverColor !== undefined && !['w', 'b'].includes(solverColor)
    || initialFen !== undefined && typeof initialFen !== 'string'
    || !Array.isArray(initialMoves) || initialMoves.length > 800 || initialMoves.some(move => typeof move !== 'string' || !MOVE.test(move))
    || !Number.isSafeInteger(nodeLimit) || nodeLimit < 1 || nodeLimit > LIMIT) throw new Error('Choose a valid bounded rescue position.');
  if (initialMoves.length && initialFen === undefined) throw new Error('Rescue history needs its initial position.');
  const pieces = pieceMap(fen), trackedPiece = pieces.get(square), side = fen.trim().split(/\s+/)[1];
  solverColor ||= side;
  if (!['w', 'b'].includes(solverColor) || solverColor !== side || !trackedPiece || colorOf(trackedPiece) !== solverColor
    || trackedPiece.toLowerCase() === 'k') throw new Error('Track an own nonroyal piece on the solver turn.');
  return { fen, square, solverColor, trackedPiece, initialFen: initialFen ?? fen, initialMoves: [...initialMoves], nodeLimit };
}

// Both drivers use this exact traversal. Only board construction differs:
// native rules are synchronous; the browser may initialize a variant lazily.
function* enumeration(options) {
  const input = validateInput(options), { fen, square, solverColor, trackedPiece, initialFen, initialMoves, nodeLimit } = input;
  const branches = [], goal = { type: 'rescue', moves: 1, square, scope: SCOPE };
  let nodes = 0, replyMoves = 0;
  const request = function* (position, history = false, reuse = null) {
    if (options.signal?.aborted) throw cancelled();
    if (++nodes > nodeLimit) return null;
    return yield { fen: history ? initialFen : position, moves: history ? initialMoves : [], expectedFen: position, reuse };
  };
  const result = (status, reason) => ({ status, method: METHOD, goal, fen, solverColor, trackedPiece,
    ...(reason ? { reason } : {}), legalSolverMoves: branches.length, replyMoves,
    safeMoves: branches.filter(row => row.safeFromImmediateCapture).map(row => row.move), branches,
    nodes, scope: 'One solver move, then every immediate legal opponent capture. No deeper survival, net-material, or best-play claim.' });
  const root = yield* request(fen, true);
  if (!root) return result('unproven', 'rescue-node-limit');
  try {
    if (root.fen() !== fen || root.turn() !== solverColor) throw new Error('Rescue root differs from its replayed history.');
    if (root.outcome()) return result('ineligible', 'terminal-root');
    const moves = [...root.moves()].sort();
    if (!moves.length || moves.length > 512 || new Set(moves).size !== moves.length || moves.some(move => !MOVE.test(move))) {
      throw new Error('Unsupported rescue move list.');
    }
    let unsupportedTracking = false, terminalAlternative = false;
    for (const move of moves) {
      const child = yield* request(fen, true);
      if (!child) return result('unproven', 'rescue-node-limit');
      try {
        if (!child.push(move)) throw new Error('Rescue rules rejected a listed legal move.');
        const trackedSquare = move.slice(0, 2) === square ? move.slice(2, 4) : square;
        const afterFen = child.fen(), afterPieces = pieceMap(afterFen), outcome = child.outcome();
        const branch = { move, san: root.san(move), fenAfterSolverMove: afterFen, trackedSquare,
          captures: [], safeFromImmediateCapture: false, outcomeAfterSolverMove: outcome };
        branches.push(branch);
        if (afterPieces.get(trackedSquare) !== trackedPiece) {
          // A promotion or castling rook cannot be tracked by this policy.
          // Withhold the entire position rather than treating it as a failure
          // and thereby manufacturing a unique answer among the other moves.
          branch.unsupportedTracking = true; unsupportedTracking = true; continue;
        }
        if (outcome) {
          // Checkmate, stalemate and a draw claim can all be valid alternatives
          // to saving material. They need a different goal and never justify
          // rejecting an otherwise sensible move in this narrow puzzle type.
          terminalAlternative = true; branch.terminalAlternative = true; continue;
        }
        const replies = [...child.moves()].sort();
        if (!replies.length || replies.length > 512 || new Set(replies).size !== replies.length || replies.some(reply => !MOVE.test(reply))) {
          throw new Error('Unsupported rescue reply list.');
        }
        for (const reply of replies) {
          const replySan = child.san(reply);
          replyMoves++;
          if (replySan.endsWith('#')) {
            (branch.matingReplies ||= []).push({ move: reply, san: replySan });
          }
          // SAN comes from the same trusted rules as the legal move list. A
          // noncapture cannot remove the tracked enemy unit; still enumerate
          // it, but only allocate/play a reply board for actual captures.
          if (!replySan.includes('x')) continue;
          const replyBoard = yield* request(afterFen, false, child);
          if (!replyBoard) return result('unproven', 'rescue-node-limit');
          try {
            if (!replyBoard.push(reply)) throw new Error('Rescue rules rejected a listed legal reply.');
            // Inspect the result, rather than just the destination/SAN. This
            // also catches en-passant captures of a tracked pawn.
            if (pieceMap(replyBoard.fen()).get(trackedSquare) !== trackedPiece) {
              branch.captures.push({ move: reply, san: replySan, fenAfterCapture: replyBoard.fen(),
                attacker: afterPieces.get(reply.slice(0, 2)) || null });
            }
          } finally { replyBoard.dispose(); }
        }
        branch.safeFromImmediateCapture = branch.captures.length === 0;
      } finally { child.dispose(); }
    }
    if (unsupportedTracking) return result('ineligible', 'piece-transformation-or-castling');
    if (terminalAlternative) return result('ineligible', 'terminal-alternative');
    const safeMoves = branches.filter(row => row.safeFromImmediateCapture).map(row => row.move);
    if (!safeMoves.length) return result('refuted', 'no-immediate-save');
    if (safeMoves.length > 1) return result('ambiguous', 'multiple-immediate-saves');
    if (branches.find(row => row.move === safeMoves[0]).matingReplies?.length) {
      // A narrow piece-survival goal can be technically achieved while losing
      // the game immediately. Withhold that position rather than teaching the
      // solver to prefer the saved unit over stopping checkmate.
      return result('ineligible', 'immediate-opponent-mate-after-save');
    }
    if (!branches.some(row => row.captures.length)) return result('ineligible', 'no-capturable-alternative');
    return { ...result('proved'), solution: { move: safeMoves[0], replies: [] } };
  } finally { root.dispose(); }
}

function replayBoard(board, descriptor) {
  try {
    for (const move of descriptor.moves) {
      if (board.outcome() || !board.push(move)) throw new Error('The rescue source history cannot be replayed legally.');
    }
    if (board.fen() !== descriptor.expectedFen) throw new Error('Rescue position differs from its replayed history.');
    return board;
  } catch (error) { board.dispose(); throw error; }
}
function closeGenerator(iterator, error) { try { iterator.throw(error); } catch { /* Preserve the original error. */ } }
function analyzeRescue(options = {}) {
  if (typeof options.rules?.createBoard !== 'function') throw new Error('Rescue verification requires a rules factory.');
  const iterator = enumeration(options);
  try {
    let step = iterator.next();
    while (!step.done) {
      const descriptor = step.value;
      step = iterator.next(replayBoard(descriptor.reuse?.fork ? descriptor.reuse.fork() : options.rules.createBoard(descriptor.fen), descriptor));
    }
    return step.value;
  } catch (error) { closeGenerator(iterator, error); throw error; }
}

function uciOf(move) { return move.uci || move.lan || (move.drop ? move.drop.toUpperCase() + '@' + move.to : move.from + move.to + (move.promotion || '')); }
function wrapGame(game) {
  let cachedFen, cachedRecords;
  const records = () => {
    const fen = game.fen();
    if (fen !== cachedFen) { cachedFen = fen; cachedRecords = game.moves({ verbose: true }); }
    return cachedRecords;
  };
  const view = {
    fen: () => game.fen(), turn: () => game.turn(), moves: () => records().map(uciOf),
    push(uci) {
      const move = records().find(row => uciOf(row) === uci);
      if (!move) return false;
      return Boolean(game.move(move));
    },
    san(uci) { const move = records().find(row => uciOf(row) === uci); if (!move) throw new Error('Illegal rescue SAN move.'); return move.san; },
    outcome() {
      if (game.isCheckmate()) return { result: game.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
      if (game.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
      if (game.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient-material' };
      if (game.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'threefold-repetition' };
      if (Number(game.fen().trim().split(/\s+/)[4]) >= 100) return { result: '1/2-1/2', reason: 'fifty-move-rule' };
      if (game.isDraw()) return { result: '1/2-1/2', reason: 'draw' };
      return null;
    },
    dispose() { game.dispose?.(); },
  };
  view.fork = () => {
    // The immediate-reply probe can push/undo on an already replayed game.
    // This avoids hundreds of WASM allocations and repeats of source history
    // in the browser, without skipping even one legal reply.
    const historyLength = game.history().length, beforeFen = game.fen();
    const beforeCachedFen = cachedFen, beforeCachedRecords = cachedRecords;
    let closed = false;
    return { ...view, fork: undefined, dispose() {
      if (closed) return;
      while (game.history().length > historyLength) {
        if (!game.undo()) throw new Error('Rescue reply probe could not restore its position.');
      }
      closed = true; cachedFen = beforeCachedFen; cachedRecords = beforeCachedRecords;
      if (game.fen() !== beforeFen) throw new Error('Rescue reply probe changed its parent position.');
    } };
  };
  return view;
}
async function analyzeRescueAsync(options = {}) {
  if (typeof options.createGame !== 'function' || typeof options.variant !== 'string') throw new Error('Rescue verification requires a game factory and variant.');
  const iterator = enumeration(options);
  try {
    let step = iterator.next(), visited = 0;
    while (!step.done) {
      if (++visited % 128 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      const descriptor = step.value, board = descriptor.reuse?.fork ? descriptor.reuse.fork()
        : wrapGame(await options.createGame(descriptor.fen, options.variant));
      step = iterator.next(replayBoard(board, descriptor));
    }
    return step.value;
  } catch (error) { closeGenerator(iterator, error); throw error; }
}

function compareRescueMovement(original, ordinary) {
  const complete = result => ['proved', 'ambiguous', 'refuted'].includes(result?.status) && Array.isArray(result.safeMoves);
  if (!complete(original) || !complete(ordinary)) return { classification: 'unknown', uniquenessDependsOnVariant: null,
    reason: 'Both movement analyses must complete without unsupported or terminal alternatives.' };
  return { classification: ordinary.safeMoves.length ? 'ordinary' : 'exclusive',
    uniquenessDependsOnVariant: original.safeMoves.length === 1 && ordinary.safeMoves.length > 1,
    originalSafeMoves: [...original.safeMoves], ordinarySafeMoves: [...ordinary.safeMoves],
    scope: 'Movement counterfactual at the same root. Goal dependency and uniqueness dependency are separate; no per-side causal claim.' };
}
function validateRescueCertificate(options, certificate) {
  const actual = analyzeRescue(options);
  if (actual.status !== 'proved' || JSON.stringify(actual) !== JSON.stringify(certificate)) throw new Error('The rescue certificate does not match exhaustive replay.');
  return actual;
}
async function validateRescueCertificateAsync(options, certificate) {
  const actual = await analyzeRescueAsync(options);
  if (actual.status !== 'proved' || JSON.stringify(actual) !== JSON.stringify(certificate)) throw new Error('The rescue certificate does not match exhaustive replay.');
  return actual;
}

module.exports = { METHOD, SCOPE, LIMIT, analyzeRescue, analyzeRescueAsync, compareRescueMovement,
  validateRescueCertificate, validateRescueCertificateAsync };
