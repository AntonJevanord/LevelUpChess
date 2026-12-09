'use strict';

// Experimental single-bound questions for the focused material study. This
// deliberately leaves the receipt-pinned iterative material verifier alone.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { materialBalance, passProbeFen, validateMaterialTree } = require('../../src/puzzle-data');
const { ProofLimit, replayPosition, positionKey, cancelled } = require('./mate-proof');
const { inCheck, tacticalMoves } = require('./material-proof');

const METHOD = 'experimental-exact-bound-material-v1';
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const yes = cert => ({ win: true, cert });
const no = () => ({ win: false });
const unknown = () => ({ win: null });

async function proveMaterialBound({ rules, profile, initialFen, initialMoves = [], fen, solverColor,
  moves = 3, rootMoves, preferredMoves = [], pv = [], minimumGain = 200, settlePlies = 4,
  nodeLimit = 1000, timeLimitMs = 2000, maxCacheEntries = 2048, ordering = 'pv', signal,
  corroborate } = {}) {
  if (!rules?.createBoard || !Array.isArray(initialMoves)
    || !Number.isInteger(moves) || moves < 1 || moves > 3
    || !Number.isSafeInteger(minimumGain) || minimumGain < 1
    || !Number.isInteger(settlePlies) || settlePlies < 1 || settlePlies > 8
    || !Number.isSafeInteger(nodeLimit) || nodeLimit < 1
    || !Number.isSafeInteger(timeLimitMs) || timeLimitMs < 0
    || !Number.isSafeInteger(maxCacheEntries) || maxCacheEntries < 0 || maxCacheEntries > 65536
    || !['lexical', 'pv'].includes(ordering)
    || !Array.isArray(preferredMoves) || preferredMoves.length > 512 || preferredMoves.some(m => !MOVE.test(m))
    || !Array.isArray(pv) || pv.length > 64 || pv.some(m => !MOVE.test(m))
    || rootMoves !== undefined && (!Array.isArray(rootMoves) || !rootMoves.length || rootMoves.length > 512
      || new Set(rootMoves).size !== rootMoves.length || rootMoves.some(m => !MOVE.test(m)))) {
    throw new Error('Choose a valid experimental exact-bound material question.');
  }
  if (signal?.aborted) throw cancelled();
  const root = replayPosition(rules, initialFen, initialMoves), started = Date.now(), rootFen = root.board.fen();
  solverColor ||= root.board.turn();
  let baseline;
  try { baseline = materialBalance(rootFen, solverColor, profile); }
  catch (error) { root.board.dispose(); throw error; }
  const cache = new Map(), hints = new Map();
  const candidateOnly = rootMoves !== undefined, goal = { type: 'material', moves, minimumGain,
    valuePolicy: 'base-plus-level-v1', settlePlies };
  let nodes = 0, phase = 'root', currentRemaining = moves;
  const metrics = { requestedBound: moves, boundsEntered: [], coreQueries: 0, settleQueries: 0,
    coreVisits: 0, settleVisits: 0, edgeVisits: 0, otherVisits: 0, boardCreations: 1,
    cacheHits: 0, coreCacheHits: 0, settleCacheHits: 0, cacheStores: 0, maxCacheEntries,
    rootMovesConsidered: [], hintUses: 0, deeperHintUses: 0, ignoredPvTail: 0,
    maximumCoreDepth: 0, maximumSettleDepth: 0, ordering };
  const receipt = fields => ({ ...fields, method: METHOD, nodes, elapsedMs: Date.now() - started,
    candidateOnly, rootUniquenessAudited: !candidateOnly && fields.status === 'proved', minimalLengthAudited: false,
    requestedMoves: moves, rootMoves: rootMoves ? [...rootMoves] : undefined,
    metrics: { ...metrics, cacheEntries: cache.size, stoppedPhase: phase, remainingInPhase: currentRemaining },
    scope: candidateOnly
      ? 'Exact-bound strategy question with root choices restricted to the declared candidates. No uniqueness claim over omitted root moves and no minimal-length claim. All legal core defenses and strict later solver choices remain part of the question; unproven results are incomplete.'
      : 'The question ranges over every legal root move and core defense, with strict later solver choices at one exact bound. Only proved status supplies a complete winning certificate. No shorter-bound or minimal-length claim.' });
  const check = async (selectedPhase, remaining) => {
    phase = selectedPhase; currentRemaining = remaining;
    if (signal?.aborted) throw cancelled();
    nodes++;
    metrics[selectedPhase === 'core' ? 'coreVisits' : selectedPhase === 'settle' ? 'settleVisits'
      : selectedPhase === 'edge' ? 'edgeVisits' : 'otherVisits']++;
    if (nodes > nodeLimit) throw new ProofLimit('proof-node-limit');
    if (timeLimitMs && Date.now() - started >= timeLimitMs) throw new ProofLimit('proof-time-limit');
    if (nodes % 128 === 0) { await yieldTurn(); if (signal?.aborted) throw cancelled(); }
  };
  const createBoard = input => { metrics.boardCreations++; return rules.createBoard(input); };
  const gain = board => materialBalance(board.fen(), solverColor, profile) - baseline;
  const terminal = (board, keys) => Boolean(board.outcome()) || keys.filter(key => key === keys.at(-1)).length >= 3;
  const cacheKey = (kind, board, keys, remaining, atRoot = false) => {
    if (!maxCacheEntries) return null;
    const counts = new Map(); for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
    return JSON.stringify([kind, board.fen(), [...counts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0), remaining, atRoot]);
  };
  const cached = (key, kind) => {
    if (key === null || !cache.has(key)) return undefined;
    metrics.cacheHits++; metrics[kind === 'core' ? 'coreCacheHits' : 'settleCacheHits']++;
    return cache.get(key);
  };
  const store = (key, value) => {
    // A work-limit exception never reaches this function. Deterministic
    // horizon unknowns may be memoized but remain unknown, never negatives.
    if (key !== null && cache.size < maxCacheEntries) { cache.set(key, value); metrics.cacheStores++; }
    return value;
  };
  function ordered(board, subset = board.moves(), atRoot = false) {
    const list = [...subset]; if (ordering === 'lexical') return list.sort();
    const hint = hints.get(board.fen()), preferred = [...(hint ? [hint] : []), ...(atRoot ? preferredMoves : [])];
    const order = new Map(); preferred.forEach((move, i) => { if (!order.has(move)) order.set(move, i); });
    if (hint && list.includes(hint)) { metrics.hintUses++; if (!atRoot) metrics.deeperHintUses++; }
    return list.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || a.localeCompare(b));
  }
  async function after(board, move, keys, callback, remaining) {
    await check('edge', remaining); const child = createBoard(board.fen());
    try {
      if (!child.push(move)) throw new Error('Exact-bound material rules rejected a listed legal move.');
      return await callback(child, [...keys, positionKey(child)]);
    } finally { child.dispose(); }
  }
  async function settle(board, keys, remaining) {
    metrics.settleQueries++; metrics.maximumSettleDepth = Math.max(metrics.maximumSettleDepth, settlePlies - remaining);
    await check('settle', remaining);
    if (terminal(board, keys)) return no();
    const key = cacheKey('settle', board, keys, remaining), found = cached(key, 'settle');
    if (found !== undefined) return found;
    const result = await settleUncached(board, keys, remaining);
    return store(key, result);
  }
  async function settleUncached(board, keys, remaining) {
    const currentGain = gain(board), checked = inCheck(board, rules), solverTurn = board.turn() === solverColor;
    const available = ordered(board, checked ? board.moves() : tacticalMoves(board));
    const base = { fen: board.fen(), gain: currentGain };
    if (!solverTurn) {
      if (!checked && currentGain < minimumGain) return no();
      if (!available.length) return !checked && currentGain >= minimumGain ? yes({ ...base, kind: 'settled' }) : no();
      if (!remaining) return unknown();
      let unresolved = false; const replies = [];
      for (const move of available) {
        const result = await after(board, move, keys, (child, nextKeys) => settle(child, nextKeys, remaining - 1), remaining);
        if (result.win === false) return no();
        if (result.win === null) unresolved = true;
        else replies.push({ move, next: result.cert });
      }
      return unresolved ? unknown() : yes({ ...base, kind: 'defenses', replies });
    }
    if (!checked && currentGain >= minimumGain) {
      let probe;
      try {
        probe = createBoard(passProbeFen(board.fen()));
        const result = await settle(probe, [...keys, positionKey(probe)], remaining);
        if (result.win === true) return yes({ ...base, kind: 'probe', next: result.cert });
      } catch (error) {
        if (error.code === 'PUZZLE_PROOF_LIMIT' || error.name === 'AbortError') throw error;
        return unknown();
      } finally { probe?.dispose(); }
    }
    if (!remaining) return checked || available.length ? unknown() : no();
    let unresolved = false;
    for (const move of available) {
      const result = await after(board, move, keys, (child, nextKeys) => settle(child, nextKeys, remaining - 1), remaining);
      if (result.win === true) return yes({ ...base, kind: 'choice', move, next: result.cert });
      if (result.win === null) unresolved = true;
    }
    return unresolved || !checked && currentGain >= minimumGain ? unknown() : no();
  }
  async function solver(board, keys, remaining, atRoot = false) {
    metrics.coreQueries++; metrics.maximumCoreDepth = Math.max(metrics.maximumCoreDepth, moves - remaining);
    await check('core', remaining);
    if (terminal(board, keys) || board.turn() !== solverColor) return no();
    const key = cacheKey('core', board, keys, remaining, atRoot), found = cached(key, 'core');
    if (found !== undefined) return found;
    const result = await solverUncached(board, keys, remaining, atRoot);
    return store(key, result);
  }
  async function solverUncached(board, keys, remaining, atRoot) {
    const available = ordered(board, atRoot && rootMoves ? rootMoves : board.moves(), atRoot);
    let winning = 0, selected, selectedAmbiguous = false, unresolved = false;
    for (const move of available) {
      if (atRoot) metrics.rootMovesConsidered.push(move);
      const result = await after(board, move, keys, async (defender, defenderKeys) => {
        if (terminal(defender, defenderKeys)) return no();
        let uncertain = false, ambiguous = false; const replies = [];
        for (const reply of ordered(defender)) {
          const response = await after(defender, reply, defenderKeys, async (child, nextKeys) => {
            if (terminal(child, nextKeys)) return no();
            if (remaining > 1) return solver(child, nextKeys, remaining - 1);
            if (gain(child) < minimumGain) return no();
            const settled = await settle(child, nextKeys, settlePlies);
            return settled.win === true ? yes({ leaf: { fen: child.fen(), gain: gain(child), settlement: settled.cert } }) : settled;
          }, remaining);
          if (response.win === false) return no();
          if (response.win === null) uncertain = true;
          else if (response.ambiguous) ambiguous = true;
          else replies.push({ move: reply, ...(remaining > 1 ? { next: response.cert } : response.cert) });
        }
        return uncertain ? unknown() : ambiguous ? { win: true, ambiguous: true } : yes({ move, replies });
      }, remaining);
      if (result.win === null) { unresolved = true; continue; }
      if (!result.win) continue;
      if (++winning > 1) return { win: true, ambiguous: true };
      selected = result.cert; selectedAmbiguous = Boolean(result.ambiguous);
    }
    if (unresolved) return unknown();
    return winning ? selectedAmbiguous ? { win: true, ambiguous: true } : yes(selected) : no();
  }
  try {
    if (fen !== undefined && fen !== rootFen) throw new Error('Exact-bound material root differs from its replayed history.');
    if (root.board.turn() !== solverColor || root.board.outcome()) throw new Error('Exact-bound material root must be a nonterminal solver turn.');
    const legal = root.board.moves();
    if (rootMoves?.some(move => !legal.includes(move))) throw new Error('A restricted root candidate is not legal.');
    if (ordering === 'pv' && pv.length) {
      const preview = createBoard(rootFen);
      try {
        for (let index = 0; index < pv.length; index++) {
          if (preview.outcome() || !preview.moves().includes(pv[index])) { metrics.ignoredPvTail = pv.length - index; break; }
          hints.set(preview.fen(), pv[index]);
          if (!preview.push(pv[index])) throw new Error('Exact-bound PV replay rejected a listed legal move.');
        }
      } finally { preview.dispose(); }
    }
    metrics.boundsEntered.push(moves);
    const result = await solver(root.board, root.keys, moves, true);
    if (result.win === null) return receipt({ status: 'unproven', reason: 'unresolved-settling-or-core-branch' });
    if (!result.win) return receipt({ status: 'no-material-win' });
    if (result.ambiguous) return receipt({ status: 'ambiguous' });
    try { validateMaterialTree(result.cert, goal); }
    catch { return receipt({ status: 'unproven', reason: 'certificate-tree-limit' }); }
    const corroboration = typeof corroborate === 'function' ? await corroborate({ fen: rootFen, goal, solution: result.cert, signal }) : undefined;
    if (corroboration && corroboration.accepted !== true) return receipt({ status: 'unproven', reason: 'engine-corroboration-failed', corroboration });
    return receipt({ status: 'proved', goal, solution: result.cert, moves, minimumGain, baseline,
      valuePolicy: goal.valuePolicy, allLegalCoreDefenses: true, ...(corroboration ? { corroboration } : {}) });
  } catch (error) {
    if (error.code === 'PUZZLE_PROOF_LIMIT') return receipt({ status: 'unproven', reason: error.message });
    throw error;
  } finally { root.board.dispose(); }
}

module.exports = { METHOD, proveMaterialBound };
