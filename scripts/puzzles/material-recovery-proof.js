'use strict';

// A separately versioned bounded material policy. Solver recoveries may be
// non-capturing, and defensive checks remain obligations during settlement.
// The archived verifiers and their owned-run fingerprints stay unchanged.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { materialBalance, passProbeFen, MATERIAL_POLICY } = require('../../src/puzzle-data');
const { pieceMap } = require('../../src/profile-fen');
const { ProofLimit, replayPosition, positionKey, cancelled } = require('./mate-proof');
const { inCheck } = require('./material-proof');

const METHOD = 'exact-bound-material-recovery-v1';
const POLICY = 'legal-solver-recovery-check-defenses-v1';
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const yes = cert => ({ win: true, cert });
const no = () => ({ win: false });
const unknown = () => ({ win: null });

function validateRecoveryTree(tree, goal) {
  if (goal?.type !== 'material' || goal.settlingPolicy !== POLICY || goal.valuePolicy !== MATERIAL_POLICY
    || !Number.isInteger(goal.moves) || goal.moves < 1 || goal.moves > 3
    || !Number.isSafeInteger(goal.minimumGain) || goal.minimumGain < 1 || goal.minimumGain > 100000
    || !Number.isInteger(goal.settlePlies) || goal.settlePlies < 1 || goal.settlePlies > 8) throw new Error('Invalid material recovery goal.');
  let count = 0;
  const move = value => { if (typeof value !== 'string' || !MOVE.test(value)) throw new Error('Invalid recovery certificate move.'); };
  const entered = (node, depth) => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || ++count > 10000 || depth > 24) throw new Error('Recovery certificate tree limit.');
  };
  function replies(list, visit) {
    if (!Array.isArray(list) || !list.length || list.length > 512) throw new Error('Invalid recovery certificate defenses.');
    const seen = new Set();
    for (const reply of list) { move(reply?.move); if (seen.has(reply.move)) throw new Error('Duplicate recovery defense.'); seen.add(reply.move); visit(reply); }
  }
  function settlement(node, remaining, depth) {
    entered(node, depth);
    if (typeof node.fen !== 'string' || node.fen.length > 512 || !Number.isSafeInteger(node.gain)) throw new Error('Invalid recovery settlement position.');
    pieceMap(node.fen);
    if (node.kind === 'settled') return;
    if (node.kind === 'probe') { settlement(node.next, remaining, depth + 1); return; }
    if (!remaining) throw new Error('Recovery certificate exceeds its settling bound.');
    if (node.kind === 'choice' || node.kind === 'recovery') { move(node.move); settlement(node.next, remaining - 1, depth + 1); return; }
    if (node.kind !== 'defenses') throw new Error('Invalid recovery settlement kind.');
    replies(node.replies, reply => settlement(reply.next, remaining - 1, depth + 1));
  }
  function core(node, remaining) {
    entered(node, 0); move(node.move);
    replies(node.replies, reply => {
      if (Boolean(reply.next) === Boolean(reply.leaf)) throw new Error('Invalid recovery core branch.');
      if (reply.next) { if (remaining <= 1) throw new Error('Recovery core exceeds its bound.'); core(reply.next, remaining - 1); }
      else {
        if (remaining !== 1 || typeof reply.leaf.fen !== 'string' || !Number.isSafeInteger(reply.leaf.gain)) throw new Error('Invalid recovery core leaf.');
        pieceMap(reply.leaf.fen); settlement(reply.leaf.settlement, goal.settlePlies, 0);
      }
    });
  }
  core(tree, goal.moves); return { nodes: count };
}

