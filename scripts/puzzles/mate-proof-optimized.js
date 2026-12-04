'use strict';

// Experimental bounded AND/OR proof, kept separate from archived miners.
// Existence is established before the more expensive all-branch uniqueness
// audit. A proof limit is unknown, never a disproof or a cacheable result.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { pieceMap } = require('../../src/profile-fen');
const { ProofLimit, replayPosition, positionKey, cancelled } = require('./mate-proof');

async function proveMateOptimized({ rules, initialFen, initialMoves = [], fen, solverColor,
  minMoves = 1, maxMoves = 2, nodeLimit = 50000, timeLimitMs = 5000, signal,
  preferredMoves = [], pv = [], maxCacheEntries = 2048 } = {}) {
  if (!rules?.createBoard || !Array.isArray(initialMoves) || !Number.isInteger(minMoves) || !Number.isInteger(maxMoves)
    || minMoves < 1 || maxMoves < minMoves || maxMoves > 5 || !Number.isSafeInteger(nodeLimit) || nodeLimit < 1
    || !Number.isSafeInteger(timeLimitMs) || timeLimitMs < 0
    || !Array.isArray(preferredMoves) || preferredMoves.length > 512 || preferredMoves.some(move => typeof move !== 'string')
    || !Array.isArray(pv) || pv.length > 32 || pv.some(move => typeof move !== 'string')
    || !Number.isSafeInteger(maxCacheEntries) || maxCacheEntries < 0 || maxCacheEntries > 65536) {
    throw new Error('Choose a valid optimized bounded mate proof.');
  }
  const root = replayPosition(rules, initialFen, initialMoves), started = Date.now();
  const rootFen = root.board.fen(), rootKey = root.keys.at(-1), hints = new Map(), cache = new Map(), repetitions = new Map();
  for (const key of root.keys) repetitions.set(key, (repetitions.get(key) || 0) + 1);
  let nodes = 0, phase = 'existence';
  const metrics = { existenceQueries: 0, auditQueries: 0, cacheHits: 0, cacheStores: 0, boardCreations: 1, maxCacheEntries };
  const receipt = fields => ({ ...fields, nodes, elapsedMs: Date.now() - started,
    metrics: { ...metrics, cacheEntries: cache.size } });
  const check = async () => {
    if (signal?.aborted) throw cancelled();
    if (++nodes > nodeLimit) throw new ProofLimit('proof-node-limit');
    if (timeLimitMs && Date.now() - started >= timeLimitMs) throw new ProofLimit('proof-time-limit');
    if (nodes % 128 === 0) { await yieldTurn(); if (signal?.aborted) throw cancelled(); }
  };
  function createBoard(input) { metrics.boardCreations++; return rules.createBoard(input); }
  function orderedMoves(board) {
    const current = board.fen(), moves = [...board.moves()];
    const preferred = [...(hints.has(current) ? [hints.get(current)] : []), ...(current === rootFen ? preferredMoves : [])];
    const order = new Map(); preferred.forEach((move, index) => { if (!order.has(move)) order.set(move, index); });
    const pieces = pieceMap(current);
    const tactical = move => (move.length === 5 ? 2 : 0) + (move[1] !== '@' && pieces.has(move.slice(2, 4)) ? 1 : 0);
    return moves.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity)
      || tactical(b) - tactical(a) || a.localeCompare(b));
  }
  const won = outcome => outcome?.reason === 'checkmate'
    && outcome.result === (solverColor === 'w' ? '1-0' : '0-1');
  function memoKey(board, remaining) {
    if (!maxCacheEntries) return null;
    // Same placement can have different draw rights. Keep the halfmove clock
    // and every positive source/branch repetition count in the cache identity.
    const counts = [...repetitions].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    return JSON.stringify([board.fen(), remaining, counts]);
  }
  function store(key, value) {
    if (key !== null && cache.size < maxCacheEntries) { cache.set(key, value); metrics.cacheStores++; }
    return value;
  }
  async function after(board, move, callback) {
    await check();
    const child = createBoard(board.fen());
    try {
      if (!child.push(move)) throw new Error('Optimized mate proof encountered a rejected legal move.');
      const key = positionKey(child), previous = repetitions.get(key) || 0;
      repetitions.set(key, previous + 1);
      try { return await callback(child, key); }
      finally { if (previous) repetitions.set(key, previous); else repetitions.delete(key); }
    } finally { child.dispose(); }
  }
  async function matingMove(board, move) {
    await check();
    if (!board.san(move).endsWith('#')) return false;
    const child = createBoard(board.fen());
    try {
      if (!child.push(move) || !won(child.outcome())) throw new Error('Mate SAN and optimized rules outcome disagree.');
      return true;
    } finally { child.dispose(); }
  }
  async function exists(board, currentKey, remaining) {
    metrics.existenceQueries++; await check();
    const key = memoKey(board, remaining);
    if (key !== null && cache.has(key)) { metrics.cacheHits++; return cache.get(key); }
    const outcome = board.outcome();
    if (outcome) return won(outcome);
    if ((repetitions.get(currentKey) || 0) >= 3 || !remaining) return false;
    const moves = orderedMoves(board), solverTurn = board.turn() === solverColor;
    if (solverTurn && remaining === 1) {
      for (const move of moves) if (await matingMove(board, move)) return store(key, true);
      return store(key, false);
    }
    for (const move of moves) {
      const result = await after(board, move, (child, childKey) => exists(child, childKey, remaining - 1));
      if (solverTurn && result) return store(key, true);
      if (!solverTurn && !result) return store(key, false);
    }
    return store(key, !solverTurn);
  }
  const ambiguity = (board, remaining, line, moves) => ({ unique: false,
    ambiguity: { fen: board.fen(), ply: line.length, remainingPlies: remaining,
      line: [...line], movesFromRoot: [...line], winningMoves: [...moves] } });
  async function audit(board, currentKey, remaining, line = []) {
    metrics.auditQueries++; await check();
    const outcome = board.outcome();
    if (outcome && won(outcome)) return { unique: true, tree: null, distance: 0 };
    if (outcome || (repetitions.get(currentKey) || 0) >= 3 || !remaining) {
      throw new Error('Optimized existence and uniqueness audit disagree on a winning position.');
    }
    const moves = orderedMoves(board), solverTurn = board.turn() === solverColor;
    if (solverTurn) {
      let selected;
      for (const move of moves) {
        const wins = remaining === 1 ? await matingMove(board, move)
          : await after(board, move, (child, childKey) => exists(child, childKey, remaining - 1));
        if (!wins) continue;
        if (selected !== undefined) return ambiguity(board, remaining, line, [selected, move]);
        selected = move;
      }
      if (selected === undefined) throw new Error('Optimized audit found no winning solver move.');
      if (remaining === 1) return { unique: true, tree: { move: selected, replies: [] }, distance: 1 };
      const result = await after(board, selected, (child, childKey) => audit(child, childKey, remaining - 1, [...line, selected]));
      if (!result.unique) return result;
      return { unique: true, tree: { move: selected, replies: result.tree?.replies || [] }, distance: result.distance + 1 };
    }
    // Existence has already established that every defense loses. Audit all
    // of them, including weak defenses; local shortest mates are not substituted
    // for the remaining root bound when checking solver alternatives.
    const replies = []; let longest = 0;
    if (!moves.length) throw new Error('Nonterminal optimized defender position has no legal moves.');
    for (const move of moves) {
      const result = await after(board, move, (child, childKey) => audit(child, childKey, remaining - 1, [...line, move]));
      if (!result.unique) return result;
      longest = Math.max(longest, result.distance); replies.push({ move, next: result.tree });
    }
    return { unique: true, tree: { replies }, distance: longest + 1 };
  }
  try {
    solverColor ||= root.board.turn();
    if (fen !== undefined && rootFen !== fen) throw new Error('Puzzle position differs from the replayed source history.');
    if (root.board.turn() !== solverColor || root.board.outcome()) throw new Error('Puzzle root must be a nonterminal solver turn.');
    if (pv.length) {
      const preview = createBoard(rootFen);
      try {
        for (const move of pv) {
          if (signal?.aborted) throw cancelled();
          if (preview.outcome() || !preview.moves().includes(move)) break;
          hints.set(preview.fen(), move);
          if (!preview.push(move)) break;
        }
      } finally { preview.dispose(); }
    }
    for (let moves = 1; moves <= maxMoves; moves++) {
      phase = 'existence';
      if (!await exists(root.board, rootKey, moves * 2 - 1)) continue;
      if (moves < minMoves) return receipt({ status: 'too-short' });
      phase = 'uniqueness';
      const result = await audit(root.board, rootKey, moves * 2 - 1);
      if (!result.unique) return receipt({ status: 'ambiguous', ambiguity: result.ambiguity });
      return receipt({ status: 'proved', solution: result.tree, moves: Math.ceil(result.distance / 2),
        method: 'bounded-and-or-existence-and-uniqueness-v1', allLegalDefenses: true,
        uniqueness: 'one solver move mates within the remaining bound at every solver turn; slower wins outside the bound are not excluded' });
    }
    return receipt({ status: 'no-forced-mate' });
  } catch (error) {
    if (error.code === 'PUZZLE_PROOF_LIMIT') return receipt({ status: 'unproven', reason: error.message, phase });
    throw error;
  } finally { root.board.dispose(); }
}

module.exports = { proveMateOptimized };
