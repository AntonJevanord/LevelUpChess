'use strict';

// Adapt Lichess-style mate-hanger nominations to the captured Pegasus rules.
// The source history and setup move are replayed before screening the solver
// position. This is a practical screen, not an all-defense mate proof.
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { planMiningGames } = require('../mining-sources');
const { traceMate } = require('./mate-screen-v3');
const { nativeParity } = require('../native-parity');
const { canonicalGatedFen } = require('../../../src/gated-fen');

const FORMAT = 'levelup-mate-hanger-candidate-v1';
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value)
  ? value : JSON.stringify(value)).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));

function parseCandidates(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || !bytes.toString('utf8').endsWith('\n')) {
    throw new Error('The mate-hanger input needs complete JSONL rows.');
  }
  const rows = bytes.toString('utf8').trimEnd().split(/\r?\n/).map((line, index) => {
    let row;
    try { row = JSON.parse(line); } catch { throw new Error(`Invalid mate-hanger JSONL row ${index + 1}.`); }
    if (row?.format !== FORMAT || typeof row.gameId !== 'string' || !row.gameId
      || !Number.isSafeInteger(row.ply) || row.ply < 0
      || typeof row.FEN !== 'string' || !row.FEN || row.FEN.length > 65536 || /[\r\n\0]/.test(row.FEN)
      || typeof row.setupMove !== 'string' || !MOVE.test(row.setupMove)
      || !Array.isArray(row.Moves) || !row.Moves.length || row.Moves.length > 64
      || row.Moves.some(move => typeof move !== 'string' || !MOVE.test(move))
      || row.Moves[0] !== row.setupMove || !['w', 'b'].includes(row.solverColor)
      || !Number.isSafeInteger(row.mateMoves) || row.mateMoves < 1 || row.mateMoves > 3
      || !['played', 'synthetic'].includes(row.source) || row.verified !== false) {
      throw new Error(`Invalid mate-hanger candidate at row ${index + 1}.`);
    }
    return row;
  });
  if (rows.length > 100000) throw new Error('Limit one hanger-screen input to 100,000 candidates.');
  return rows;
}

function indexSourceGames(source) {
  const games = planMiningGames([source], Number.MAX_SAFE_INTEGER), byId = new Map();
  for (const game of games) {
    const id = game.record.id;
    if (byId.has(id)) throw new Error(`Mate-hanger game ID ${id} is ambiguous across source profiles.`);
    byId.set(id, game);
  }
  return byId;
}

async function bindCandidate(row, games, cachedRules = new Map()) {
  const game = games.get(row.gameId);
  if (!game) throw new Error(`Mate-hanger game ${row.gameId} is absent or unfinished in the source.`);
  const { context, record } = game;
  if (row.ply >= record.moves.length || record.status !== 'completed'
    || !Array.isArray(record.openingMoves) || !isDeepStrictEqual(record.moves.slice(0, record.openingMoves.length), record.openingMoves)) {
    throw new Error(`Mate-hanger candidate ${row.gameId}:${row.ply} has no matching completed source ply.`);
  }
  let rules = cachedRules.get(context.profile.hash);
  if (!rules) {
    rules = await context.rulesFactory({ profile: context.profile });
    cachedRules.set(context.profile.hash, rules);
  }
  const board = rules.createBoard(record.startFen), history = record.moves.slice(0, row.ply);
  try {
    for (const [index, move] of history.entries()) {
      if (board.outcome() || !board.moves().includes(move) || !board.push(move)) {
        throw new Error(`Mate-hanger source move ${index + 1} is illegal.`);
      }
    }
    // The original hanger used the collector's raw WASM serializer. The
    // read-only source adapter repairs its known empty gated-rights spelling.
    // Compare the same canonical position without changing the nomination.
    const preFen = context.identity.serializationAdapter === 'canonical-empty-gated-rights-v1'
      ? canonicalGatedFen(row.FEN) : row.FEN;
    if (board.fen() !== preFen) throw new Error(`Mate-hanger pre-move FEN differs from source game ${row.gameId}:${row.ply}.`);
    const defenderColor = board.turn();
    if (row.solverColor !== (defenderColor === 'w' ? 'b' : 'w')) throw new Error('Mate-hanger solver color differs from the setup move.');
    if (board.outcome() || !board.moves().includes(row.setupMove) || !board.push(row.setupMove)) {
      throw new Error('Mate-hanger setup move is illegal or starts from a terminal position.');
    }
    if (board.turn() !== row.solverColor || board.outcome()) throw new Error('Mate-hanger setup move does not leave a live solver turn.');
    return { game, rules, profile: context.profile, initialFen: record.startFen, initialMoves: history,
      preFen, setupMove: row.setupMove, fen: board.fen(), solverColor: row.solverColor };
  } finally { board.dispose(); }
}

async function screenCandidate({ candidate, binding, analyze, perft, nodes = 250000, depth = 14, signal }) {
  if (typeof analyze !== 'function' || typeof perft !== 'function') throw new Error('Mate-hanger screening needs native analysis and move parity.');
  const board = binding.rules.createBoard(binding.fen);
  let archivedMoves;
  try { archivedMoves = board.moves(); } finally { board.dispose(); }
  const nativeMoves = await perft({ fen: binding.fen, signal });
  const parity = nativeParity({ nativeMoves, archivedMoves, fen: binding.fen, profileHash: binding.profile.hash });
  if (!parity.equal) throw new Error(`Native and archived mate-hanger moves disagree at ${candidate.gameId}:${candidate.ply}.`);
  const searches = [];
  const recordedAnalyze = async query => {
    const receipt = await analyze(query);
    const { signal: ignored, ...savedQuery } = query;
    searches.push({ query: copy(savedQuery), receipt: copy(receipt) });
    return receipt;
  };
  const result = await traceMate({ rules: binding.rules, fen: binding.fen, solverColor: binding.solverColor,
    analyze: recordedAnalyze, nodes, depth, maxMateMoves: 3, signal });
  if (result.engineSearches !== searches.length) throw new Error('Mate-hanger engine-search accounting changed.');
  return { status: result.status, policyEligible: result.policyEligible, result, searches,
    engineSearches: searches.length, parity,
    question: { initialFen: binding.initialFen, initialMoves: [...binding.initialMoves, binding.setupMove],
      FEN: binding.preFen, setupMove: binding.setupMove, fen: binding.fen,
      solverColor: binding.solverColor, nominatedMateMoves: candidate.mateMoves,
      actualMateMoves: result.policyEligible ? result.actualSolverMoves : null,
      nominationLine: candidate.Moves,
      source: { runId: binding.game.context.identity.runId, stageKey: binding.game.context.identity.stageKey,
        gameId: binding.game.record.id, attempt: binding.game.record.attempt, ply: candidate.ply,
        profileHash: binding.profile.hash, registryHash: binding.profile.registryHash } },
    scope: 'Practical sampled mate candidate only; not a completed puzzle proof.' };
}

module.exports = { FORMAT, MOVE, sha, parseCandidates, indexSourceGames, bindCandidate, screenCandidate };
