'use strict';

// Cheap, fallible routing hints. Native scores/PVs nominate a goal; only the
// independent exhaustive verifier may accept a puzzle or refute a bounded goal.
const { materialBalance } = require('../../src/puzzle-data');
const METHOD = 'fresh-multipv-goal-routing-v1';
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;

function exactScore(score) {
  return score && ['cp', 'mate'].includes(score.type) && Number.isSafeInteger(score.value)
    && !score.bound && !(score.type === 'mate' && score.value === 0);
}
// Positive means a is ranked at least as highly as b. This does not convert
// mate distances into centipawns; wins and losses have separate ordinal bands.
function scoreOrder(a, b) {
  const band = s => s.type === 'cp' ? 0 : s.value > 0 ? 1 : -1;
  const difference = band(a) - band(b);
  if (difference) return difference;
  return a.type === 'cp' ? a.value - b.value : b.value - a.value;
}
function isTacticalStep(step) { return step.capture || step.promotion || step.inCheckBefore; }

function analysePV({ rules, profile, fen, solverColor, pv, maxMoves, minimumGain, settlePlies = 4,
  initialFen = fen, initialMoves = [] }) {
  if (!Array.isArray(pv) || !pv.length || pv.length > 256 || pv.some(move => typeof move !== 'string' || !MOVE.test(move))) {
    return { status: 'unknown', reason: 'missing-or-invalid-pv', qualifies: false };
  }
  const board = rules.createBoard(initialFen), baseline = materialBalance(fen, solverColor, profile), steps = [];
  try {
    if (!Array.isArray(initialMoves) || initialMoves.some(move => typeof move !== 'string' || !MOVE.test(move))) return { status: 'unknown', reason: 'invalid-screen-history', qualifies: false };
    for (const move of initialMoves) if (board.outcome() || !board.push(move)) return { status: 'unknown', reason: 'invalid-screen-history', qualifies: false };
    if (board.fen() !== fen) return { status: 'unknown', reason: 'screen-history-does-not-reach-root', qualifies: false };
    if (board.turn() !== solverColor || board.outcome()) return { status: 'unknown', reason: 'terminal-or-wrong-turn-root', qualifies: false };
    for (const move of pv) {
      if (board.outcome() || !board.moves().includes(move)) return { status: 'unknown', reason: 'illegal-or-post-terminal-pv', qualifies: false };
      const side = board.turn(), san = board.san(move), inCheckBefore = Boolean(board.isCheck?.());
      if (!board.push(move)) return { status: 'unknown', reason: 'rejected-pv-move', qualifies: false };
      steps.push({ ply: steps.length + 1, move, side, san, inCheckBefore,
        capture: san.includes('x'), promotion: move.length === 5,
        gain: materialBalance(board.fen(), solverColor, profile) - baseline,
        outcome: board.outcome() });
    }
  } finally { board.dispose(); }
  const corePlies = maxMoves * 2;
  const captures = steps.filter(step => step.ply <= corePlies && step.side === solverColor && (step.capture || step.promotion));
  const base = { status: 'screened', baseline, qualifies: false, corePlies, settlePlies,
    solverTacticalMovesInCore: captures.map(step => step.move),
    materialTrace: steps.slice(0, corePlies + settlePlies + 1).map(({ ply, move, gain }) => ({ ply, move, gain })) };
  if (!captures.length) return { ...base, reason: 'no-solver-capture-or-promotion-in-core' };
  const anchors = steps.filter(step => step.ply % 2 === 0 && step.ply <= corePlies
    && step.gain >= minimumGain && captures.some(capture => capture.ply < step.ply) && !step.outcome);
  if (!anchors.length) return { ...base, reason: steps.length < 2 ? 'pv-missing-defender-response' : 'no-net-gain-after-core-defense' };
  let unsettled = false;
  for (const anchor of anchors) {
    let endpoint = anchor, used = 0, continuing = false;
    for (const next of steps.slice(anchor.ply)) {
      if (!isTacticalStep(next)) break;
      if (used === settlePlies) { continuing = true; break; }
      endpoint = next; used++;
    }
    if (continuing) { unsettled = true; continue; }
    if (endpoint.outcome || endpoint.gain < minimumGain) continue;
    return { ...base, qualifies: true, reason: 'root-relative-gain-survives-pv-tactical-settling',
      screenMoves: anchor.ply / 2, anchorPly: anchor.ply, gainAfterDefense: anchor.gain,
      settledPvPly: endpoint.ply, settledPvGain: endpoint.gain,
      pvEndedDuringSettling: endpoint.ply === steps.length,
      scope: 'One native continuation only; alternate replies, quiet threats and a truncated continuation may overturn this gain.' };
  }
  return { ...base, reason: unsettled ? 'pv-tactical-continuation-exceeds-settling-window' : 'pv-recapture-or-terminal-result-removes-material-signal' };
}

