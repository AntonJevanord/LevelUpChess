'use strict';

// A separate policy: forced mate and its certificate cover every defense,
// while uniqueness is required only at the root and on the displayed line.
// Keeping this separate preserves the audited strict verifier and old receipts.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { pieceMap } = require('../../src/profile-fen');
const { ProofLimit, replayPosition, positionKey, cancelled } = require('./mate-proof');

const METHOD = 'bounded-mate-unique-played-line-v1';
const UNIQUENESS_POLICY = 'unique-played-line-v1';

async function proveMateLine({ rules, initialFen, initialMoves = [], fen, solverColor,
  minMoves = 1, maxMoves = 2, nodeLimit = 50000, timeLimitMs = 5000, signal,
  preferredMoves = [], pv = [], maxCacheEntries = 2048 } = {}) {
  if (!rules?.createBoard || !Array.isArray(initialMoves) || !Number.isInteger(minMoves) || !Number.isInteger(maxMoves)
    || minMoves < 1 || maxMoves < minMoves || maxMoves > 5 || !Number.isSafeInteger(nodeLimit) || nodeLimit < 1
    || !Number.isSafeInteger(timeLimitMs) || timeLimitMs < 0
    || !Array.isArray(preferredMoves) || preferredMoves.length > 512 || preferredMoves.some(move => typeof move !== 'string')
    || !Array.isArray(pv) || pv.length > 32 || pv.some(move => typeof move !== 'string')
    || !Number.isSafeInteger(maxCacheEntries) || maxCacheEntries < 0 || maxCacheEntries > 65536) {
    throw new Error('Choose a valid bounded played-line mate proof.');
  }
  const root = replayPosition(rules, initialFen, initialMoves), started = Date.now();
  const rootFen = root.board.fen(), rootKey = root.keys.at(-1), hints = new Map(), cache = new Map(), repetitions = new Map();
  for (const key of root.keys) repetitions.set(key, (repetitions.get(key) || 0) + 1);
  let nodes = 0, phase = 'existence';
  const metrics = { existenceQueries: 0, auditQueries: 0, displayQueries: 0, certificateQueries: 0,
    shortDisplayBranches: 0, cacheHits: 0, cacheStores: 0, boardCreations: 1, maxCacheEntries };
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
      if (!child.push(move)) throw new Error('Played-line mate proof encountered a rejected legal move.');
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
      if (!child.push(move) || !won(child.outcome())) throw new Error('Mate SAN and played-line rules outcome disagree.');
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
  let firstAmbiguity;
  function witness(board, remaining, prefix, moves) {
    return { fen: board.fen(), ply: prefix.length, remainingPlies: remaining,
      line: [...prefix], movesFromRoot: [...prefix], winningMoves: [...moves] };
  }
  async function winningChoice(board, remaining, prefix, unique) {
    let selected;
    for (const move of orderedMoves(board)) {
      const wins = remaining === 1 ? await matingMove(board, move)
        : await after(board, move, (child, childKey) => exists(child, childKey, remaining - 1));
      if (!wins) continue;
      if (!unique) return { move };
      if (selected !== undefined) return { ambiguity: witness(board, remaining, prefix, [selected, move]) };
      selected = move;
    }
    if (selected === undefined) throw new Error('Played-line existence and move choice disagree on a winning position.');
    return { move: selected };
  }
  async function display(board, currentKey, remaining, prefix = []) {
    metrics.auditQueries++; metrics.displayQueries++; await check();
    const outcome = board.outcome();
    if (outcome && won(outcome)) {
      if (remaining === 0) return [];
      metrics.shortDisplayBranches++;
      return null;
    }
    if (outcome || (repetitions.get(currentKey) || 0) >= 3 || !remaining) {
      throw new Error('Played-line existence and display search disagree on a winning position.');
    }
    if (board.turn() === solverColor) {
      const chosen = await winningChoice(board, remaining, prefix, true);
      if (chosen.ambiguity) {
        firstAmbiguity ||= chosen.ambiguity;
        return null;
      }
      if (remaining === 1) return [chosen.move];
      const next = await after(board, chosen.move, (child, childKey) => display(child, childKey,
        remaining - 1, [...prefix, chosen.move]));
      return next ? [chosen.move, ...next] : null;
    }
    // Existence already checked all legal replies. Here we select a full-length
    // line with unique solver decisions. Other defenses remain in the complete
    // certificate below, even if the solver has multiple wins after them.
    const moves = orderedMoves(board);
    if (!moves.length) throw new Error('Nonterminal played-line defender has no legal moves.');
    for (const move of moves) {
      const next = await after(board, move, (child, childKey) => display(child, childKey,
        remaining - 1, [...prefix, move]));
      if (next) return [move, ...next];
    }
    return null;
  }
  async function certificate(board, currentKey, remaining) {
    metrics.auditQueries++; metrics.certificateQueries++; await check();
    const outcome = board.outcome();
    if (outcome && won(outcome)) return { tree: null, distance: 0 };
    if (outcome || (repetitions.get(currentKey) || 0) >= 3 || !remaining) {
      throw new Error('Played-line existence and certificate disagree on a winning position.');
    }
    if (board.turn() === solverColor) {
      const chosen = await winningChoice(board, remaining, [], false);
      if (remaining === 1) return { tree: { move: chosen.move, replies: [] }, distance: 1 };
      const next = await after(board, chosen.move, (child, childKey) => certificate(child, childKey, remaining - 1));
      return { tree: { move: chosen.move, replies: next.tree?.replies || [] }, distance: next.distance + 1 };
    }
    const moves = orderedMoves(board), replies = []; let longest = 0;
    if (!moves.length) throw new Error('Nonterminal played-line defender has no legal moves.');
    for (const move of moves) {
      const next = await after(board, move, (child, childKey) => certificate(child, childKey, remaining - 1));
      longest = Math.max(longest, next.distance); replies.push({ move, next: next.tree });
    }
    return { tree: { replies }, distance: longest + 1 };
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
      phase = 'display-line';
      const displayLine = await display(root.board, rootKey, moves * 2 - 1);
      if (!displayLine) return receipt({ status: 'ambiguous',
        reason: firstAmbiguity?.ply === 0 ? 'ambiguous-opening' : 'no-unique-full-length-line',
        ...(firstAmbiguity ? { ambiguity: firstAmbiguity } : {}) });
      phase = 'certificate';
      const result = await certificate(root.board, rootKey, moves * 2 - 1);
      if (Math.ceil(result.distance / 2) !== moves || displayLine.length !== moves * 2 - 1) {
        throw new Error('Played-line certificate and displayed mate lengths disagree.');
      }
      return receipt({ status: 'proved', solution: result.tree, moves, displayLine,
        method: METHOD, uniquenessPolicy: UNIQUENESS_POLICY, allLegalDefenses: true,
        uniqueness: 'one solver move mates within the remaining root bound at the root and every displayed solver turn; unplayed defenses may have multiple winning solver moves' });
    }
    return receipt({ status: 'no-forced-mate' });
  } catch (error) {
    if (error.code === 'PUZZLE_PROOF_LIMIT') return receipt({ status: 'unproven', reason: error.message, phase });
    throw error;
  } finally { root.board.dispose(); }
}

module.exports = { METHOD, UNIQUENESS_POLICY, proveMateLine, proveMatePlayedLine: proveMateLine };
