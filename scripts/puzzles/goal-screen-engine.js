'use strict';

// Fresh post-mistake analysis. This adapter never treats the parent probe's
// score as an evaluation of the opponent's new position or as a puzzle proof.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { MultiPVEngine, MOVE, selectCoherentDepth, exactCentipawnGap } = require('./multipv-uci');
const { nativeParity, assertCompatibleEngineHash } = require('./native-parity');

const FORMAT = 'levelup-post-mistake-native-screen-v1';
const DEFAULT_NODES = 160000;
const MAX_CACHE_ENTRIES = 512;
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
function cancelled() { return Object.assign(new Error('Fresh goal screening cancelled.'), { name: 'AbortError', code: 'ABORT_ERR' }); }

function itemDescriptor(item) {
  const { position, profile, rules, initialMoves, fen, solverColor } = item || {};
  if (!profile || typeof profile.hash !== 'string' || !profile.hash || profile.hash.length > 160
    || typeof profile.variant !== 'string' || !/^[a-z][a-z0-9_-]{0,100}$/.test(profile.variant)
    || profile.variant !== 'chess' && typeof profile.config !== 'string'
    || typeof rules?.createBoard !== 'function' || typeof position?.initialFen !== 'string'
    || typeof fen !== 'string' || !['w', 'b'].includes(solverColor)
    || !Array.isArray(initialMoves) || initialMoves.length > 800 || initialMoves.some(move => typeof move !== 'string' || !MOVE.test(move))) {
    throw new Error('Fresh screening needs an exact profile, post-mistake root and complete legal history.');
  }
  const profileKey = sha({ hash: profile.hash, variant: profile.variant, config: profile.config,
    registry: profile.registry, evaluation: profile.evaluation });
  const positionIdentity = { profileHash: profile.hash, profileKey, variant: profile.variant,
    initialFen: position.initialFen, initialMoves: [...initialMoves], fen, solverColor };
  return { profile, rules, profileKey, position: positionIdentity, cacheKey: sha(positionIdentity) };
}

function replayRoot(descriptor) {
  const { rules, position } = descriptor, board = rules.createBoard(position.initialFen);
  try {
    for (const move of position.initialMoves) {
      if (board.outcome() || !board.push(move)) throw new Error('Fresh screening source history is illegal or post-terminal.');
    }
    if (board.fen() !== position.fen || board.turn() !== position.solverColor || board.outcome()) {
      throw new Error('Fresh screening root differs from its nonterminal replayed history.');
    }
    const moves = board.moves();
    if (!Array.isArray(moves) || !moves.length || moves.length > 512 || new Set(moves).size !== moves.length
      || moves.some(move => !MOVE.test(move))) throw new Error('Unsupported fresh-screen legal move inventory.');
    return moves;
  } finally { board.dispose(); }
}

function validateGoalSearch(search, item, nodes = DEFAULT_NODES) {
  const descriptor = itemDescriptor(item), legalMoves = replayRoot(descriptor);
  if (!search || search.requestedMultiPV !== 2 || search.expectedVariations !== Math.min(2, legalMoves.length)
    || search.nodeBudget !== nodes || !Number.isFinite(search.elapsedMs) || search.elapsedMs < 0
    || !Array.isArray(search.rawLines) || search.rawLines.some(line => typeof line !== 'string')
    || !legalMoves.includes(search.bestmove)) throw new Error('Invalid fresh-screen result identity or best move.');
  const parsed = selectCoherentDepth(search.rawLines, Math.min(2, legalMoves.length), search.bestmove);
  for (const key of ['complete', 'depth', 'maximumDepth', 'lines', 'finalStats', 'bestmoveConsistent', 'newerDepthIncomplete']) {
    if (!isDeepStrictEqual(parsed[key], search[key])) throw new Error('Fresh-screen transcript differs from its saved snapshot.');
  }
  if (!isDeepStrictEqual(exactCentipawnGap(parsed), search.gap)) throw new Error('Fresh-screen score gap differs from its transcript.');
  for (const line of search.lines) {
    const board = descriptor.rules.createBoard(descriptor.position.fen);
    try {
      for (const move of line.pv) if (board.outcome() || !board.push(move)) throw new Error('A fresh-screen continuation is illegal or post-terminal.');
    } finally { board.dispose(); }
  }
  return { descriptor, legalMoves };
}

function assertPriors(profile, values) {
  if (!profile.evaluation?.pieceValues) return;
  if (!Array.isArray(profile.registry?.allocations)) throw new Error('Fresh-screen source lacks its custom-piece allocations.');
  for (const allocation of profile.registry.allocations) {
    const prior = profile.evaluation.pieceValues[allocation.id];
    if (!prior || !Number.isSafeInteger(prior.mg) || !Number.isSafeInteger(prior.eg)
      || prior.mg < 0 || prior.eg < 0) throw new Error('Fresh-screen source lacks a valid frozen native material prior.');
    for (const letter of [allocation.letter, allocation.letter.toUpperCase()]) {
      for (const field of ['rawMg', 'captureMg', 'evalMg', 'rawEg', 'captureEg', 'evalEg']) {
        if (values?.pieces?.[letter]?.[field] !== prior[field.endsWith('Mg') ? 'mg' : 'eg']) {
          throw new Error('Fresh-screen native material priors differ from the archived profile.');
        }
      }
    }
  }
}

