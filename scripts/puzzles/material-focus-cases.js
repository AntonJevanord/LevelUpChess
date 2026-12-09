'use strict';

// Two archived questions for a bounded investigation. Continuations below are
// screening evidence, never certificates or evidence of root-move uniqueness.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { isDeepStrictEqual } = require('node:util');
const audit = require('../review-goal-screen-001');
const routed = require('./goal-screen-run');
const { FORMAT: SCREEN_FORMAT, validateGoalSearch, itemDescriptor } = require('./goal-screen-engine');
const { nativeParity } = require('./native-parity');
const { analysePV, exactScore } = require('./goal-screen-policy');
const { getPlayableProfile } = require('../../src/design-options');
const { createGatedRules } = require('../balance/grant-gating');

const FORMAT = 'levelup-material-focus-cases-v1';
const PREFIXES = Object.freeze(['878062ebce3318df', '8a58b989079c4f']);
const ROOT = path.resolve(__dirname, '../..');
const sha = routed.sha;
const plain = value => JSON.parse(JSON.stringify(value));

function boardAtRoot(item) {
  const board = item.rules.createBoard(item.position.initialFen);
  try {
    for (const move of item.initialMoves) {
      if (board.outcome() || !board.push(move)) throw new Error('The focused source history is illegal.');
    }
    if (board.fen() !== item.fen || board.turn() !== item.solverColor || board.outcome()) throw new Error('The focused source history does not reach its live root.');
    return board;
  } catch (error) { board.dispose(); throw error; }
}

function childForMove(focusCase, move, rank) {
  const item = focusCase.item, board = boardAtRoot(item);
  try {
    if (!board.moves().includes(move)) throw new Error('The focused first move is illegal.');
    const san = board.san(move);
    if (!board.push(move)) throw new Error('The focused first move was rejected.');
    const initialMoves = [...item.initialMoves, move], fen = board.fen(), outcome = board.outcome();
    return { ...item, id: sha(['material-focus-child-v1', item.id, move, fen, initialMoves]),
      caseId: focusCase.id, rootMove: move, rootRank: rank, rootSan: san,
      initialMoves, fen, solverColor: board.turn(), rank,
      screenEligible: !outcome, outcome,
      scope: 'Native scores at this child use the defender-to-move perspective.' };
  } finally { board.dispose(); }
}

