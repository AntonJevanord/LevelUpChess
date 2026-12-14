'use strict';

// Separate diagnostic adapter. The frozen best-line parser in balance/uci.js
// is deliberately unchanged, as are all existing mining identities.
const { UciEngine } = require('../balance/uci');
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;

function positive(value, name) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${name}.`);
  return value;
}
function parseMultiPVInfo(raw) {
  if (!/^info (?:depth|seldepth|score|nodes|time|multipv)\b/.test(raw)) return null;
  const row = { raw };
  for (const key of ['depth', 'seldepth', 'multipv', 'nodes', 'nps', 'time']) {
    const match = raw.match(new RegExp(`\\b${key} (\\d+)`));
    if (match) {
      const value = Number(match[1]);
      if (!Number.isSafeInteger(value) || value < (key === 'multipv' ? 1 : 0)) throw new Error('Invalid numeric MultiPV output.');
      row[key] = value;
    }
  }
  row.multipv ??= 1;
  const score = raw.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/);
  if (score) {
    const value = Number(score[2]);
    if (!Number.isSafeInteger(value)) throw new Error('Invalid MultiPV score.');
    row.score = { type: score[1], value, ...(score[3] ? { bound: score[3] } : {}) };
  }
  const pv = raw.match(/\bpv (.+)$/);
  if (pv) {
    row.pv = pv[1].trim().split(/\s+/);
    if (row.pv.some(move => !MOVE.test(move))) throw new Error('Invalid MultiPV move.');
  }
  return row;
}

function selectCoherentDepth(rawLines, expected, bestmove) {
  positive(expected, 'expected variation count');
  const depths = new Map(), completed = new Map(); let maximumDepth = null, finalStats = null;
  for (const raw of rawLines) {
    const row = parseMultiPVInfo(raw);
    if (!row) continue;
    if (row.nodes !== undefined || row.time !== undefined) finalStats = row;
    if (row.depth === undefined) continue;
    maximumDepth = Math.max(maximumDepth ?? 0, row.depth);
    if (!row.score || !row.pv?.length || row.multipv > expected) continue;
    let frame = depths.get(row.depth);
    if (!frame || row.multipv === 1 && frame.ranks.has(1)) {
      frame = { ranks: new Map(), complete: false }; depths.set(row.depth, frame);
    }
    // Keep a finished frame intact if another aspiration update starts but
    // stops before the other ranks arrive, even at the same numeric depth.
    if (frame.complete) continue;
    frame.ranks.set(row.multipv, row);
    const lines = Array.from({ length: expected }, (_, index) => frame.ranks.get(index + 1));
    if (lines.every(Boolean) && new Set(lines.map(line => line.pv[0])).size === expected) {
      completed.set(row.depth, lines); frame.complete = true;
    }
  }
  for (const depth of [...completed.keys()].sort((a, b) => b - a)) {
    const lines = completed.get(depth);
    const bestmoveConsistent = lines[0].pv[0] === bestmove;
    return { complete: true, depth, maximumDepth, lines, finalStats,
      bestmoveConsistent, newerDepthIncomplete: depth !== maximumDepth };
  }
  return { complete: false, depth: null, maximumDepth, lines: [], finalStats,
    bestmoveConsistent: false, newerDepthIncomplete: maximumDepth !== null };
}

function exactCentipawnGap(snapshot) {
  if (!snapshot.complete) return { status: 'no-complete-depth', cp: null };
  if (!snapshot.bestmoveConsistent) return { status: 'bestmove-differs-from-complete-depth', cp: null };
  if (snapshot.lines.length < 2) return { status: 'one-variation', cp: null };
  const [best, second] = snapshot.lines.map(row => row.score);
  if (best.bound || second.bound) return { status: 'bounded-score', cp: null };
  if (best.type !== 'cp' || second.type !== 'cp') return { status: 'mate-score-not-centipawns', cp: null };
  if (best.value < second.value) return { status: 'unordered-scores', cp: null };
  return { status: 'exact-cp', cp: best.value - second.value };
}

class MultiPVEngine extends UciEngine {
  async start({ signal } = {}) {
    const metadata = await super.start({ signal });
    this._spin('MultiPV', 3);
    if (metadata.options['Clear Hash']?.type !== 'button') throw new Error('The matched MultiPV probe requires Clear Hash.');
    return metadata;
  }

  async searchMultiPV({ fen, moves = [], nodes = 80000, depth = null, multipv = 3, legalMoveCount, signal } = {}) {
    if (typeof fen !== 'string' || !fen || /[\r\n\0]/.test(fen) || fen.length > 65536) throw new Error('Invalid probe FEN.');
    if (!Array.isArray(moves) || moves.length > 10000 || moves.some(move => !MOVE.test(move))) throw new Error('Invalid probe history.');
    positive(nodes, 'node budget'); positive(multipv, 'MultiPV count'); positive(legalMoveCount, 'legal move count');
    if (depth !== null) positive(depth, 'search depth');
    return this._run(signal, async () => {
      this._requireReady();
      await this._exchange([this._spin('MultiPV', multipv), 'isready'], (line, done) => { if (line === 'readyok') done(); });
      const rawLines = [], started = Date.now();
      const go = `go nodes ${nodes}${depth === null ? '' : ` depth ${depth}`}`;

      return this._exchange([`position fen ${fen}${moves.length ? ` moves ${moves.join(' ')}` : ''}`, go], (line, done) => {
        if (line.startsWith('info ')) { parseMultiPVInfo(line); rawLines.push(line); }
        if (!line.startsWith('bestmove ')) return;
        const bestmove = line.split(/\s+/)[1];
        if (!MOVE.test(bestmove || '')) throw new Error('Probe returned no legal best move.');
        const expected = Math.min(multipv, legalMoveCount);
        const snapshot = selectCoherentDepth(rawLines, expected, bestmove);
        done({ requestedMultiPV: multipv, expectedVariations: expected, nodeBudget: nodes,
          bestmove, elapsedMs: Date.now() - started, ...snapshot,
          gap: exactCentipawnGap(snapshot), rawLines });
      });
    });
  }
}

module.exports = { MOVE, parseMultiPVInfo, selectCoherentDepth, exactCentipawnGap, MultiPVEngine };