async function proveMaterialRecovery({ rules, profile, initialFen, initialMoves = [], fen, solverColor,
  moves = 3, rootMoves, preferredMoves = [], pv = [], minimumGain = 200, settlePlies = 4,
  nodeLimit = 10000, timeLimitMs = 0, maxCacheEntries = 2048, ordering = 'pv', signal,
  corroborate } = {}) {
  if (!rules?.createBoard || !Array.isArray(initialMoves)
    || !Number.isInteger(moves) || moves < 1 || moves > 3
    || !Number.isSafeInteger(minimumGain) || minimumGain < 1 || minimumGain > 100000
    || !Number.isInteger(settlePlies) || settlePlies < 1 || settlePlies > 8
    || !Number.isSafeInteger(nodeLimit) || nodeLimit < 1
    || !Number.isSafeInteger(timeLimitMs) || timeLimitMs < 0
    || !Number.isSafeInteger(maxCacheEntries) || maxCacheEntries < 0 || maxCacheEntries > 65536
    || !['lexical', 'pv'].includes(ordering)
    || !Array.isArray(preferredMoves) || preferredMoves.length > 512 || preferredMoves.some(m => !MOVE.test(m))
    || !Array.isArray(pv) || pv.length > 64 || pv.some(m => !MOVE.test(m))
    || rootMoves !== undefined && (!Array.isArray(rootMoves) || !rootMoves.length || rootMoves.length > 512
      || new Set(rootMoves).size !== rootMoves.length || rootMoves.some(m => !MOVE.test(m)))) {
    throw new Error('Choose a valid exact-bound material recovery question.');
  }
  if (signal?.aborted) throw cancelled();
  const root = replayPosition(rules, initialFen, initialMoves), started = Date.now(), rootFen = root.board.fen();
  solverColor ||= root.board.turn();
  let baseline;
  try { baseline = materialBalance(rootFen, solverColor, profile); }
  catch (error) { root.board.dispose(); throw error; }
  const cache = new Map(), hints = new Map();
  const moveFactsCache = new WeakMap();
  const candidateOnly = rootMoves !== undefined, goal = { type: 'material', moves, minimumGain,
    valuePolicy: MATERIAL_POLICY, settlePlies, settlingPolicy: POLICY };
  let nodes = 0, phase = 'root', currentRemaining = moves;
  const metrics = { requestedBound: moves, boundsEntered: [], coreQueries: 0, settleQueries: 0,
    coreVisits: 0, settleVisits: 0, edgeVisits: 0, otherVisits: 0, boardCreations: 1,
    cacheHits: 0, coreCacheHits: 0, settleCacheHits: 0, cacheStores: 0, maxCacheEntries,
    rootMovesConsidered: [], hintUses: 0, deeperHintUses: 0, ignoredPvTail: 0,
    maximumCoreDepth: 0, maximumSettleDepth: 0, recoveryMovesTried: 0, nonCapturingCheckingDefenses: 0,
    terminalDefenseAudits: 0, staticProbes: 0, ordering,
    coreDefenseOrdering: ordering === 'pv' ? 'pv-captures-promotions-checks-lexical' : 'lexical' };
  const receipt = fields => ({ ...fields, method: METHOD, settlingPolicy: POLICY, nodes, elapsedMs: Date.now() - started,
    candidateOnly, rootUniquenessAudited: !candidateOnly && fields.status === 'proved', minimalLengthAudited: false,
    requestedMoves: moves, rootMoves: rootMoves ? [...rootMoves] : undefined,
    metrics: { ...metrics, cacheEntries: cache.size, stoppedPhase: phase, remainingInPhase: currentRemaining },
    scope: candidateOnly
      ? 'Restricted-first-move material recovery strategy. No uniqueness claim over omitted root moves or minimal-length claim. Settlement allows all legal solver moves and requires all defensive captures, promotions, checks, check evasions and immediate terminal defenses; other quiet strategic defenses remain outside this bounded policy.'
      : 'Every legal root move and core defense, with strict later core uniqueness at one exact bound. Settlement permits all legal solver recoveries and all defensive captures, promotions, checks, check evasions and immediate terminal defenses; other quiet strategic defenses remain outside this bounded policy. Only proved status certifies the strategy, not minimal length or eventual game value.' });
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
  function factsFor(board) {
    const fen = board.fen(), previous = moveFactsCache.get(board);
    if (previous?.fen === fen) return previous;
    const moves = board.moves(), facts = new Map();
    for (const move of moves) {
      const san = board.san(move);
      if (typeof san !== 'string') throw new Error('Recovery rules did not supply notation for a legal move.');
      // SAN distinguishes actual promotions from Seirawan gate suffixes.
      facts.set(move, { tactical: san.includes('x') || san.includes('='), checking: /[+#]$/.test(san) });
    }
    const record = { fen, moves, facts }; moveFactsCache.set(board, record); return record;
  }
  function ordered(board, subset = board.moves(), atRoot = false, settlement = false) {
    const list = [...subset]; if (ordering === 'lexical') return list.sort();
    const hint = hints.get(board.fen()), preferred = [...(hint ? [hint] : []), ...(atRoot ? preferredMoves : [])];
    const order = new Map(); preferred.forEach((move, i) => { if (!order.has(move)) order.set(move, i); });
    if (hint && list.includes(hint)) { metrics.hintUses++; if (!atRoot) metrics.deeperHintUses++; }
    const facts = settlement ? factsFor(board).facts : null;
    const priority = move => !facts ? 0 : facts.get(move).tactical ? 0 : facts.get(move).checking ? 1 : 2;
    return list.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || priority(a) - priority(b) || a.localeCompare(b));
  }
  async function after(board, move, keys, callback, remaining) {
    await check('edge', remaining); const child = createBoard(board.fen());
    try {
      if (!child.push(move)) throw new Error('Material recovery rules rejected a listed legal move.');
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
  async function hasTerminalQuietDefense(board, keys, facts, remaining) {
    for (const move of ordered(board, facts.moves.filter(move => {
      const info = facts.facts.get(move); return !info.tactical && !info.checking;
    }))) {
      metrics.terminalDefenseAudits++;
      const endsGame = await after(board, move, keys, (child, nextKeys) => terminal(child, nextKeys), remaining);
      if (endsGame) return true;
    }
    return false;
  }
  async function settleUncached(board, keys, remaining) {
    const currentGain = gain(board), checked = inCheck(board, rules), solverTurn = board.turn() === solverColor;
    const facts = factsFor(board);
    const available = ordered(board, solverTurn || checked ? facts.moves : facts.moves.filter(move => {
      const info = facts.facts.get(move); return info.tactical || info.checking;
    }), false, true);
    const base = { fen: board.fen(), gain: currentGain };
    if (!solverTurn) {
      if (!checked && currentGain < minimumGain) return no();
      if (!available.length) {
        if (checked || currentGain < minimumGain) return no();
        if (await hasTerminalQuietDefense(board, keys, facts, remaining)) return no();
        return yes({ ...base, kind: 'settled' });
      }
      if (!remaining) return unknown();
      let unresolved = false; const replies = [];
      for (const move of available) {
        if (!checked && !facts.facts.get(move).tactical && facts.facts.get(move).checking) metrics.nonCapturingCheckingDefenses++;
        const result = await after(board, move, keys, (child, nextKeys) => settle(child, nextKeys, remaining - 1), remaining);
        if (result.win === false) return no();
        if (result.win === null) unresolved = true;
        else replies.push({ move, next: result.cert });
      }
      if (unresolved) return unknown();
      // Even a non-checking quiet move can force a terminal draw. Such a
      // defense refutes a material certificate and depends on the full ledger.
      if (!checked && await hasTerminalQuietDefense(board, keys, facts, remaining)) return no();
      return yes({ ...base, kind: 'defenses', replies });
    }
    let unresolvedStaticProbe = false;
    if (!checked && currentGain >= minimumGain) {
      let probe;
      try {
        metrics.staticProbes++;
        probe = createBoard(passProbeFen(board.fen()));
        const result = await settle(probe, [...keys, positionKey(probe)], remaining);
        if (result.win === true) return yes({ ...base, kind: 'probe', next: result.cert });
        if (result.win === null) unresolvedStaticProbe = true;
      } catch (error) {
        if (error.code === 'PUZZLE_PROOF_LIMIT' || error.name === 'AbortError') throw error;
        unresolvedStaticProbe = true;
      } finally { probe?.dispose(); }
    }
    if (!remaining) return checked || available.length ? unknown() : no();
    let unresolved = unresolvedStaticProbe;
    for (const move of available) {
      const recovery = !checked && !facts.facts.get(move).tactical;
      if (recovery) metrics.recoveryMovesTried++;
      const result = await after(board, move, keys, (child, nextKeys) => settle(child, nextKeys, remaining - 1), remaining);
      if (result.win === true) return yes({ ...base, kind: recovery ? 'recovery' : 'choice', move, next: result.cert });
      if (result.win === null) unresolved = true;
    }
    // Every actual solver move was considered. A completed failed probe and
    // completed failed recoveries no longer need the old quiet-move unknown.
    return unresolved ? unknown() : no();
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
        // Refute a candidate with a direct recapture before spending the
        // budget on quieter defenses. Every legal reply remains required.
        for (const reply of ordered(defender, undefined, false, true)) {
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
    if (fen !== undefined && fen !== rootFen) throw new Error('Material recovery root differs from its replayed history.');
    if (root.board.turn() !== solverColor || root.board.outcome()) throw new Error('Material recovery root must be a nonterminal solver turn.');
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
    try { validateRecoveryTree(result.cert, goal); }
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

module.exports = { METHOD, POLICY, validateRecoveryTree, proveMaterialRecovery };