async function loadFocusCases({ evidence = audit.inputs() } = {}) {
  audit.validateJournals(evidence);
  const parentFile = path.join(ROOT, 'experiments/puzzles/results/multipv-broad-001.probe.json.gz');
  const parentBytes = zlib.gunzipSync(fs.readFileSync(parentFile)), parent = JSON.parse(parentBytes), { hash, ...body } = parent;
  if (hash !== sha(body)) throw new Error('The retained parent probe checksum changed.');
  const cases = [], rulesByVariant = new Map();
  for (const prefix of PREFIXES) {
    const matches = evidence.screens.filter(row => row.id.startsWith(prefix));
    if (matches.length !== 1) throw new Error('The focused material question is absent or ambiguous.');
    const screen = matches[0], p = screen.receipt.position, profile = getPlayableProfile(p.variant);
    if (!profile || profile.hash !== p.profileHash) throw new Error('The exact focused profile is unavailable.');
    const parents = parent.declaration.positions.filter(row => row.profileHash === p.profileHash && row.gameId === screen.gameId
      && row.initialFen === p.initialFen && isDeepStrictEqual(row.initialMoves, p.initialMoves.slice(0, -1)));
    if (parents.length !== 1) throw new Error('The focused history does not match its retained original prefix.');
    let rules = rulesByVariant.get(p.variant);
    if (!rules) { rules = await createGatedRules({ profile }); rulesByVariant.set(p.variant, rules); }
    const attempt = evidence.attempts.find(row => row.id === screen.id);
    const nomination = attempt?.tasks?.find(task => task.result?.nomination)?.result.nomination;
    const item = { id: screen.id, profile, rules, initialMoves: [...p.initialMoves], fen: p.fen, solverColor: p.solverColor,
      position: plain(parents[0]), rank: nomination?.rank || 2,
      row: { nomination: nomination || { move: p.initialMoves.at(-1), fenAfterMove: p.fen, opponentToMove: p.solverColor,
        possibleMissedRecapture: Boolean(screen.decision.diagnostics?.sourceRecaptureContext) } } };
    routed.validateScreen(screen, item, evidence.owner.settings, evidence.owner.identity.engineSha256, undefined, new Set(screen.reusedGoals));
    const board = boardAtRoot(item);
    let alternatives;
    try {
      alternatives = screen.receipt.search.lines.slice(0, 2).map((line, index) => ({ rank: index + 1, move: line.pv[0],
        san: board.san(line.pv[0]), pv: [...line.pv], score: plain(line.score),
        material: plain(screen.decision.diagnostics.material[index]),
        scorePerspective: 'original solver to move at the focused root' }));
    } finally { board.dispose(); }
    if (alternatives.length !== 2 || new Set(alternatives.map(row => row.move)).size !== 2) throw new Error('The focused case lacks two distinct recorded alternatives.');
    const focusCase = { id: screen.id, gameId: screen.gameId, item, screenHash: screen.hash,
      root: plain(p), summary: { gameId: screen.gameId, alternatives: alternatives.map(({rank,move,san}) => ({rank,move,san})) },
      alternatives, archivedSearch: plain(screen.receipt.search),
      source: { screenHash: screen.hash, ownerHash: evidence.owner.hash, retainedParentId: parents[0].id } };
    focusCase.childItems = alternatives.map(row => childForMove(focusCase, row.move, row.rank));
    cases.push(focusCase);
  }
  return { format: FORMAT, source: { ownerHash: evidence.owner.hash, manifestSha256LF: evidence.manifestSha256LF,
    parentOwnerSha256: sha(parentBytes), files: evidence.manifest ? plain(evidence.manifest.sources) : JSON.parse(fs.readFileSync(path.join(ROOT,
      'experiments/puzzles/results/goal-screen-001.sources.json'), 'utf8')).sources }, cases,
    scope: 'Two exact archived post-mistake roots, trusted profiles, legal prefixes and recorded alternatives. Original five-line rank selection and complete baseline import are outside this focused question.' };
}

function settingsFor(settings = {}) {
  const selected = { maxMoves: settings.maxMoves ?? 3, minimumGain: settings.minimumGain ?? 200, settlePlies: settings.settlePlies ?? 4 };
  if (!Number.isInteger(selected.maxMoves) || selected.maxMoves < 1 || selected.maxMoves > 5
    || !Number.isSafeInteger(selected.minimumGain) || selected.minimumGain < 1
    || !Number.isInteger(selected.settlePlies) || selected.settlePlies < 1 || selected.settlePlies > 8) throw new Error('Choose valid focused material bounds.');
  return selected;
}