function routeScreen({ item, search, settings } = {}) {
  if (!item?.rules?.createBoard || typeof item.fen !== 'string' || !['w', 'b'].includes(item.solverColor)
    || !Number.isInteger(settings?.maxMoves) || settings.maxMoves < 1 || settings.maxMoves > 5
    || !Number.isSafeInteger(settings.minimumGain) || settings.minimumGain < 1
    || settings.settlePlies !== undefined && (!Number.isInteger(settings.settlePlies) || settings.settlePlies < 1 || settings.settlePlies > 8)) {
    throw new Error('Choose valid goal-screen routing inputs.');
  }
  const routes = [{ goal: 'rescue', reason: 'immediate-rescue-is-checked-independently-of-engine-scores', preferredMoves: [], pv: [] }], decisions = [];
  const result = diagnostics => ({ method: METHOD, routes, decisions, diagnostics,
    scope: 'Routing heuristics only. Skipped, deprioritized and unknown goals are not certified absent; retain them for deterministic audit sampling.' });
  const unknown = reason => {
    for (const goal of ['mate', 'material']) decisions.push({ goal, status: 'unknown', reason });
    return result({ coherentExactScreen: false, reason });
  };
  if (!search?.complete || !search.bestmoveConsistent || !Number.isInteger(search.depth) || search.depth < 1
    || !Array.isArray(search.lines) || !search.lines.length) return unknown('incomplete-or-bestmove-inconsistent-screen');
  const root = item.rules.createBoard(item.fen);
  let legalCount;
  try { legalCount = root.moves().length; }
  finally { root.dispose(); }
  const expected = Math.min(2, legalCount), lines = search.lines;
  if (!expected || lines.length !== expected || lines.some((line, index) => line.multipv !== index + 1 || line.depth !== search.depth || !exactScore(line.score))
    || new Set(lines.map(line => line.pv?.[0])).size !== expected || lines[0].pv?.[0] !== search.bestmove
    || lines.length > 1 && scoreOrder(lines[0].score, lines[1].score) < 0) return unknown('missing-bounded-or-unordered-score-frame');
  const analyses = lines.map(line => analysePV({ rules: item.rules, profile: item.profile, fen: item.fen,
    solverColor: item.solverColor, pv: line.pv, maxMoves: settings.maxMoves,
    minimumGain: settings.minimumGain, settlePlies: settings.settlePlies || 4,
    ...(Array.isArray(item.initialMoves) ? { initialFen: item.position?.initialFen || item.initialFen || item.fen,
      initialMoves: item.initialMoves } : {}) }));
  if (analyses.some(analysis => analysis.status === 'unknown')) return unknown(analyses.find(analysis => analysis.status === 'unknown').reason);
  const mateWithin = score => score.type === 'mate' && score.value > 0 && score.value <= settings.maxMoves;
  const best = lines[0], second = lines[1], bestMaterial = analyses[0], secondMaterial = analyses[1];
  const hint = { preferredMoves: [best.pv[0]], pv: best.pv.slice(0, 32) };
  if (mateWithin(best.score)) {
    if (second && mateWithin(second.score)) decisions.push({ goal: 'mate', status: 'deprioritized', reason: 'two-native-lines-report-mate-within-bound' });
    else {
      routes.push({ goal: 'mate', reason: 'native-positive-mate-within-requested-bound', screenMoves: best.score.value, ...hint });
      decisions.push({ goal: 'mate', status: 'route', reason: 'native-positive-mate-within-requested-bound' });
    }
    decisions.push({ goal: 'material', status: 'deprioritized', reason: 'mate-signal-takes-priority-over-material' });
  } else {
    decisions.push({ goal: 'mate', status: 'skipped', reason: best.score.type === 'mate' ? 'native-mate-outside-requested-bound-or-losing' : 'cp-score-alone-does-not-nominate-forced-mate' });
    if (best.score.type !== 'cp') decisions.push({ goal: 'material', status: 'unknown', reason: 'non-centipawn-screen-without-in-bound-mate-route' });
    else if (!bestMaterial.qualifies) decisions.push({ goal: 'material', status: 'skipped', reason: bestMaterial.reason });
    else if (secondMaterial?.qualifies) decisions.push({ goal: 'material', status: 'deprioritized', reason: 'two-native-lines-show-qualifying-material-gain' });
    else {
      routes.push({ goal: 'material', reason: bestMaterial.reason, screenMoves: bestMaterial.screenMoves, ...hint });
      decisions.push({ goal: 'material', status: 'route', reason: bestMaterial.reason });
    }
  }
  return result({ coherentExactScreen: true, scores: lines.map(line => ({ rank: line.multipv, move: line.pv[0], score: line.score })),
    exactCpGap: best.score.type === 'cp' && second?.score.type === 'cp' ? best.score.value - second.score.value : null,
    nativeMateDistance: mateWithin(best.score) ? best.score.value : null,
    material: analyses.map((analysis, index) => ({ rank: index + 1, ...analysis })),
    sourceRecaptureContext: Boolean(item.row?.nomination?.possibleMissedRecapture) });
}

module.exports = { METHOD, exactScore, scoreOrder, analysePV, routeScreen };
