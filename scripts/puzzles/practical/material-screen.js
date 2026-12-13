'use strict';

// A practical candidate screen. Exact one-ply facts precede engine calls;
// engine gaps and a bounded tactical audit are not all-defense proofs.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { normalizedLines } = require('../practical-material-verifier');
const { createTacticalScanner } = require('./tactical-scan');
const METHOD = 'practical-material-tactical-preflight-v2';
const DEFAULTS = Object.freeze({ maxSolverMoves: 3, minGapCp: 200, minimumGain: 200,
  searchNodes: 250000, searchDepth: 14, capturePlies: 2, captureNodeLimit: 3000,
  defenderMode: 'pv', preflightNodeLimit: 513 });
const clone = value => JSON.parse(JSON.stringify(value));
function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Practical material screening cancelled.'), { name: 'AbortError', code: 'ABORT_ERR' });
}
function cpLines(search, count) {
  const lines = normalizedLines(search, count);
  return lines && lines.every(line => Number.isInteger(line.depth) && line.depth > 0) ? lines : null;
}
function searchReason(receipt) {
  if (!receipt?.complete) return 'incomplete-multipv';
  if (receipt.lines?.some(line => line.score?.type === 'mate')) return 'mate-valued-engine-lines';
  if (receipt.lines?.some(line => line.bound || line.score?.bound)) return 'bounded-engine-score';
  return 'invalid-centipawn-multipv';
}

