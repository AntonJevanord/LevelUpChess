'use strict';

// A new adapter for the practical-screen experiment. The frozen UCI transport
// owns timeout/abort teardown, so a failed search cannot leak stale bestmoves
// into a later request. Old experiment adapters and receipts are unchanged.
const { UciEngine } = require('../../balance/uci');
const { MOVE, parseMultiPVInfo } = require('../multipv-uci');

function integer(value, name, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new Error(`Invalid ${name}.`);
  return value;
}
function scoreOrder(a, b) {
  const category = s => s.type === 'mate' ? s.value > 0 ? 2 : 0 : 1;
  if (category(a) !== category(b)) return category(a) - category(b);
  if (a.type === 'cp') return a.value - b.value;
  return b.value - a.value; // Fast wins and slower losses are preferable.
}
function validLine(row) {
  return row && Number.isInteger(row.depth) && row.depth > 0
    && ['cp', 'mate'].includes(row.score?.type) && Number.isSafeInteger(row.score.value)
    && !row.score.bound && !row.bound && (row.score.type !== 'mate' || row.score.value !== 0)
    && Array.isArray(row.pv) && row.pv.length && row.pv.every(move => MOVE.test(move));
}

function selectValidDepth(rawLines, expected, bestmove) {
  integer(expected, 'variation count', 64);
  if (!Array.isArray(rawLines) || rawLines.some(line => typeof line !== 'string') || !MOVE.test(bestmove || '')) {
    throw new Error('A complete raw UCI transcript and legal bestmove are required.');
  }
  const active = new Map(), completed = [];
  let maximumDepth = null, finalStats = null;
  const rejected = { boundedOrInvalid: 0, duplicateFirstMoves: 0, unorderedScores: 0, orphanRanks: 0 };
  for (const raw of rawLines) {
    const row = parseMultiPVInfo(raw); if (!row) continue;
    if (row.nodes !== undefined || row.time !== undefined) finalStats = row;
    if (row.depth === undefined) continue;
    maximumDepth = Math.max(maximumDepth ?? 0, row.depth);
    if (!row.score || !row.pv?.length || row.multipv > expected) continue;
    let frame = active.get(row.depth);
    if (!frame || row.multipv === 1 && frame.ranks.has(1)) {
      frame = { ranks: new Map(), complete: false }; active.set(row.depth, frame);
    }
    // Preserve a fully emitted snapshot while a later aspiration update or
    // deeper iteration is incomplete. Never mix its ranks with a new rank 1.
    if (frame.complete) continue;
    if (row.multipv !== 1 && !frame.ranks.has(1)) { rejected.orphanRanks++; continue; }
    frame.ranks.set(row.multipv, row);
    const lines = Array.from({ length: expected }, (_, i) => frame.ranks.get(i + 1));
    if (!lines.every(Boolean)) continue;
    if (!lines.every(validLine)) { rejected.boundedOrInvalid++; continue; }
    if (new Set(lines.map(line => line.pv[0])).size !== expected) { rejected.duplicateFirstMoves++; continue; }
    if (lines.some((line, i) => i && scoreOrder(lines[i - 1].score, line.score) < 0)) { rejected.unorderedScores++; continue; }
    frame.complete = true; completed.push({ depth: row.depth, lines });
  }
  // Prefer the newest finished frame when the same depth was completed again.
  const eligible = completed.filter(frame => frame.lines[0].pv[0] === bestmove).reverse();
  eligible.sort((a, b) => b.depth - a.depth);
  const selected = eligible[0];
  if (!selected) return { complete: false, reason: completed.length ? 'bestmove-differs-from-valid-depth' : 'no-valid-complete-depth',
    depth: null, maximumDepth, lines: [], finalStats, bestmoveConsistent: false,
    newerDepthIncomplete: maximumDepth !== null, rejectedFrames: rejected };
  return { complete: true, depth: selected.depth, maximumDepth, lines: selected.lines, finalStats,
    bestmoveConsistent: true, newerDepthIncomplete: selected.depth !== maximumDepth, rejectedFrames: rejected };
}

class PracticalEngine extends UciEngine {
  constructor({ path, options = {} } = {}) {
    if (Object.keys(options).some(key => key !== 'timeoutMs')) throw new Error('Only the protocol watchdog is configurable for this standard-chess screen.');
    super({ path, variant: 'chess', options: { threads: 1, hash: 32, skill: 20, timeoutMs: options.timeoutMs ?? 180000 } });
  }
  async start(options = {}) {
    try { const metadata = await super.start(options); this._spin('MultiPV', 2); return metadata; }
    catch (error) { await this.close(); throw error; }
  }
  async analyze({ fen, multipv = 2, nodes = 250000, depth = 14, signal, legalMoveCount } = {}) {
    if (typeof fen !== 'string' || !fen.trim() || /[\r\n\0]/.test(fen) || fen.length > 65536) throw new Error('Invalid analysis FEN.');
    integer(multipv, 'MultiPV count', 64); integer(nodes, 'node budget', 1000000000);
    integer(depth, 'depth budget', 128); integer(legalMoveCount, 'legal move count', 512);
    return this._run(signal, async () => {
      this._requireReady();
      await this._exchange([this._spin('MultiPV', multipv), 'isready'], (line, done) => { if (line === 'readyok') done(); });
      const rawLines = [], started = Date.now();
      return this._exchange([`position fen ${fen}`, `go depth ${depth} nodes ${nodes}`], (line, done) => {
        if (line.startsWith('info ')) { parseMultiPVInfo(line); rawLines.push(line); }
        if (!line.startsWith('bestmove ')) return;
        const bestmove = line.split(/\s+/)[1];
        if (!MOVE.test(bestmove || '')) throw new Error('The nonterminal screen returned no legal bestmove.');
        const expected = Math.min(multipv, legalMoveCount), snapshot = selectValidDepth(rawLines, expected, bestmove);
        done({ bestmove, requestedMultiPV: multipv, expectedVariations: expected,
          nodeBudget: nodes, depthBudget: depth, elapsedMs: Date.now() - started,
          ...snapshot, rawLines,
          scope: 'Budgeted standard-chess engine analysis. A valid earlier common-depth snapshot is used only when its first move agrees with final bestmove.' });
      });
    });
  }
}

module.exports = { PracticalEngine, selectValidDepth };
