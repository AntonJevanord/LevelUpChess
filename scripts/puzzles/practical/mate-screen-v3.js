'use strict';

// A bounded training-line fallback. Alternate defenses must retain the same
// engine-supported mate distance; the chosen continuation is replayed to mate.
// This selects a displayed line, not an all-defense mating certificate.
const previous = require('./mate-screen-v2');
const { createTacticalScanner } = require('./tactical-scan');
const METHOD = 'practical-mate-defender-fallback-v3';
const POLICY = 'unique-continuations-equal-mate-defender-fallback-v1';
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Mate screening cancelled.'), { name: 'AbortError' });
}
function addStats(...stats) {
  const out = {};
  for (const group of stats) for (const [key, value] of Object.entries(group || {})) {
    if (Number.isFinite(value)) out[key] = (out[key] || 0) + value;
  }
  return out;
}
function scanSummary(scan, step) {
  return { role: 'fallback-defender', step, fen: scan.fen, turn: scan.turn,
    complete: scan.complete, reason: scan.reason, terminal: scan.terminal,
    legalMoves: [...scan.legalMoves], mateMoves: [...scan.mateMoves],
    captures: [...scan.captures], checks: [...scan.checks], promotions: [...scan.promotions],
    nodes: scan.nodes, boardsCreated: scan.boardsCreated };
}
function solverAlternatives(input, baseline) {
  if (baseline.policyEligible) return [];
  return baseline.steps.filter(step => !step.acceptedMoves.length && step.rank2).map(step => {
    const line = step.search?.lines?.find(line => line.multipv === 2);
    const pv = Array.isArray(line?.pv) ? [...line.pv] : [];
    const item = { step: step.step, fen: step.fen, bestMove: step.rank1, alternativeMove: step.rank2,
      best: clone(step.best), alternative: clone(step.runnerUp), pv, evaluated: false,
      reason: 'A rejected sampled best line does not prove it fails the goal; solver alternatives need separate goal and uniqueness validation.' };
    if (!pv.length || pv.length > 512 || pv[0] !== step.rank2) {
      return { ...item, pvReplay: { legal: false, reason: 'missing-or-invalid-pv', replayedPlies: 0 } };
    }
    const board = input.rules.createBoard(step.fen); let replayedPlies = 0;
    try {
      for (const move of pv) {
        cancelled(input.signal);
        if (board.outcome() || !board.moves().includes(move) || !board.push(move)) {
          return { ...item, pvReplay: { legal: false, reason: 'illegal-or-terminal-pv', replayedPlies,
            finalFen: board.fen() } };
        }
        replayedPlies++;
      }
      return { ...item, pvReplay: { legal: true, replayedPlies, finalFen: board.fen(), terminal: board.outcome(),
        scope: 'Legal sampled variation only; goal validity and uniqueness were not established.' } };
    } finally { board.dispose(); }
  });
}
function prefixPosition(input, played) {
  const board = input.rules.createBoard(input.fen);
  try {
    const solverColor = board.turn();
    for (const move of played) {
      cancelled(input.signal);
      if (board.outcome() || !board.moves().includes(move) || !board.push(move)) {
        throw new Error('A defender fallback prefix is not a legal nonterminal line.');
      }
    }
    return { fen: board.fen(), turn: board.turn(), solverColor };
  } finally { board.dispose(); }
}
function defensePair(receipt, scan, remaining, input) {
  if (receipt?.complete !== true) return { reason: 'incomplete-defender-multipv' };
  if (!Array.isArray(receipt.lines) || receipt.lines.length !== 2) return { reason: 'missing-defender-pair' };
  if (receipt.lines.some(line => !line || typeof line !== 'object')) return { reason: 'invalid-defender-fields' };
  const lines = [...receipt.lines].sort((a, b) => a.multipv - b.multipv);
  if (lines.some((line, i) => line.multipv !== i + 1)) return { reason: 'invalid-defender-ranks' };
  if (lines.some(line => line.bound || line.score?.bound)) return { reason: 'bounded-defender-score' };
  if (lines.some(line => !Number.isSafeInteger(line.depth) || line.depth < 1)
    || lines[0].depth !== lines[1].depth) return { reason: 'unequal-defender-depths' };
  if (lines.some(line => line.depth < 2 * remaining)) return { reason: 'defender-depth-below-mate-horizon' };
  if (lines.some(line => line.score?.type !== 'mate' || !Number.isSafeInteger(line.score.value)
    || line.score.value >= 0)) return { reason: 'defender-not-losing-by-mate' };
  if (lines.some(line => line.score.value !== -remaining)) return { reason: 'different-defender-mate-distance' };
  if (lines.some(line => !Array.isArray(line.pv) || !line.pv.length || line.pv.length > 512
    || !scan.legalMoves.includes(line.pv[0]))) return { reason: 'illegal-defender-move' };
  if (lines[0].pv[0] === lines[1].pv[0]) return { reason: 'duplicate-defender-move' };
  if (receipt.bestmove !== undefined && receipt.bestmove !== lines[0].pv[0]) return { reason: 'defender-bestmove-mismatch' };
  let pvReplayPlies = 0;
  for (const line of lines) {
    const board = input.rules.createBoard(scan.fen);
    try {
      const solverColor = scan.turn === 'w' ? 'b' : 'w';
      for (const move of line.pv) {
        cancelled(input.signal);
        if (board.outcome() || !board.moves().includes(move) || !board.push(move)) return { reason: 'illegal-defender-pv' };
        pvReplayPlies++;
      }
      const outcome = board.outcome();
      if (outcome && (outcome.reason !== 'checkmate'
        || outcome.result !== (solverColor === 'w' ? '1-0' : '0-1'))) return { reason: 'defender-pv-terminal-mismatch' };
    } finally { board.dispose(); }
  }
  return { lines, pvReplayPlies };
}