async function verifyPracticalMaterial({ rules, profile, fen, solverColor, analyze,
  materialBalance, signal, ...options } = {}) {
  const settings = { ...DEFAULTS, ...options };
  if (typeof rules?.createBoard !== 'function' || typeof fen !== 'string' || !fen.trim()
    || typeof analyze !== 'function' || typeof materialBalance !== 'function'
    || solverColor !== undefined && !['w', 'b'].includes(solverColor)
    || !Number.isSafeInteger(settings.maxSolverMoves) || settings.maxSolverMoves < 1 || settings.maxSolverMoves > 10
    || !Number.isSafeInteger(settings.searchNodes) || settings.searchNodes < 1
    || !Number.isSafeInteger(settings.searchDepth) || settings.searchDepth < 1
    || !Number.isSafeInteger(settings.capturePlies) || settings.capturePlies < 0 || settings.capturePlies > 8
    || !Number.isSafeInteger(settings.captureNodeLimit) || settings.captureNodeLimit < 1
    || !Number.isSafeInteger(settings.preflightNodeLimit) || settings.preflightNodeLimit < 1 || settings.preflightNodeLimit > 513
    || !['pv', 'research'].includes(settings.defenderMode)
    || !Number.isFinite(settings.minGapCp) || settings.minGapCp < 0
    || !Number.isFinite(settings.minimumGain) || settings.minimumGain < 1) {
    throw new Error('Invalid practical material settings or rules adapters.');
  }
  if (Object.hasOwn(options, 'initialFen') || Object.hasOwn(options, 'initialMoves')) {
    throw new Error('This practical screen uses a fresh root FEN, not source-history replay.');
  }
  cancelled(signal);
  const root = rules.createBoard(fen);
  let baseline, currentFen;
  try {
    solverColor ||= root.turn(); currentFen = root.fen();
    if (root.turn() !== solverColor || root.outcome()) throw new Error('Material root must be a nonterminal solver turn.');
    baseline = materialBalance(currentFen, solverColor, profile);
    if (!Number.isFinite(baseline)) throw new Error('Invalid material baseline.');
  } finally { root.dispose(); }
  const scanner = createTacticalScanner({ rules, profile, materialBalance, signal, nodeLimit: settings.preflightNodeLimit });
  const trace = [], searches = [], preflights = [], captureCandidates = [];
  const totals = { engineSearches: 0, captureVisits: 0, boards: 1,
    captureBudgetReached: false, horizonTruncated: false, tacticalLeaves: 0 };
  let captureFinishes = 0;
  const gain = position => {
    const value = materialBalance(position, solverColor, profile);
    if (!Number.isFinite(value)) throw new Error('Invalid material count.');
    return value - baseline;
  };
  function result(status, reason, fields = {}) {
    return { method: METHOD, status, reason, settings: { ...settings }, solverColor, baseline,
      firstMove: trace.find(row => row.role === 'solver')?.move || null,
      line: trace.filter(row => row.move).map(row => row.move), trace: clone(trace),
      searches: clone(searches), preflights: clone(preflights), preflightStats: { ...scanner.stats },
      captureCandidates: clone(captureCandidates), captureFinishes, exactMateFinishes: 0,
      totals: { ...totals }, answerUniqueness: 'not-proved',
      scope: 'Fresh-FEN practical candidate only: one sampled engine defense, budgeted score gaps, and bounded captures/promotions/checks. Outside-check stand-pat and horizon leaves are heuristic. No pre-root history, all-defense material proof, or quiet-answer uniqueness claim.',
      ...fields };
  }
  async function preflight(position, role, step) {
    cancelled(signal);
    const scan = await scanner.scan({ fen: position, solverColor });
    preflights.push({ fen: scan.fen, role, step, complete: scan.complete, reason: scan.reason,
      turn: scan.turn, terminal: scan.terminal, legalMoves: [...scan.legalMoves],
      mateMoves: [...scan.mateMoves], captures: [...scan.captures],
      checks: [...scan.checks], promotions: [...scan.promotions], nodes: scan.nodes });
    return scan;
  }
  async function search(position, multipv, role, step) {
    // The cached scan still binds the entire legal inventory to this FEN.
    const scan = await preflight(position, role + '-engine', step);
    if (!scan.complete || scan.terminal || scan.mateMoves.length) return { scan, receipt: null, lines: null };
    const requested = Math.min(multipv, scan.legalMoves.length);
    totals.engineSearches++;
    const receipt = await analyze({ fen: scan.fen, multipv: requested, nodes: settings.searchNodes,
      depth: settings.searchDepth, signal, legalMoveCount: scan.legalMoves.length });
    cancelled(signal);
    searches.push({ fen: scan.fen, role, step, requestedMultiPV: requested, receipt });
    const lines = cpLines(receipt, requested);
    if (lines?.some(line => !scan.legalMoves.includes(line.pv[0]))) throw new Error('Engine suggested an illegal material move.');
    return { scan, receipt, lines };
  }
  function createBoard(position) { totals.boards++; return rules.createBoard(position); }
  function checked(board) {
    const value = typeof board.isCheck === 'function' ? board.isCheck() : undefined;
    if (typeof value !== 'boolean') throw new Error('Material audit needs check status.');
    return value;
  }
  async function audit(board, remaining) {
    cancelled(signal); totals.captureVisits++;
    if (totals.captureVisits > settings.captureNodeLimit) { totals.captureBudgetReached = true; return null; }
    if (totals.captureVisits % 64 === 0) { await yieldTurn(); cancelled(signal); }
    if (board.outcome()) return null;
    const current = gain(board.fen()), isChecked = checked(board);
    if (!remaining) {
      totals.horizonTruncated = true; totals.tacticalLeaves++;
      return isChecked ? null : current;
    }
    const legal = board.moves(), tactical = [];
    for (const move of legal) {
      const san = board.san(move);
      if (typeof san !== 'string') throw new Error('Missing material audit notation.');
      if (isChecked || san.includes('x') || san.includes('=') || /[+#]$/.test(san)) tactical.push(move);
    }
    if (!tactical.length) return current;
    const solverTurn = board.turn() === solverColor;
    let best = isChecked ? (solverTurn ? -Infinity : Infinity) : current;
    for (const move of tactical) {
      cancelled(signal); const child = createBoard(board.fen());
      let value;
      try {
        if (!child.push(move)) throw new Error('Rules rejected a listed tactical move.');
        value = await audit(child, remaining - 1);
      } finally { child.dispose(); }
      if (value === null) return null;
      best = solverTurn ? Math.max(best, value) : Math.min(best, value);
    }
    return Number.isFinite(best) ? best : null;
  }
  async function auditPosition(position, step) {
    const scan = await preflight(position, 'capture-audit', step);
    if (!scan.complete || scan.terminal || scan.turn !== solverColor && (scan.mateMoves.length
      || scan.moves.some(row => row.terminal?.result === '1/2-1/2'))) return null;
    const board = createBoard(position);
    try { return await audit(board, settings.capturePlies); }
    finally { board.dispose(); }
  }
  async function finishingCapture(scan, step) {
    const adequate = [], unresolved = [];
    for (const move of scan.moves.filter(row => (row.capture || row.promotion)
      && !row.terminal && row.afterBalance - baseline >= settings.minimumGain)) {
      const stable = await auditPosition(move.afterFen, step);
      if (stable === null) unresolved.push(move.move);
      else if (stable >= settings.minimumGain) adequate.push({ move, gain: stable });
      if (totals.captureBudgetReached) break;
    }
    captureCandidates.push({ fen: scan.fen, step, adequate: adequate.map(row => row.move.move), unresolved,
      budgetReached: totals.captureBudgetReached });
    if (adequate.length !== 1 || unresolved.length || totals.captureBudgetReached) return null;
    return adequate[0];
  }

  for (let step = 1; step <= settings.maxSolverMoves; step++) {
    const scan = await preflight(currentFen, 'solver', step);
    if (!scan.complete) return result('unverified', 'incomplete-tactical-preflight');
    if (scan.terminal) return result('unverified', 'terminal-not-material');
    if (scan.turn !== solverColor) throw new Error('Material continuation has the wrong solver turn.');
    if (scan.mateMoves.length) return result('route-to-mate', 'exact-immediate-mate', { matingMoves: [...scan.mateMoves], nextSolverStep: step });
    if (step > 1) {
      const finish = await finishingCapture(scan, step);
      if (finish) {
        captureFinishes++;
        trace.push({ role: 'solver', step, move: finish.move.move, fen: finish.move.afterFen, source: 'unique-bounded-capture-finish' });
        trace.push({ role: 'audit', worstCaptureGain: finish.gain });
        return result('capture-supported', 'single-adequate-immediate-capture', { solverMoves: step, gain: finish.gain,
          finishAnswerPolicy: 'Single adequate immediate capture among bounded audited captures; quiet winning alternatives were not excluded.' });
      }
    }
    const found = await search(currentFen, 2, 'solver', step);
    if (!found.lines) return result('unverified', found.receipt ? searchReason(found.receipt) : 'incomplete-tactical-preflight',
      { routing: found.receipt?.lines?.some(line => line.score?.type === 'mate') ? 'mate-analysis' : null });
    const [first, second] = found.lines, gapCp = second ? first.score.value - second.score.value : null;
    if (second && gapCp < settings.minGapCp) return result('rejected', 'no-clear-engine-move', { gapCp, step });
    const selected = scan.moves.find(row => row.move === first.pv[0]);
    if (!selected) throw new Error('Selected engine move lacks its legal preflight.');
    currentFen = selected.afterFen;
    trace.push({ role: 'solver', step, move: selected.move, gapCp,
      topCp: first.score.value, secondCp: second?.score.value ?? null, fen: currentFen, source: 'engine' });
    const defended = await preflight(currentFen, 'defender-after-attack', step);
    if (!defended.complete) return result('unverified', 'incomplete-tactical-preflight');
    if (defended.terminal) return result('unverified', 'terminal-not-material');
    if (defended.mateMoves.length) return result('unverified', 'defender-immediate-mate', { matingReplies: [...defended.mateMoves] });
    if (defended.moves.some(row => row.terminal?.result === '1/2-1/2')) return result('unverified', 'defender-immediate-draw');
    if (gain(currentFen) >= settings.minimumGain) {
      const lower = await auditPosition(currentFen, step);
      trace.push({ role: 'audit', immediateGain: gain(currentFen), worstCaptureGain: lower });
      if (lower !== null && lower >= settings.minimumGain) return result('engine-supported', 'engine-gap-and-bounded-tactical-audit', { solverMoves: step, gain: lower });
    }
    if (step === settings.maxSolverMoves) break;
    let reply = settings.defenderMode === 'pv' ? first.pv[1] : null;
    if (defended.legalMoves.length === 1) reply = defended.legalMoves[0];
    if (!defended.legalMoves.includes(reply)) {
      const defense = await search(currentFen, 1, 'defender', step);
      if (!defense.lines) return result('unverified', defense.receipt ? searchReason(defense.receipt) : 'incomplete-tactical-preflight');
      reply = defense.lines[0].pv[0];
    }
    const chosen = defended.moves.find(row => row.move === reply);
    if (!chosen) throw new Error('Defender move lacks its legal preflight.');
    currentFen = chosen.afterFen;
    trace.push({ role: 'defender', move: reply, fen: currentFen });
    if (chosen.terminal) return result('unverified', 'terminal-after-defense');
  }
  return result('unverified', 'material-target-not-stably-met-within-bound');
}

module.exports = { METHOD, DEFAULTS, cpLines, verifyPracticalMaterial };
