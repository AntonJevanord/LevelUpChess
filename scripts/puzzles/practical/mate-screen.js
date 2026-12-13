'use strict';

// The engine supplies longer mate evidence; every immediate mate is checked
// over all legal moves before requesting another engine search.
const { inspectMateLines } = require('../practical-mate-screen');
const { createTacticalScanner } = require('./tactical-scan');
const METHOD = 'practical-mate-tactical-preflight-v1';
const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Mate screening cancelled.'), { name: 'AbortError' });
}
function validate(o) {
  if (!o.rules?.createBoard || typeof o.fen !== 'string' || !o.fen.trim() || typeof o.analyze !== 'function'
    || o.solverColor !== undefined && !['w', 'b'].includes(o.solverColor)
    || !Number.isSafeInteger(o.nodes) || o.nodes < 1 || !Number.isInteger(o.depth) || o.depth < 1
    || !Number.isInteger(o.maxMateMoves) || o.maxMateMoves < 1 || o.maxMateMoves > 10
    || o.exactMateMoves != null && (!Number.isInteger(o.exactMateMoves) || o.exactMateMoves < 1
      || o.exactMateMoves > o.maxMateMoves)) {
    throw new Error('Choose valid mate-screen rules, position and engine bounds.');
  }
  if (Object.hasOwn(o, 'initialFen') || Object.hasOwn(o, 'initialMoves')) throw new Error('This screen uses a fresh root FEN, not source-history replay.');
}
function options(input) { const o = { nodes: 250000, depth: 14, maxMateMoves: 3, exactMateMoves: null, ...input }; validate(o); return o; }
function summary(scan, role, step) {
  return { role, step, fen: scan.fen, turn: scan.turn, complete: scan.complete,
    reason: scan.reason, terminal: scan.terminal, legalMoves: [...scan.legalMoves],
    mateMoves: [...scan.mateMoves], captures: [...scan.captures], checks: [...scan.checks],
    promotions: [...scan.promotions], nodes: scan.nodes, boardsCreated: scan.boardsCreated };
}
function failureDetail(search) {
  if (!search?.complete) return 'incomplete-search';
  if (!Array.isArray(search.lines) || search.lines.length < 2) return 'missing-multipv-pair';
  const lines = [...search.lines].sort((a, b) => (a.multipv || 0) - (b.multipv || 0)), [a, b] = lines;
  if ([a, b].some(row => row.bound || row.score?.bound)) return 'bounded-score';
  if (!a.pv?.[0] || !b.pv?.[0]) return 'missing-pv';
  if (a.pv[0] === b.pv[0]) return 'duplicate-root-move';
  if (a.depth !== b.depth) return 'unequal-depths';
  return 'invalid-multipv-fields';
}
function singleLegal(search, legal, remaining, exact) {
  const line = search?.lines?.find(row => row.multipv === 1);
  if (!search?.complete || !line || !Number.isInteger(line.depth) || line.depth < 1
    || !['mate', 'cp'].includes(line.score?.type) || !Number.isInteger(line.score.value)
    || line.score.bound || line.bound || line.pv?.[0] !== legal[0]) {
    return { status: 'inconclusive', reason: 'incomplete-single-legal-move', mateMoves: null };
  }
  if (line.score.type !== 'mate' || line.score.value <= 0) return { status: 'no-mate', reason: 'best-line-not-positive-mate', mateMoves: null };
  const n = line.score.value;
  if (n > remaining || exact != null && n !== exact) return { status: 'no-mate', reason: 'mate-exceeds-limit', mateMoves: n };
  if (line.depth < 2 * n - 1) return { status: 'inconclusive', reason: 'depth-below-mate-horizon', mateMoves: n };
  return { status: 'unique-mate-candidate', reason: 'only-legal-move-engine-mate', mateMoves: n,
    firstMove: legal[0], secondMove: null, depth: line.depth, best: line.score, runnerUp: null, pv: line.pv };
}
function makeContext(o) {
  const scanner = o.scanner || createTacticalScanner({ rules: o.rules, signal: o.signal,
    ...(o.preflightNodeLimit !== undefined ? { nodeLimit: o.preflightNodeLimit } : {}) });
  const preflights = []; let engineSearches = 0;
  async function scan(fen, role, step) {
    cancelled(o.signal); const result = await scanner.scan({ fen, solverColor: o.solverColor }); cancelled(o.signal);
    preflights.push(summary(result, role, step)); return result;
  }
  async function search(fen, multipv, checked) {
    cancelled(o.signal);
    if (!checked.complete || checked.terminal || !checked.legalMoves.length) throw new Error('Engine query requires a complete nonterminal tactical preflight.');
    engineSearches++;
    const receipt = await o.analyze({ fen, multipv, nodes: o.nodes, depth: o.depth,
      signal: o.signal, legalMoveCount: checked.legalMoves.length });
    cancelled(o.signal); return receipt;
  }
  async function choose(fen, remaining, step, exact = null) {
    const tactical = await scan(fen, 'solver', step);
    if (o.solverColor && tactical.turn !== o.solverColor) throw new Error('Mate screen solver color differs from the root.');
    if (!tactical.complete) return { tactical, choice: { status: 'inconclusive', reason: 'tactical-preflight-incomplete', mateMoves: null } };
    if (tactical.terminal || !tactical.legalMoves.length) return { tactical, choice: { status: 'no-mate', reason: 'terminal-root', mateMoves: null } };
    if (tactical.mateMoves.length) {
      const mates = [...tactical.mateMoves].sort(), allowed = exact == null || exact === 1;
      return { tactical, exact: true, choice: { status: allowed ? mates.length === 1 ? 'unique-mate-candidate' : 'ambiguous-mate' : 'no-mate',
        reason: allowed ? 'all-legal-immediate-mates' : 'different-mate-distance', mateMoves: 1,
        firstMove: mates[0], secondMove: mates[1] || null, best: { type: 'mate', value: 1 },
        runnerUp: mates.length > 1 ? { type: 'mate', value: 1 } : null, pv: [mates[0]], matingMoves: mates } };
    }
    if (remaining === 1 || exact === 1) return { tactical, exact: true, choice: { status: 'no-mate', reason: 'no-mate-in-one-within-limit', mateMoves: null } };
    const searchReceipt = await search(fen, Math.min(2, tactical.legalMoves.length), tactical);
    const choice = tactical.legalMoves.length === 1 ? singleLegal(searchReceipt, tactical.legalMoves, remaining, exact)
      : inspectMateLines(searchReceipt, { maxMateMoves: remaining, exactMateMoves: exact });
    if (choice.status === 'inconclusive') choice.diagnostic = failureDetail(searchReceipt);
    if (choice.firstMove && !tactical.legalMoves.includes(choice.firstMove)) return { tactical, search: plain(searchReceipt),
      choice: { status: 'inconclusive', reason: 'illegal-engine-solver-move', mateMoves: null } };
    if (choice.secondMove && !tactical.legalMoves.includes(choice.secondMove)) return { tactical, search: plain(searchReceipt),
      choice: { status: 'inconclusive', reason: 'illegal-engine-alternative-move', mateMoves: null } };
    return { tactical, choice, search: plain(searchReceipt), exact: false };
  }
  return { scan, search, choose, preflights, get engineSearches() { return engineSearches; }, get stats() { return plain(scanner.stats); } };
}

