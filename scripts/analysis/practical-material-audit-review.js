'use strict';

// Diagnostic replay of the frozen two-ply audit. Not an alternative verifier:
// the checks-off arm omits threats and is never used to accept a puzzle.
const assert = require('node:assert/strict');
const { makeRules, materialBalance } = require('../screen-puzzles');
const rules = makeRules();
const counts = (rows, key) => rows.reduce((out, row) => (out[key(row)] = (out[key(row)] || 0) + 1, out), {});
function boundedAudit(fen, solverColor, baseline, settings, includeChecks) {
  let visits = 0;
  function walk(position, remaining, path) {
    visits++;
    if (visits > settings.captureNodeLimit) return { value: null, reason: 'budget', path };
    const board = rules.createBoard(position);
    try {
      const terminal = board.outcome();
      if (terminal) return { value: null, reason: 'terminal-' + terminal.reason, terminal, path };
      const gain = materialBalance(board.fen(), solverColor) - baseline, checked = board.isCheck();
      if (!remaining) return checked ? { value: null, reason: 'in-check-horizon', path } : { value: gain };
      const tactical = board.moves().filter(move => {
        const san = board.san(move);
        return checked || san.includes('x') || san.includes('=') || includeChecks && /[+#]$/.test(san);
      });
      if (!tactical.length) return { value: gain };
      const solverTurn = board.turn() === solverColor;
      let best = checked ? solverTurn ? -Infinity : Infinity : gain;
      for (const move of tactical) {
        const san = board.san(move); assert(board.push(move));
        const child = board.fen(); board.undo();
        const result = walk(child, remaining - 1, [...path, { move, san }]);
        // Preserve the original global unknown propagation for comparison.
        if (result.value === null) return result;
        best = solverTurn ? Math.max(best, result.value) : Math.min(best, result.value);
      }
      return { value: Number.isFinite(best) ? best : null };
    } finally { board.dispose(); }
  }
  return { ...walk(fen, settings.capturePlies, []), visits };
}
function reviewMaterialAudits(rows) {
  const audits = [];
  for (const row of rows) {
    let fen = row.fen;
    for (const [index, trace] of row.result.trace.entries()) {
      if (trace.fen) fen = trace.fen;
      if (trace.role !== 'audit' || trace.immediateGain === undefined) continue;
      const checks = boundedAudit(fen, row.solverColor, row.result.baseline, row.result.settings, true);
      const captures = boundedAudit(fen, row.solverColor, row.result.baseline, row.result.settings, false);
      assert.equal(checks.value, trace.worstCaptureGain, `saved audit ${row.id}:${index}`);
      audits.push({ id: row.id, category: row.category, status: row.status, index, fen,
        baseline: row.result.baseline, solverColor: row.solverColor, logged: trace, checks, captures });
    }
  }
  const unresolved = audits.filter(a => a.checks.value === null);
  const settledWithoutChecks = unresolved.filter(a => a.captures.value >= 200);
  const terminal = unresolved.filter(a => a.checks.terminal);
  return { scope: 'Local recursion-only replay of logged immediate-gain audits at identical FENs. No engine calls or full-screen rerun. Checks-off is diagnostic, not a safe acceptance policy.',
    auditCount: audits.length, auditValuesReproduced: true, unresolved: unresolved.length,
    unresolvedReasons: counts(unresolved, a => a.checks.reason),
    terminalUnknowns: { count: terminal.length,
      solverCheckmates: terminal.filter(a => a.checks.terminal.reason === 'checkmate'
        && a.checks.terminal.result === (a.solverColor === 'w' ? '1-0' : '0-1')).length },
    checksOffSettles: { audits: settledWithoutChecks.length, puzzles: new Set(settledWithoutChecks.map(a => a.id)).size,
      byFinalStatus: counts([...new Set(settledWithoutChecks.map(a => a.id))].map(id => rows.find(r => r.id === id)), a => a.status) },
    audits };
}
module.exports = { boundedAudit, reviewMaterialAudits };
