'use strict';

// A practical candidate screen. A centipawn-best move can outrank a
// runner-up that loses by mate without assigning mate an invented cp value.
// The material target and bounded tactical audit are still required.
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { createTacticalScanner } = require('./tactical-scan');
const METHOD = 'practical-material-mixed-score-v4';
const DEFAULTS = Object.freeze({ maxSolverMoves: 3, minGapCp: 200, minimumGain: 200,
  searchNodes: 250000, searchDepth: 14, capturePlies: 2, captureNodeLimit: 3000,
  checkEvasionPlies: 8, defenderMode: 'pv', preflightNodeLimit: 513 });
const clone = value => JSON.parse(JSON.stringify(value));
function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Practical material screening cancelled.'), { name: 'AbortError', code: 'ABORT_ERR' });
}
function cpLines(search, count) {
  if (!search?.complete || !Array.isArray(search.lines) || search.lines.length < count) return null;
  const lines = [...search.lines].sort((a, b) => (a.multipv ?? 1) - (b.multipv ?? 1)).slice(0, count);
  if (lines.some((line, index) => (line.multipv ?? index + 1) !== index + 1
    || !Number.isSafeInteger(line.depth) || line.depth < 1 || line.depth !== lines[0].depth
    || line.bound || line.score?.bound || !Array.isArray(line.pv) || !line.pv[0])) return null;
  const first = lines[0], second = lines[1];
  if (first.score?.type !== 'cp' || !Number.isSafeInteger(first.score.value)) return null;
  if (second && (second.pv[0] === first.pv[0]
    || !(second.score?.type === 'cp' && Number.isSafeInteger(second.score.value)
      || second.score?.type === 'mate' && Number.isSafeInteger(second.score.value) && second.score.value < 0))) return null;
  return lines;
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
    || !Number.isSafeInteger(settings.checkEvasionPlies) || settings.checkEvasionPlies < 0 || settings.checkEvasionPlies > 32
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
    captureBudgetReached: false, horizonTruncated: false, tacticalLeaves: 0,
    checkExtensions: 0, checkExtensionLimitReached: false, terminalSolverWins: 0,
    terminalDefenderWins: 0, terminalDraws: 0, goalCutoffs: 0, makeUndoMoves: 0 };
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
      scope: 'Fresh-FEN practical candidate only: sampled engine defenses, budgeted centipawn gaps or an ordinal cp-over-losing-mate runner-up, and bounded captures/promotions/checks. Checked horizons receive bounded full evasions, and immediate terminal defensive replies are checked. Outside-check stand-pat and horizon leaves are heuristic; gain is a bounded target-support estimate, not a material valuation. No pre-root history, all-defense proof or quiet-answer uniqueness claim.',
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
  function terminalValue(outcome) {
    if (outcome.result === (solverColor === 'w' ? '1-0' : '0-1')) {
      totals.terminalSolverWins++; return { kind: 'solver-win', terminal: outcome };
    }
    if (outcome.result === (solverColor === 'w' ? '0-1' : '1-0')) {
      totals.terminalDefenderWins++; return { kind: 'defender-win', terminal: outcome };
    }
    if (outcome.result === '1/2-1/2') {
      totals.terminalDraws++; return { kind: 'draw', terminal: outcome };
    }
    return { kind: 'unknown', reason: 'unsupported-terminal-outcome' };
  }
  function support(value) { return value.kind === 'solver-win' || value.kind === 'material' && value.gain >= settings.minimumGain; }
  function failure(value) { return ['defender-win', 'draw'].includes(value.kind) || value.kind === 'material' && value.gain < settings.minimumGain; }
  function numeric(value) { return value.kind === 'material' ? value.gain : value.kind === 'solver-win' ? Infinity : -Infinity; }
  async function moved(board, move, callback) {
    const original = board.fen(), reusable = typeof board.undo === 'function', child = reusable ? board : createBoard(original);
    try {
      if (!child.push(move)) throw new Error('Rules rejected a listed tactical move.');
      if (reusable) totals.makeUndoMoves++;
      return await callback(child);
    } finally {
      if (reusable) {
        child.undo();
        if (child.fen() !== original) throw new Error('Material audit undo did not restore the full FEN.');
      } else child.dispose();
    }
  }
  async function visit() {
    cancelled(signal); totals.captureVisits++;
    if (totals.captureVisits > settings.captureNodeLimit) { totals.captureBudgetReached = true; return false; }
    if (totals.captureVisits % 64 === 0) { await yieldTurn(); cancelled(signal); }
    return true;
  }
  async function audit(board, remaining, extensions = settings.checkEvasionPlies) {
    if (!await visit()) return { kind: 'unknown', reason: 'capture-visit-limit' };
    const terminal = board.outcome();
    if (terminal) return terminalValue(terminal);
    const current = gain(board.fen()), isChecked = checked(board);
    const solverTurn = board.turn() === solverColor, legal = board.moves(), tactical = [];
    if (!legal.length) return { kind: 'unknown', reason: 'missing-terminal-outcome' };
    // A defender may draw or mate with a quiet move. Inspect all such direct
    // terminal replies before stand-pat or a horizon estimate can support gain.
    if (!solverTurn && !isChecked) for (const move of legal) {
      const reply = await moved(board, move, async child => {
        if (!await visit()) return { kind: 'unknown', reason: 'capture-visit-limit' };
        const outcome = child.outcome(); return outcome ? terminalValue(outcome) : null;
      });
      if (reply && ['defender-win', 'draw', 'unknown'].includes(reply.kind)) return reply;
    }
    // A solver mate in one is exact even at the non-check capture horizon.
    // Otherwise a defender recapture can look like a material refutation when
    // it actually permits an immediate quiet mating move (Poc3m).
    if (solverTurn && !remaining && !isChecked) for (const move of legal) {
      const reply = await moved(board, move, async child => {
        if (!await visit()) return { kind: 'unknown', reason: 'capture-visit-limit' };
        const outcome = child.outcome();
        return outcome?.reason === 'checkmate' ? terminalValue(outcome) : null;
      });
      if (reply?.kind === 'solver-win' || reply?.kind === 'unknown') return reply;
    }
    if (!remaining && !isChecked) {
      totals.horizonTruncated = true; totals.tacticalLeaves++;
      return { kind: 'material', gain: current, horizon: true };
    }
    if (!remaining && !extensions) {
      totals.checkExtensionLimitReached = true;
      return { kind: 'unknown', reason: 'check-evasion-extension-limit' };
    }
    if (!remaining) totals.checkExtensions++;
    for (const move of legal) {
      const san = board.san(move);
      if (typeof san !== 'string') throw new Error('Missing material audit notation.');
      if (isChecked || san.includes('x') || san.includes('=') || /[+#]$/.test(san)) tactical.push(move);
    }
    let best = isChecked ? null : { kind: 'material', gain: current, standPat: true }, unknown = null;
    // Target-directed quiescence: an optional unknown solver branch cannot
    // erase an already adequate known choice; a known defensive refutation
    // similarly cannot be erased by some other unresolved defense.
    if (best && (solverTurn ? support(best) : failure(best))) { totals.goalCutoffs++; return best; }
    for (const move of tactical) {
      const value = await moved(board, move, child => audit(child, Math.max(0, remaining - 1), extensions - Number(!remaining)));
      if (value.kind === 'unknown') { unknown ||= value; continue; }
      if (!best || (solverTurn ? numeric(value) > numeric(best) : numeric(value) < numeric(best))) best = value;
      if (solverTurn ? support(best) : failure(best)) { totals.goalCutoffs++; return best; }
    }
    return unknown || best || { kind: 'unknown', reason: 'no-settling-choice' };
  }
  async function auditPosition(position, step) {
    const scan = await preflight(position, 'capture-audit', step);
    if (!scan.complete) return { kind: 'unknown', reason: 'incomplete-audit-preflight' };
    if (scan.terminal) return terminalValue(scan.terminal);
    if (scan.turn !== solverColor && scan.mateMoves.length) return { kind: 'defender-win', reason: 'immediate-mate-defense' };
    if (scan.turn !== solverColor && scan.moves.some(row => row.terminal?.result === '1/2-1/2')) return { kind: 'draw', reason: 'immediate-draw-defense' };
    const board = createBoard(position);
    try { return await audit(board, settings.capturePlies); }
    finally { board.dispose(); }
  }
  async function finishingCapture(scan, step) {
    const adequate = [], unresolved = [];
    for (const move of scan.moves.filter(row => (row.capture || row.promotion)
      && !row.terminal && row.afterBalance - baseline >= settings.minimumGain)) {
      const stable = await auditPosition(move.afterFen, step);
      if (stable.kind === 'unknown' || stable.kind === 'solver-win') unresolved.push(move.move);
      else if (stable.kind === 'material' && stable.gain >= settings.minimumGain) adequate.push({ move, gain: stable.gain, settling: stable });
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
        trace.push({ role: 'audit', worstCaptureGain: finish.gain, settling: finish.settling });
        return result('capture-supported', 'single-adequate-immediate-capture', { solverMoves: step, gain: finish.gain,
          finishAnswerPolicy: 'Single adequate immediate capture among bounded audited captures; quiet winning alternatives were not excluded.' });
      }
    }
    const found = await search(currentFen, 2, 'solver', step);
    if (!found.lines) return result('unverified', found.receipt ? searchReason(found.receipt) : 'incomplete-tactical-preflight',
      { routing: found.receipt?.lines?.some(line => line.score?.type === 'mate') ? 'mate-analysis' : null });
    const [first, second] = found.lines;
    const scoreSeparation = second?.score.type === 'mate' ? 'cp-over-losing-mate'
      : second ? 'centipawn-gap' : 'only-legal-move';
    const gapCp = second?.score.type === 'cp' ? first.score.value - second.score.value : null;
    if (scoreSeparation === 'centipawn-gap' && gapCp < settings.minGapCp) {
      return result('rejected', 'no-clear-engine-move', { gapCp, step });
    }
    const selected = scan.moves.find(row => row.move === first.pv[0]);
    if (!selected) throw new Error('Selected engine move lacks its legal preflight.');
    currentFen = selected.afterFen;
    trace.push({ role: 'solver', step, move: selected.move, scoreSeparation, gapCp,
      topCp: first.score.value, secondCp: second?.score.type === 'cp' ? second.score.value : null,
      secondMate: second?.score.type === 'mate' ? second.score.value : null, fen: currentFen, source: 'engine' });
    const defended = await preflight(currentFen, 'defender-after-attack', step);
    if (!defended.complete) return result('unverified', 'incomplete-tactical-preflight');
    if (defended.terminal) return result('unverified', 'terminal-not-material');
    if (defended.mateMoves.length) return result('unverified', 'defender-immediate-mate', { matingReplies: [...defended.mateMoves] });
    if (defended.moves.some(row => row.terminal?.result === '1/2-1/2')) return result('unverified', 'defender-immediate-draw');
    if (gain(currentFen) >= settings.minimumGain) {
      const lower = await auditPosition(currentFen, step);
      trace.push({ role: 'audit', immediateGain: gain(currentFen), worstCaptureGain: lower.kind === 'material' ? lower.gain : null, settling: lower });
      if (lower.kind === 'material' && lower.gain >= settings.minimumGain) {
        const mixed = trace.some(row => row.role === 'solver' && row.scoreSeparation === 'cp-over-losing-mate');
        return result('engine-supported', mixed ? 'engine-order-and-bounded-tactical-audit'
          : 'engine-gap-and-bounded-tactical-audit', { solverMoves: step, gain: lower.gain });
      }
      if (lower.kind === 'unknown') return result('unverified', 'material-settling-unresolved', { step, settling: lower });
      if (lower.kind === 'solver-win') return result('route-to-mate', 'audit-solver-winning-continuation', { step, settling: lower, routing: 'mate-analysis' });
      if (lower.kind === 'defender-win' || lower.kind === 'draw') return result('unverified', 'audit-' + lower.kind, { step, settling: lower });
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
