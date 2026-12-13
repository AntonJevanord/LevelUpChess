'use strict';

// One-ply legal facts, independent of engine scores. This uses a fresh FEN
// context; it does not reconstruct pre-root repetition or prove later threats.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const METHOD = 'all-legal-one-ply-tactics-v1';
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const COLORS = new Set(['w', 'b']);
function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Tactical preflight cancelled.'), { name: 'AbortError', code: 'ABORT_ERR' });
}
function validateBoard(board) {
  if (!board || ['fen', 'turn', 'moves', 'san', 'push', 'outcome', 'dispose'].some(key => typeof board[key] !== 'function')) {
    throw new Error('Tactical preflight needs a complete rules board with SAN.');
  }
}
function inventory(board) {
  const moves = board.moves();
  if (!Array.isArray(moves) || moves.some(move => typeof move !== 'string' || !MOVE.test(move))
    || new Set(moves).size !== moves.length) throw new Error('Invalid tactical legal move inventory.');
  return [...moves];
}
function outcome(board) {
  const value = board.outcome();
  if (value != null && (typeof value !== 'object' || Array.isArray(value)
    || typeof value.reason !== 'string' || !value.reason
    || !['1-0', '0-1', '1/2-1/2'].includes(value.result))) {
    throw new Error('Unsupported tactical outcome; structured reason and result are required.');
  }
  return value == null ? null : { ...value };
}
function checked(board) {
  if (typeof board.isCheck !== 'function') return null;
  const value = board.isCheck();
  if (typeof value !== 'boolean') throw new Error('Invalid tactical check status.');
  return value;
}
function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