async function traceMate(input = {}) {
  if (typeof input.analyze !== 'function') throw new Error('Choose a mate-screen analysis callback.');
  let engineSearches = 0;
  const analyze = async query => {
    cancelled(input.signal); engineSearches++;
    const receipt = await input.analyze(query); cancelled(input.signal); return receipt;
  };
  const baseline = await previous.traceMate({ ...input, analyze });
  const solverAlternativeReview = solverAlternatives(input, baseline);
  const fallback = { policy: 'one-defender-node-two-ranks-v1', attempted: false,
    reason: baseline.policyEligible ? 'baseline-eligible' : 'no-recoverable-defender-node', attempts: [] };
  const suffixes = [], scans = [];
  let scanner;
  function output(selected = baseline) {
    return { ...selected, method: METHOD, answerPolicy: POLICY,
      previousPolicyStatus: baseline.status, engineSearches,
      solverAlternativeReview,
      exactMateFinishes: baseline.exactMateFinishes + suffixes.reduce((sum, s) => sum + s.exactMateFinishes, 0),
      tacticalStats: addStats(baseline.tacticalStats, scanner?.stats, ...suffixes.map(s => s.tacticalStats)),
      preflights: [...baseline.preflights, ...scans,
        ...suffixes.flatMap((suffix, index) => suffix.preflights.map(scan => ({ ...scan, fallbackAttempt: index + 1 })))],
      defenderFallback: clone(fallback),
      scope: 'A failed displayed continuation may try two ranked defenses at one defender node, only with the same negative-mate distance. Immediate finishers are exact; earlier uniqueness and mate length use budgeted engine evidence. All attempts and searches are retained. Other defenses are not exhaustively proved; fresh-FEN context only.' };
  }
  if (baseline.policyEligible) return output();
  const failed = baseline.steps.findIndex(step => !step.acceptedMoves.length);
  if (!baseline.rootUnique || failed < 1 || !Number.isSafeInteger(baseline.rootMateDistance)) return output();
  if (baseline.steps[failed].source === 'all-legal-mate-one'
    && baseline.steps[failed].reason === 'no-mate-in-one-within-limit') {
    fallback.reason = 'exact-final-mate-refutation'; return output();
  }
  const before = baseline.steps[failed - 1];
  if (!before.defense || before.acceptedMoves.length !== 1
    || baseline.steps.slice(0, failed).some(step => step.acceptedMoves.length !== 1)) return output();
  const remaining = baseline.rootMateDistance - before.step;
  if (remaining < 1 || before.mateMoves !== remaining + 1) {
    fallback.reason = 'prefix-mate-distance-drift'; return output();
  }
  const playedPrefix = baseline.played.slice(0, before.step * 2 - 1);
  if (playedPrefix.length !== before.step * 2 - 1 || playedPrefix.at(-1) !== before.rank1) return output();
  const position = prefixPosition(input, playedPrefix);
  if (position.turn === position.solverColor) throw new Error('Defender fallback has the wrong side to move.');
  fallback.attempted = true; fallback.original = clone(baseline);
  fallback.defender = { fen: position.fen, step: before.step, originalMove: before.defense, remainingSolverMoves: remaining };
  scanner = createTacticalScanner({ rules: input.rules, signal: input.signal,
    ...(input.preflightNodeLimit !== undefined ? { nodeLimit: input.preflightNodeLimit } : {}) });
  const scan = await scanner.scan({ fen: position.fen, solverColor: position.solverColor });
  scans.push(scanSummary(scan, before.step));
  if (!scan.complete || scan.terminal) { fallback.reason = 'incomplete-defender-preflight'; return output(); }
  if (scan.mateMoves.length) { fallback.reason = 'defender-has-immediate-mate'; return output(); }
  if (scan.moves.some(move => move.terminal?.result === '1/2-1/2')) { fallback.reason = 'defender-has-immediate-draw'; return output(); }
  if (scan.legalMoves.length < 2) { fallback.reason = 'no-alternative-defense'; return output(); }
  const query = { fen: scan.fen, multipv: 2, nodes: input.nodes ?? 250000, depth: input.depth ?? 14,
    legalMoveCount: scan.legalMoves.length, signal: input.signal };
  const receipt = await analyze(query);
  const { signal, ...savedQuery } = query;
  fallback.defender.query = savedQuery; fallback.defender.receipt = clone(receipt);
  const pair = defensePair(receipt, scan, remaining, input);
  if (!pair.lines) { fallback.reason = pair.reason; return output(); }
  fallback.defender.pvReplayPlies = pair.pvReplayPlies;
  for (const line of pair.lines) {
    cancelled(input.signal);
    const move = line.pv[0];
    if (move === before.defense) {
      fallback.attempts.push({ rank: line.multipv, move, skipped: true, reason: 'baseline-defense-already-tested' });
      continue;
    }
    const child = scan.moves.find(row => row.move === move);
    if (!child || child.terminal) {
      fallback.attempts.push({ rank: line.multipv, move, skipped: true, reason: 'terminal-alternate-defense' });
      continue;
    }
    // The benchmark answer is deliberately absent from alternate-line selection.
    const { lichessSolution, scanner: originalScanner, ...suffixInput } = input;
    const suffix = await previous.traceMate({ ...suffixInput, analyze, fen: child.afterFen,
      solverColor: position.solverColor, maxMateMoves: remaining, exactMateMoves: remaining });
    suffixes.push(suffix);
    const accepted = suffix.policyEligible && suffix.verifiedMate && !suffix.failure
      && suffix.actualSolverMoves === remaining && suffix.rootMateDistance === remaining;
    fallback.attempts.push({ rank: line.multipv, move, accepted: Boolean(accepted), result: clone(suffix),
      ...(!accepted ? { reason: suffix.policyEligible ? 'suffix-mate-distance-mismatch' : 'suffix-not-policy-eligible' } : {}) });
    if (!accepted) continue;
    const prefixSteps = clone(baseline.steps.slice(0, failed));
    prefixSteps.at(-1).defense = move;
    prefixSteps.at(-1).defenseSource = 'fallback-multipv';
    prefixSteps.at(-1).defenseFallbackRank = line.multipv;
    const steps = [...prefixSteps, ...suffix.steps.map(step => ({ ...step, step: step.step + before.step }))];
    const played = [...playedPrefix, move, ...suffix.played], solverLine = played.filter((_, i) => i % 2 === 0);
    const expected = input.lichessSolution || [], expectedSolvers = expected.filter((_, i) => i % 2 === 0);
    const terminalAlternatives = steps.reduce((sum, step) => sum + (step.source === 'all-legal-mate-one'
      ? Math.max(0, step.acceptedMoves.length - 1) : 0), 0);
    fallback.reason = 'valid-equal-mate-defense-selected'; fallback.selected = { rank: line.multipv, move };
    return output({ ...baseline, status: terminalAlternatives ? 'mate-line-candidate' : 'unique-mate-line-candidate',
      policyEligible: true, failure: null, verifiedMate: true, steps, played, solverLine,
      mateMoves: solverLine.length, actualSolverMoves: solverLine.length,
      firstMove: played[0], uniqueEveryStep: steps.every(step => step.status === 'unique-mate-candidate'),
      terminalAlternatives, acceptedOpeningMoves: [...steps[0].acceptedMoves], solutionTree: previous.makeTree(steps),
      sameFullLine: expected.length > 0 && played.length === expected.length && played.every((move, i) => move === expected[i]),
      sameSolverLine: expected.length > 0 && solverLine.length === expectedSolvers.length
        && solverLine.every((move, i) => move === expectedSolvers[i]) });
  }
  fallback.reason = 'no-valid-equal-mate-defense';
  return output();
}
// Root-only screening does not run defender fallback; preserve its v2 identity.
module.exports = { METHOD, POLICY, traceMate, screenMate: previous.screenMate, defensePair };
