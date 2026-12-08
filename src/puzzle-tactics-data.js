'use strict';

// New bounded goals live outside the receipt-pinned mate/material model, so
// existing collectors, miners and exported packs retain their original rules.
const legacy = require('./puzzle-data');
const playedLine = require('./puzzle-played-line');
const rescue = require('./puzzle-rescue');
const { pieceMap, pocketLetters } = require('./profile-fen');

const fail = message => { throw new Error(`Puzzle pack: ${message}`); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const unique = values => [...new Set(values)].sort();
const canonical = value => JSON.stringify(value, function (_key, item) {
  return object(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item;
});
const isRescue = puzzle => puzzle?.goal?.type === 'rescue';

function validateRescuePuzzle(puzzle, profiles = {}) {
  if (!isRescue(puzzle) || puzzle.goal.moves !== 1 || puzzle.goal.scope !== 'immediate-capture'
    || !/^[a-h][1-8]$/.test(puzzle.goal.square || '')
    || Object.keys(puzzle.goal).sort().join(',') !== 'moves,scope,square,type') fail('unsupported rescue goal.');
  if (!object(puzzle.solution) || !Array.isArray(puzzle.solution.replies) || puzzle.solution.replies.length) fail('a rescue has exactly one solver move.');
  if (puzzle.pieces?.method !== 'rescue-tree-effects') fail('missing rescue participation metadata.');
  // Reuse the established structural, profile, history and piece-ID checks.
  // This projection is never played or exported as a mating certificate.
  legacy.validatePuzzle({ ...puzzle, goal: { type: 'mate', moves: 1 },
    pieces: { ...puzzle.pieces, method: 'mate-tree-effects' } }, profiles);
  const tracked = pieceMap(puzzle.fen).get(puzzle.goal.square);
  if (!tracked || tracked.toLowerCase() === 'k' || (tracked === tracked.toUpperCase() ? 'w' : 'b') !== puzzle.solverColor) fail('the rescue target must be your nonroyal piece.');
  const proof = puzzle.provenance?.proof;
  if (!object(proof) || proof.status !== 'proved' || proof.method !== rescue.METHOD || !object(proof.certificate)
    || proof.certificate.status !== 'proved' || !Array.isArray(proof.certificate.safeMoves)
    || proof.certificate.safeMoves.length !== 1 || proof.certificate.safeMoves[0] !== puzzle.solution.move
    || !Array.isArray(proof.certificate.branches) || !proof.certificate.branches.length || proof.certificate.branches.length > 512
    || canonical(proof.certificate.goal) !== canonical(puzzle.goal)
    || canonical(proof.certificate.solution) !== canonical(puzzle.solution)) fail('invalid bounded rescue proof metadata.');
  return puzzle;
}

function validatePuzzlePack(value) {
  let pack = value;
  if (typeof value === 'string') {
    if (value.length > legacy.MAX_PACK_BYTES) fail('file is too large.');
    try { pack = JSON.parse(value); } catch { fail('file is not valid JSON.'); }
  }
  if (pack?.schemaVersion !== 2) return legacy.validatePuzzlePack(pack);
  if (!object(pack) || pack.format !== legacy.FORMAT || !object(pack.profiles)
    || !Array.isArray(pack.puzzles) || pack.puzzles.length > legacy.MAX_PUZZLES) fail('unsupported file format.');
  legacy.validatePuzzlePack({ ...pack, schemaVersion: 1, puzzles: pack.puzzles.filter(puzzle => !isRescue(puzzle)) });
  const ids = new Set();
  for (const puzzle of pack.puzzles) {
    if (isRescue(puzzle)) validateRescuePuzzle(puzzle, pack.profiles);
    if (ids.has(puzzle.id)) fail('duplicate puzzle id.');
    ids.add(puzzle.id);
  }
  return pack;
}
function validatePuzzle(puzzle, profiles = {}) {
  return isRescue(puzzle) ? validateRescuePuzzle(puzzle, profiles) : legacy.validatePuzzle(puzzle, profiles);
}

function validatePlayedLine(puzzle) {
  if (!isRescue(puzzle)) return playedLine.validatePlayedLine(puzzle);
  // Rescue proof metadata has its own explicit policy; it must not bypass the
  // old line validator just by attaching an arbitrary goal to a mating pack.
  const proof = puzzle.provenance?.proof;
  if (proof?.method !== rescue.METHOD || proof.status !== 'proved'
    || Object.hasOwn(proof, 'displayLine') || Object.hasOwn(proof, 'uniquenessPolicy')) fail('invalid rescue policy metadata.');
  return [puzzle.solution.move];
}

async function verifyRescue(puzzle, { createGame } = {}) {
  if (typeof createGame !== 'function') fail('rules replay requires a game factory.');
  // Replay through the established facade first, retaining source legality,
  // turn and terminal checks before attempting any defensive classification.
  const source = await legacy.createPuzzleGame(puzzle, createGame);
  source.dispose?.();
  const certificate = await rescue.analyzeRescueAsync({ createGame, variant: puzzle.variant,
    fen: puzzle.fen, square: puzzle.goal.square, solverColor: puzzle.solverColor,
    initialFen: puzzle.initialFen, initialMoves: puzzle.initialMoves });
  if (certificate.status !== 'proved' || canonical(certificate) !== canonical(puzzle.provenance.proof.certificate)
    || canonical(certificate.solution) !== canonical(puzzle.solution) || canonical(certificate.goal) !== canonical(puzzle.goal)) fail('rescue certificate differs from its exhaustive legal replay.');
  return certificate;
}

async function replayPuzzle(puzzle, options = {}) {
  if (!isRescue(puzzle)) return legacy.replayPuzzle(puzzle, options);
  const certificate = await verifyRescue(puzzle, options);
  return { moves: 1, leaves: 1, nodes: certificate.branches.length, certificate };
}

async function derivePuzzlePieces(puzzle, options = {}) {
  if (!isRescue(puzzle)) return legacy.derivePuzzlePieces(puzzle, options);
  const certificate = await verifyRescue(puzzle, options), root = pieceMap(puzzle.fen);
  const id = letter => legacy.pieceIdForType(letter, puzzle.variant);
  const present = unique([...root.values(), ...pocketLetters(puzzle.fen)].map(id));
  const moved = new Set(), involved = new Set([id(root.get(puzzle.goal.square))]), witnesses = new Map();
  const mover = root.get(puzzle.solution.move.slice(0, 2));
  if (mover) { moved.add(id(mover)); involved.add(id(mover)); }
  // The successful line can be quiet while enemy controls make it unique.
  // Wrong-move capture witnesses therefore contribute stationary tags too.
  for (const branch of certificate.branches) {
    // The exhaustive replay above checked every saved branch FEN and witness.
    const after = pieceMap(branch.fenAfterSolverMove);
    for (const capture of branch.captures || []) {
      const square = capture.move.slice(0, 2), attacker = after.get(square);
      if (!attacker) continue;
      const piece = id(attacker); involved.add(piece);
      if (root.get(square) === attacker) witnesses.set(`${piece}:${square}`, { id: piece, square,
        reason: 'This piece has an immediate legal capture after an unsuccessful rescue move.' });
    }
  }
  const stationary = unique([...involved].filter(piece => !moved.has(piece)));
  return { present, moved: unique([...moved]), involved: unique([...involved]), stationary,
    method: 'rescue-tree-effects', effects: [...witnesses.values()].filter(row => stationary.includes(row.id))
      .sort((a, b) => a.id.localeCompare(b.id) || a.square.localeCompare(b.square)) };
}

function goalLabel(puzzleOrGoal) {
  const goal = puzzleOrGoal.goal || puzzleOrGoal;
  if (goal.type === 'rescue') {
    const letter = puzzleOrGoal.fen && pieceMap(puzzleOrGoal.fen).get(goal.square);
    const name = letter ? legacy.pieceLabel(legacy.pieceIdForType(letter, puzzleOrGoal.variant)).toLowerCase() : 'piece';
    return `Save your ${name} from immediate capture`;
  }
  return goal.type === 'material' ? `Win +${goal.minimumGain / 100}` : `Mate in ${goal.moves}`;
}

module.exports = { ...legacy, validatePuzzle, validatePuzzlePack, validateRescuePuzzle, validatePlayedLine,
  verifyRescue, replayPuzzle, derivePuzzlePieces, goalLabel, isRescue };
