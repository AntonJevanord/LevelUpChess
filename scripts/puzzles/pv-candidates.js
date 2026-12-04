'use strict';

// A reported engine line can nominate more positions, but never certifies a
// tactic. Every returned position still needs normal screening and proof.
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { positionKey } = require('./mate-proof');
const { hasVariantPieces } = require('./mining-sources');

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const integer = (value, maximum) => Number.isSafeInteger(value) && value >= 0 && value <= maximum;

function harvestPvCandidates({ parent, game, rules, pv, score, minMoves = 1, maxMoves = 5,
  maxPlies = 12, maxCandidates = 2 } = {}) {
  if (!rules?.createBoard || !parent || typeof parent.id !== 'string' || typeof parent.fen !== 'string'
    || !integer(parent.ply, 10000) || !Array.isArray(parent.initialMoves)
    || parent.initialMoves.length !== parent.ply || !['w', 'b'].includes(parent.solverColor)
    || typeof game?.id !== 'string' || !game.context?.profile || typeof game.record?.startFen !== 'string'
    || !Array.isArray(game.record.moves) || !isDeepStrictEqual(parent.initialMoves, game.record.moves.slice(0, parent.ply))
    || !Array.isArray(pv) || !integer(minMoves, 5) || minMoves < 1 || !integer(maxMoves, 5)
    || maxMoves < minMoves || !integer(maxPlies, 128) || !integer(maxCandidates, 64)) {
    throw new Error('PV harvesting needs a frozen source root and bounded continuation settings.');
  }
  // A bound or a centipawn estimate cannot locate the short mating window.
  if (!score || score.type !== 'mate' || !Number.isSafeInteger(score.value) || !score.value || score.bound
    || !maxPlies || !maxCandidates) return [];
  const board = rules.createBoard(game.record.startFen), seen = new Set(), candidates = [];
  let repeated = false;
  const remember = () => {
    const key = positionKey(board);
    if (seen.has(key)) repeated = true;
    seen.add(key); return key;
  };
  try {
    remember();
    for (const move of parent.initialMoves) {
      if (board.outcome() || !board.push(move)) throw new Error('PV parent history does not replay.');
      remember();
    }
    if (board.fen() !== parent.fen || board.turn() !== parent.solverColor) throw new Error('PV parent differs from its frozen source root.');
    if (board.outcome() || repeated) return [];
    const winner = score.value > 0 ? parent.solverColor : parent.solverColor === 'w' ? 'b' : 'w';
    const prefix = [];
    for (const move of pv.slice(0, maxPlies)) {
      // Stale or unsupported suffixes stop this nomination line. Earlier legal
      // positions remain useful and are not claims about the discarded suffix.
      if (typeof move !== 'string' || !board.moves().includes(move) || !board.push(move)) break;
      prefix.push(move);
      const key = remember();
      if (board.outcome() || repeated) break;
      if (board.turn() !== winner || !hasVariantPieces(board.fen(), game.context.profile)) continue;
      const predictedMoves = Math.abs(score.value) - Math.floor(prefix.length / 2);
      if (predictedMoves < minMoves || predictedMoves > maxMoves) continue;
      const fen = board.fen(), pvPrefix = [...prefix];
      candidates.push({ id: hash([parent.id, pvPrefix, fen]), fen,
        key: `${game.context.profile.hash}:${key}`, solverColor: board.turn(),
        ply: parent.ply + prefix.length, initialMoves: [...parent.initialMoves, ...pvPrefix],
        kind: 'pv', parentId: parent.id, sourcePly: parent.ply, pvPrefix,
        predictedMateMoves: predictedMoves, game });
      if (candidates.length >= maxCandidates) break;
    }
    return candidates;
  } finally { board.dispose(); }
}

function distributePvCandidates(candidates, maxPositions = 240, maxPerGame = 4) {
  if (!Array.isArray(candidates) || !Number.isSafeInteger(maxPositions) || maxPositions < 0
    || !Number.isSafeInteger(maxPerGame) || maxPerGame < 0) throw new Error('Choose nonnegative PV position quotas.');
  const identities = new Map(), byPosition = new Map();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.id !== 'string' || typeof candidate.key !== 'string'
      || typeof candidate.parentId !== 'string' || typeof candidate.game?.id !== 'string'
      || !Array.isArray(candidate.pvPrefix)) throw new Error('Invalid PV candidate identity.');
    const signature = JSON.stringify([candidate.key, candidate.game.id, candidate.parentId, candidate.pvPrefix,
      candidate.fen, candidate.initialMoves, candidate.sourcePly, candidate.solverColor]);
    if (identities.has(candidate.id) && identities.get(candidate.id) !== signature) throw new Error('Conflicting copies of a PV candidate.');
    identities.set(candidate.id, signature);
    const existing = byPosition.get(candidate.key);
    if (!existing || candidate.id.localeCompare(existing.id) < 0) byPosition.set(candidate.key, candidate);
  }
  const groups = new Map();
  for (const candidate of byPosition.values()) {
    if (!groups.has(candidate.game.id)) groups.set(candidate.game.id, []);
    groups.get(candidate.game.id).push(candidate);
  }
  const order = [...groups.keys()].sort();
  for (const rows of groups.values()) rows.sort((a, b) => a.parentId.localeCompare(b.parentId)
    || a.pvPrefix.length - b.pvPrefix.length || a.id.localeCompare(b.id));
  const chosen = [];
  for (let round = 0; round < maxPerGame && chosen.length < maxPositions; round++) {
    let found = false;
    for (const id of order) {
      const candidate = groups.get(id)[round];
      if (!candidate) continue;
      chosen.push(candidate); found = true;
      if (chosen.length >= maxPositions) break;
    }
    if (!found) break;
  }
  return chosen;
}

module.exports = { harvestPvCandidates, distributePvCandidates };