function summarizeContinuation(focusCase, move, childReceipt, settings = {}) {
  const selected = settingsFor(settings), alternative = focusCase.alternatives.find(row => row.move === move);
  if (!alternative) throw new Error('The continuation does not belong to a selected first move.');
  const child = focusCase.childItems.find(row => row.rootMove === move);
  if (!child) throw new Error('The selected focused child is missing.');
  const base = { caseId: focusCase.id, gameId: focusCase.gameId, rank: alternative.rank, move, san: alternative.san,
    solverColor: focusCase.root.solverColor, defenderColor: child.solverColor, settings: selected,
    scope: 'A legal native continuation is screening evidence only; this does not certify forced gain, uniqueness or a puzzle.' };
  const unknown = (reason, more = {}) => ({ ...base, status: 'unknown', qualifies: null, reason, ...more });
  if (!child.screenEligible) return unknown('fixed-move-is-terminal', { outcome: child.outcome });
  if (!childReceipt?.search) return unknown('missing-child-search');
  if (childReceipt.format !== SCREEN_FORMAT || !/^[a-f0-9]{64}$/.test(childReceipt.engineSha256 || '')
    || !isDeepStrictEqual(childReceipt.settings, { nodes: childReceipt.settings?.nodes, multipv: 2, skill: 20, threads: 1, hashMb: 32, timeoutMs: 60000 })) {
    throw new Error('The child continuation lacks its native screening identity.');
  }
  const { descriptor, legalMoves } = validateGoalSearch(childReceipt.search, child, childReceipt.settings?.nodes);
  const parity = nativeParity({ nativeMoves: childReceipt.nativeParity?.nativeMoves, archivedMoves: legalMoves,
    fen: child.fen, profileHash: child.profile.hash });
  if (!isDeepStrictEqual(childReceipt.position, descriptor.position) || !parity.equal
    || !isDeepStrictEqual(childReceipt.nativeParity, parity) || childReceipt.cache?.key !== itemDescriptor(child).cacheKey) {
    throw new Error('The child continuation is bound to different rules or history.');
  }
  const search = childReceipt.search, best = search.lines[0];
  if (!search.complete || !search.bestmoveConsistent || !best || !exactScore(best.score)) return unknown('incomplete-or-bounded-defender-search');
  const pv = [move, ...best.pv], material = analysePV({ rules: focusCase.item.rules, profile: focusCase.item.profile,
    initialFen: focusCase.root.initialFen, initialMoves: focusCase.root.initialMoves, fen: focusCase.root.fen,
    solverColor: focusCase.root.solverColor, pv, ...selected });
  const details = { pv, defenderScore: plain(best.score), scorePerspective: 'defender to move AFTER the selected first move; not a root-score estimate',
    depth: search.depth, material };
  const board = boardAtRoot(focusCase.item);
  let outcome = null;
  try { for (const played of pv) { if (!board.push(played)) throw new Error('Rejected focused continuation.'); outcome = board.outcome(); } }
  finally { board.dispose(); }
  if (outcome) return unknown('terminal-continuation-needs-its-own-goal', { ...details, outcome });
  if (material.status === 'unknown') return unknown(material.reason, details);
  if (pv.length < selected.maxMoves * 2) return unknown('continuation-shorter-than-core-horizon', details);
  if (material.pvEndedDuringSettling || material.reason === 'pv-tactical-continuation-exceeds-settling-window') {
    return unknown('continuation-does-not-complete-pv-settling', details);
  }
  return { ...base, ...details, status: 'screened', qualifies: Boolean(material.qualifies), reason: material.reason };
}

function compareContinuations(summaries) {
  const scope = 'Heuristic comparison of selected continuations only. No root uniqueness, forcedness or puzzle is certified.';
  if (!Array.isArray(summaries) || summaries.length !== 2 || summaries[0].caseId !== summaries[1].caseId
    || summaries[0].move === summaries[1].move) throw new Error('Compare the two distinct alternatives from one focused root.');
  if (summaries.some(row => row.status === 'unknown' || row.qualifies === null)) return { status: 'unknown', reason: 'an-alternative-remains-incomplete-or-uncertain', proofRequired: true, scope };
  const qualified = summaries.filter(row => row.qualifies === true);
  if (qualified.length === 2) return { status: 'likely-ambiguous', reason: 'both-continuations-predict-qualifying-gain', proofRequired: true, scope };
  if (qualified.length === 1) return { status: 'single-promising-continuation', move: qualified[0].move,
    reason: 'only-one-complete-native-continuation-predicts-the-goal', proofRequired: true, scope };
  return { status: 'no-current-material-signal', reason: 'neither-saved-continuation-predicts-the-goal', proofRequired: true, scope };
}

module.exports = { FORMAT, PREFIXES, boardAtRoot, childForMove, loadFocusCases, settingsFor, summarizeContinuation, compareContinuations };