async function screenMate(input = {}) {
  const o = options(input), context = makeContext(o);
  const selected = await context.choose(o.fen, o.maxMateMoves, 1, o.exactMateMoves);
  if (o.solverColor && selected.tactical.turn !== o.solverColor) throw new Error('Mate screen solver color differs from the root.');
  return { ...selected.choice, method: METHOD, immediateMateExact: Boolean(selected.exact),
    search: selected.search, preflights: context.preflights, engineSearches: context.engineSearches,
    tacticalStats: context.stats, exactMateFinishes: selected.exact && selected.choice.firstMove && selected.choice.mateMoves === 1 ? 1 : 0,
    scope: selected.exact ? 'Every legal immediate mating move checked in a fresh FEN context.'
      : 'Longer mate and fastest-move separation are engine evidence, not an all-defense mate proof.' };
}

async function traceMate(input = {}) {
  const o = options(input), expected = o.lichessSolution || [];
  if (!Array.isArray(expected) || expected.some(move => typeof move !== 'string')) throw new Error('The comparison solution must be a move array.');
  const context = makeContext(o), board = o.rules.createBoard(o.fen), played = [], steps = [];
  let root, rootMateDistance = null, failure = null, verifiedMate = false, solverColor;
  try {
    solverColor = board.turn();
    if (o.solverColor && o.solverColor !== solverColor) throw new Error('Mate follower solver color differs from the root.');
    for (let step = 1; step <= o.maxMateMoves; step++) {
      cancelled(o.signal);
      if (board.turn() !== solverColor) throw new Error('Mate follower lost solver turn alignment.');
      const remaining = Math.min(o.maxMateMoves - step + 1, rootMateDistance == null ? Infinity : rootMateDistance - step + 1);
      if (remaining < 1) { failure = 'mate-distance-exceeded'; break; }
      const selected = await context.choose(board.fen(), remaining, step, step === 1 ? o.exactMateMoves : null), s = selected.choice;
      if (!root) { root = s; rootMateDistance = s.mateMoves; }
      const record = { step, fen: board.fen(), rank1: s.firstMove || null, rank2: s.secondMove || null,
        mateMoves: s.mateMoves, status: s.status, reason: s.reason, diagnostic: s.diagnostic,
        best: s.best || null, runnerUp: s.runnerUp || null, depth: s.depth || null,
        source: selected.exact ? 'all-legal-mate-one' : 'engine', search: selected.search, defense: null };
      steps.push(record);
      if (!s.firstMove || !['unique-mate-candidate', 'ambiguous-mate'].includes(s.status) || s.mateMoves > remaining) {
        failure = remaining === 1 && s.reason === 'no-mate-in-one-within-limit' ? 'mate-distance-exceeded' : 'engine-did-not-confirm-continuation'; break;
      }
      if (!board.moves().includes(s.firstMove) || !board.push(s.firstMove)) throw new Error('Rules rejected a selected legal solver move.');
      played.push(s.firstMove);
      const outcome = board.outcome();
      if (outcome) {
        verifiedMate = outcome.reason === 'checkmate' && outcome.result === (solverColor === 'w' ? '1-0' : '0-1');
        if (!verifiedMate) failure = 'terminal-not-solver-mate';
        else if (s.mateMoves !== 1) failure = 'mate-distance-inconsistent-with-play';
        break;
      }
      if (s.mateMoves === 1) { failure = 'mate-in-one-not-delivered'; break; }
      const defense = await context.scan(board.fen(), 'defender', step);
      if (!defense.complete) { failure = 'tactical-preflight-incomplete'; break; }
      if (defense.terminal || !defense.legalMoves.length) { failure = 'terminal-after-attack'; break; }
      if (defense.mateMoves.length) { failure = 'defender-has-immediate-mate'; record.defenderMates = defense.mateMoves; break; }
      const drawingReplies = defense.moves.filter(move => move.terminal?.result === '1/2-1/2').map(move => move.move);
      if (drawingReplies.length) { failure = 'defender-has-immediate-draw'; record.defenderDraws = drawingReplies; break; }
      let reply = s.pv?.[1];
      if (!reply || !defense.legalMoves.includes(reply)) {
        if (defense.legalMoves.length === 1) { reply = defense.legalMoves[0]; record.defenseSource = 'only-legal-move'; }
        else {
          const receipt = await context.search(board.fen(), 1, defense); record.defenseSearch = plain(receipt);
          const first = receipt?.lines?.find(line => line.multipv === 1);
          if (!receipt?.complete || !first || first.bound || first.score?.bound || !first.pv?.[0]
            || !['cp', 'mate'].includes(first.score?.type) || !Number.isInteger(first.score.value)) { failure = 'incomplete-defender-search'; break; }
          if (first.score.type === 'mate' && first.score.value > 0) { failure = 'defender-engine-mating-line'; break; }
          reply = first.pv[0]; record.defenseSource = 'engine';
        }
      } else record.defenseSource = 'pv';
      if (!defense.legalMoves.includes(reply) || !board.push(reply)) { failure = 'missing-or-illegal-pv-defense'; break; }
      record.defense = reply; played.push(reply);
      if (board.outcome()) { failure = 'terminal-after-defense'; break; }
    }
    if (!verifiedMate && !failure) failure = 'move-limit-reached-before-mate';
  } finally { board.dispose(); }
  const solverLine = played.filter((_, i) => i % 2 === 0), expectedSolvers = expected.filter((_, i) => i % 2 === 0);
  const uniqueEveryStep = steps.length > 0 && steps.every(row => row.status === 'unique-mate-candidate');
  let status = !verifiedMate || failure ? 'inconclusive' : root?.status === 'ambiguous-mate' ? 'ambiguous-first-move'
    : root?.status !== 'unique-mate-candidate' ? 'inconclusive' : !uniqueEveryStep ? 'nonunique-continuation' : 'unique-mate-line-candidate';
  return { method: METHOD, status, rootStatus: root?.status || 'inconclusive', rootMateDistance,
    mateMoves: verifiedMate ? solverLine.length : rootMateDistance, actualSolverMoves: solverLine.length,
    firstMove: played[0] || null, steps, played, solverLine, verifiedMate, failure,
    rootUnique: root?.status === 'unique-mate-candidate', rootImmediateMateExact: steps[0]?.source === 'all-legal-mate-one',
    uniqueEveryStep, sameFullLine: expected.length > 0 && verifiedMate && played.length === expected.length && played.every((move, i) => move === expected[i]),
    sameSolverLine: expected.length > 0 && verifiedMate && solverLine.length === expectedSolvers.length && solverLine.every((move, i) => move === expectedSolvers[i]),
    lichessSolution: expected, preflights: context.preflights, engineSearches: context.engineSearches, tacticalStats: context.stats,
    exactMateFinishes: steps.filter(row => row.source === 'all-legal-mate-one' && row.rank1 && row.mateMoves === 1).length,
    scope: 'Immediate mates use every legal move. Longer mates and displayed defensive replies remain engine-supported; other defenses are not exhaustively proved. Fresh-root FEN context only.' };
}

module.exports = { METHOD, screenMate, traceMate, inspectMateLines };