async function scanLegalTactics({ rules, fen, solverColor, materialBalance, profile, signal, nodeLimit = 513 } = {}) {
  if (typeof rules?.createBoard !== 'function' || typeof fen !== 'string' || !fen.trim()
    || solverColor !== undefined && !COLORS.has(solverColor)
    || materialBalance !== undefined && typeof materialBalance !== 'function'
    || !Number.isSafeInteger(nodeLimit) || nodeLimit < 1 || nodeLimit > 513) {
    throw new Error('Choose rules, a fresh FEN and a 1–513 tactical node budget.');
  }
  cancelled(signal);
  const root = rules.createBoard(fen); let boardsCreated = 1, nodes = 1;
  try {
    validateBoard(root);
    const rootFen = root.fen(), turn = root.turn(), color = solverColor || turn;
    if (!COLORS.has(turn)) throw new Error('Invalid tactical side to move.');
    const legalMoves = inventory(root), rootCheck = checked(root), rootOutcome = outcome(root), moves = [];
    const winningResult = turn === 'w' ? '1-0' : '0-1';
    let terminal = rootOutcome;
    if (!legalMoves.length && !terminal) {
      if (rootCheck === null) throw new Error('A terminal root needs check or outcome evidence.');
      terminal = rootCheck ? { reason: 'checkmate', result: turn === 'w' ? '0-1' : '1-0' }
        : { reason: 'stalemate', result: '1/2-1/2' };
    }
    if (terminal?.reason === 'checkmate' && (legalMoves.length || rootCheck === false
      || terminal.result !== (turn === 'w' ? '0-1' : '1-0'))) throw new Error('Inconsistent root checkmate outcome.');
    const receipt = (complete, reason) => ({ method: METHOD, fen: rootFen, turn, checked: rootCheck, complete,
      ...(reason ? { reason } : {}), terminal, legalMoves, moves,
      mateMoves: moves.filter(row => row.mate).map(row => row.move),
      captures: moves.filter(row => row.capture).map(row => row.move),
      checks: moves.filter(row => row.check).map(row => row.move),
      promotions: moves.filter(row => row.promotion).map(row => row.move), nodes, boardsCreated,
      scope: 'Legal one-ply facts and immediate mate over the listed moves in a fresh FEN context. Captures/checks are candidates, not proof of stable gain or a later threat. Incomplete scans cannot establish unique mate.' });
    if (terminal) return receipt(true, 'terminal-root');
    if (legalMoves.length > 512) return receipt(false, 'legal-move-limit');
    const balance = board => {
      if (!materialBalance) return null;
      const value = materialBalance(board.fen(), color, profile);
      if (!Number.isFinite(value)) throw new Error('Invalid tactical material count.');
      return value;
    };
    const baseline = balance(root), canUndo = typeof root.undo === 'function';
    for (const move of legalMoves) {
      cancelled(signal);
      if (nodes >= nodeLimit) return receipt(false, 'node-limit');
      const san = root.san(move);
      if (typeof san !== 'string' || !san.trim()) throw new Error('Rules did not supply SAN for a legal move.');
      const child = canUndo ? root : rules.createBoard(rootFen); if (!canUndo) boardsCreated++;
      let pushed = false;
      try {
        validateBoard(child); nodes++;
        if (!(pushed = Boolean(child.push(move)))) throw new Error('Rules rejected a listed legal tactical move.');
        if (!COLORS.has(child.turn()) || child.turn() === turn) throw new Error('Tactical move did not change turns.');
        const nextOutcome = outcome(child), replies = inventory(child), nextCheck = checked(child);
        const declaredMate = nextOutcome?.reason === 'checkmate';
        if (declaredMate && (nextOutcome.result !== winningResult || replies.length || nextCheck === false)) {
          throw new Error('Inconsistent tactical checkmate outcome.');
        }
        if (!replies.length && nextCheck === true && nextOutcome && !declaredMate) {
          throw new Error('Inconsistent checked terminal outcome.');
        }
        if (!replies.length && !nextOutcome && nextCheck === null) throw new Error('Terminal tactical child has no outcome evidence.');
        const mate = declaredMate || !nextOutcome && !replies.length && nextCheck === true;
        const childTerminal = nextOutcome || (!replies.length ? mate
          ? { reason: 'checkmate', result: winningResult } : { reason: 'stalemate', result: '1/2-1/2' } : null);
        const afterBalance = balance(child);
        cancelled(signal);
        moves.push({ move, san, capture: san.includes('x'), promotion: san.includes('='),
          check: nextCheck === null ? /[+#]$/.test(san) : nextCheck, mate: Boolean(mate), terminal: childTerminal,
          afterFen: child.fen(), materialDelta: afterBalance === null ? null : afterBalance - baseline, afterBalance });
      } finally {
        if (canUndo) {
          if (pushed) child.undo();
          if (child.fen() !== rootFen) throw new Error('Tactical undo did not restore the original FEN.');
        } else child?.dispose?.();
      }
      if (moves.length % 32 === 0) { await yieldTurn(); cancelled(signal); }
    }
    cancelled(signal);
    return receipt(true);
  } finally { root?.dispose?.(); }
}

function createTacticalScanner(options = {}) {
  const { maxCacheEntries = 64, ...settings } = options;
  if (typeof settings.rules?.createBoard !== 'function' || !Number.isSafeInteger(maxCacheEntries)
    || maxCacheEntries < 0 || maxCacheEntries > 1024) throw new Error('Choose rules and a bounded tactical cache.');
  const cache = new Map();
  const stats = { scanRequests: 0, scans: 0, cacheHits: 0, nodes: 0, boardsCreated: 0, evictions: 0 };
  return {
    stats,
    async scan({ fen, solverColor } = {}) {
      cancelled(settings.signal); stats.scanRequests++;
      if (typeof fen !== 'string' || !fen.trim() || solverColor !== undefined && !COLORS.has(solverColor)) throw new Error('Invalid tactical scan position.');
      const key = JSON.stringify([fen, solverColor ?? null]);
      if (cache.has(key)) { const saved = cache.get(key); cache.delete(key); cache.set(key, saved); stats.cacheHits++; return saved; }
      const result = freeze(await scanLegalTactics({ ...settings, fen, solverColor }));
      stats.scans++; stats.nodes += result.nodes; stats.boardsCreated += result.boardsCreated;
      if (maxCacheEntries) {
        cache.set(key, result);
        while (cache.size > maxCacheEntries) { cache.delete(cache.keys().next().value); stats.evictions++; }
      }
      return result;
    },
    clear() { cache.clear(); }
  };
}

module.exports = { METHOD, scanLegalTactics, createTacticalScanner };