function createGoalScreener({ enginePath, nodes = DEFAULT_NODES, signal, log = () => {}, Engine = MultiPVEngine } = {}) {
  if (typeof enginePath !== 'string' || !enginePath || !Number.isSafeInteger(nodes) || nodes < 1000 || nodes > 1000000
    || typeof Engine !== 'function' || typeof log !== 'function') throw new Error('Choose a native engine and 1,000–1,000,000 fresh-screen nodes.');
  const engineSha256 = sha(fs.readFileSync(enginePath)); assertCompatibleEngineHash(engineSha256);
  const settings = Object.freeze({ nodes, multipv: 2, skill: 20, threads: 1, hashMb: 32, timeoutMs: 60000 });
  const cache = new Map(), counters = { searches: 0, cached: 0, starts: 0, perftCalls: 0, nativeSearchMs: 0 };
  let engine, activeProfile, temporary, busy = false, closed = false, closePromise;
  function alive() { if (closed) throw new Error('Fresh goal screener is closed.'); if (signal?.aborted) throw cancelled(); }
  async function close() {
    if (closePromise) return closePromise;
    closed = true;
    closePromise = (async () => {
      try { const selected = engine; engine = undefined; activeProfile = undefined; await selected?.close(); }
      finally { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); temporary = undefined; }
    })();
    return closePromise;
  }
  async function activate(descriptor) {
    if (activeProfile === descriptor.profileKey) return;
    const old = engine; engine = undefined; activeProfile = undefined; await old?.close(); alive();
    temporary ||= fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-goal-screen-'));
    const { profile } = descriptor;
    let variantPath;
    if (profile.config) { variantPath = path.join(temporary, profile.variant + '.ini'); fs.writeFileSync(variantPath, profile.config); }
    engine = new Engine({ path: enginePath, variantPath, variant: profile.variant,
      options: { skill: settings.skill, threads: settings.threads, hash: settings.hashMb, timeoutMs: settings.timeoutMs } });
    await engine.start({ signal }); counters.starts++; alive();
    if (profile.evaluation?.pieceValues) assertPriors(profile, await engine.pieceValues({ signal }));
    activeProfile = descriptor.profileKey;
  }
  async function screen(item) {
    if (busy) throw new Error('Fresh goal screening operations must be sequential.');
    busy = true;
    try {
      alive();
      const descriptor = itemDescriptor(item), legalMoves = replayRoot(descriptor), cached = cache.get(descriptor.cacheKey);
      if (cached) {
        counters.cached++;
        return { ...copy(cached), cache: { hit: true, key: descriptor.cacheKey, sourceId: cached.sourceId },
          cost: { nativeSearchMs: 0, nativeSearches: 0 } };
      }
      await activate(descriptor); alive();
      const nativeMoves = await engine.perft({ fen: descriptor.position.fen, signal }); counters.perftCalls++;
      const parity = nativeParity({ nativeMoves, archivedMoves: legalMoves,
        fen: descriptor.position.fen, profileHash: descriptor.profile.hash });
      if (!parity.equal) throw new Error('Native and archived post-mistake legal moves disagree.');
      await engine.newGame({ signal }); alive();
      log(`Fresh goal screen: ${item.position.gameId || item.id || 'position'}, rank ${item.rank || 2}; MultiPV 2, ${nodes} total nodes.`);
      const search = await engine.searchMultiPV({ fen: descriptor.position.initialFen, moves: descriptor.position.initialMoves,
        nodes, multipv: 2, legalMoveCount: legalMoves.length, signal });
      validateGoalSearch(search, item, nodes); alive();
      counters.searches++; counters.nativeSearchMs += search.elapsedMs;
      const result = { format: FORMAT, engineSha256, settings: { ...settings }, sourceId: item.id || null,
        position: descriptor.position, nativeParity: parity, search,
        cache: { hit: false, key: descriptor.cacheKey, sourceId: item.id || null },
        cost: { nativeSearchMs: search.elapsedMs, nativeSearches: 1 } };
      if (cache.size < MAX_CACHE_ENTRIES) cache.set(descriptor.cacheKey, copy(result));
      return copy(result);
    } catch (error) { try { await close(); } catch { /* Preserve the screening failure. */ } throw error; }
    finally { busy = false; }
  }
  return { engineSha256, settings, screen, close,
    stats: () => ({ ...counters, cacheEntries: cache.size, active: Boolean(engine), closed }) };
}

module.exports = { FORMAT, DEFAULT_NODES, MAX_CACHE_ENTRIES, sha, itemDescriptor, replayRoot,
  validateGoalSearch, assertPriors, createGoalScreener };
