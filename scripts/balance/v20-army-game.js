'use strict';

// Reuse the established gated move loop, but keep army-panel records and
// validation independent from the earlier grant-versus-board study formats.
const { isDeepStrictEqual } = require('node:util');
const { createGatedStudy } = require('./gated-study-runner');
const { pieceMap, pocketLetters } = require('../../src/profile-fen');
const { makeOpeningEvaluation, unavailableOpeningEvaluation } = require('./opening-evaluation');
const shared = createGatedStudy({ openings: true });
const statuses = new Set(['completed', 'truncated', 'aborted', 'error']);
function contextFor(plan, game) {
  const pair = plan.pairs[game.pairIndex], base = plan.groups.find(row => row.id === game.groupId);
  if (!pair || !base || pair.groupId !== game.groupId) throw new Error('Unknown army-panel pair or profile.');
  const comparison = { id: game.comparisonId, grantArmy: plan.armies[pair.a].army, boardArmy: plan.armies[pair.b].army };
  return { pair, group: { ...base, comparisons: [comparison], schedule: [game] },
    white: game.aColor === 'w' ? comparison.grantArmy : comparison.boardArmy,
    black: game.aColor === 'w' ? comparison.boardArmy : comparison.grantArmy };
}
function openingFor(plan, game, rules) {
  const context = contextFor(plan, game);
  const startFen = rules.startingFen(context.white, context.black);
  return { ...context, startFen, opening: shared.openingFor(game, rules, startFen) };
}
async function playGame(options) {
  const { manifest, game, rules } = options;
  // Prefix legality and retained gate rights are checked before any search.
  // An invalid declaration pauses the run; it is not a chess loss.
  const context = openingFor(manifest.plan, game, rules);
  const record = await shared.playGame({ ...options, group: context.group });
  return { ...record, pairIndex: game.pairIndex, caseIndex: game.caseIndex };
}
async function validateRecord(record, { manifest, game, rules }) {
  const { group, startFen, opening } = openingFor(manifest.plan, game, rules);
  for (const field of ['id', 'pairId', 'comparisonId', 'groupId', 'aColor', 'pairIndex', 'caseIndex', 'openingId']) {
    if (record?.[field] !== game[field]) throw new Error(`Army journal changed its ${field}.`);
  }
  if (record.runId !== manifest.runId || record.engineSha256 !== manifest.engineSha256
    || record.profileHash !== group.profile.hash || record.registryHash !== group.profile.registryHash
    || record.startFen !== startFen || !statuses.has(record.status)
    || !Number.isFinite(record.durationMs) || record.durationMs < 0
    || !Number.isSafeInteger(record.attempt) || record.attempt < 1
    || !Array.isArray(record.moves) || !Array.isArray(record.sans)
    || record.moves.length !== record.sans.length || record.moves.length > manifest.plan.settings.maxPlies
    || record.status === 'truncated' && record.moves.length !== manifest.plan.settings.maxPlies
    || !isDeepStrictEqual(record.openingMoves, game.openingMoves)
    || !isDeepStrictEqual(record.moves.slice(0, game.openingMoves.length), game.openingMoves)
    || !isDeepStrictEqual(record.openingDiagnostics, opening)
    || record.firstSearch && (record.firstSearch.fen !== opening.fen || record.firstSearch.color !== opening.color)) {
    throw new Error('Army journal changed its declared identity, history or opening context.');
  }
  const evaluationContext = { fen: opening.fen, openingPlies: game.openingMoves.length, color: opening.color,
    engineSha256: manifest.engineSha256, strength: { skill: manifest.plan.settings.skill },
    limits: { nodes: manifest.plan.settings.nodes }, attempt: record.attempt };
  const expectedEvaluation = record.firstSearch ? makeOpeningEvaluation(evaluationContext, { scoreInfo: record.firstSearch.info })
    : unavailableOpeningEvaluation(evaluationContext, 'no-first-post-opening-search');
  if (!isDeepStrictEqual(record.openingEvaluation, expectedEvaluation)) throw new Error('Army journal changed its first-search diagnostic.');
  const board = rules.createBoard(startFen), gateEvents = [];
  try {
    for (const [index, move] of record.moves.entries()) {
      const before = board.fen(), color = board.turn();
      if (board.outcome() || board.san(move) !== record.sans[index] || !board.push(move)) throw new Error(`Army journal history does not replay at ply ${index + 1}.`);
      if (pocketLetters(before).length > pocketLetters(board.fen()).length) gateEvents.push({ ply: index + 1,
        color, move, san: record.sans[index], checking: /[+#]$/.test(record.sans[index]) });
    }
    if (board.fen() !== record.finalFen || !isDeepStrictEqual(record.gateEvents, gateEvents)
      || record.finalPocket !== pocketLetters(record.finalFen) || record.remainingRights !== record.finalFen.split(' ')[2]) {
      throw new Error('Army journal changed its final position, gate rights or reserves.');
    }
    const outcome = board.outcome();
    if (record.status === 'completed' ? !outcome || record.result !== outcome.result || record.reason !== outcome.reason
      : record.result !== '*' || outcome) throw new Error('Army journal changed its terminal result.');
  } finally { board.dispose(); }
  return true;
}
async function preflightProfile({ group, rules, engine, signal, log = () => {} }) {
  const result = await shared.preflightGroup({ group: { ...group,
    grant: { label: group.label || group.id }, comparisons: [], schedule: [] }, rules, engine, signal, log });
  return { ...result, scope: 'Declared movement, capture, promotion, castling and gating probes for this shared profile. Every actual army opening is separately checked immediately before its game.' };
}
module.exports = { contextFor, openingFor, playGame, validateRecord, preflightProfile };
