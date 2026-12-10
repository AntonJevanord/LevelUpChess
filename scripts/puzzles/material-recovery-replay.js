'use strict';

// Independent certificate replay for the recovery policy. No prover move
// selection or classification helper is shared with this validator.
const { isDeepStrictEqual } = require('node:util');
const material = require('../../src/puzzle-data');
const { getPlayableProfile } = require('../../src/design-options');
const { pieceMap } = require('../../src/profile-fen');
const POLICY = 'legal-solver-recovery-check-defenses-v1';
const METHOD = 'exact-bound-material-recovery-v1';
const MAX_TREE_NODES = 10000;
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error('Material recovery certificate: ' + message); };
const sorted = values => [...values].sort();
const repeated = keys => keys.filter(key => key === keys.at(-1)).length >= 3;
function move(value) { if (typeof value !== 'string' || !MOVE.test(value)) fail('invalid move.'); return value; }
function position(value) {
  if (typeof value !== 'string' || value.length > 512 || /[\0\r\n]/.test(value) || value.trim().split(/\s+/).length !== 6) fail('invalid FEN.');
  pieceMap(value); return value;
}
function validateGoal(goal, expectedGoal) {
  if (!object(goal) || goal.type !== 'material' || goal.settlingPolicy !== POLICY || goal.valuePolicy !== material.MATERIAL_POLICY
    || !Number.isInteger(goal.moves) || goal.moves < 1 || goal.moves > 3
    || !Number.isSafeInteger(goal.minimumGain) || goal.minimumGain < 1 || goal.minimumGain > 100000
    || !Number.isInteger(goal.settlePlies) || goal.settlePlies < 1 || goal.settlePlies > 8) fail('unsupported recovery goal.');
  if (expectedGoal !== undefined && !isDeepStrictEqual(goal, expectedGoal)) fail('goal differs from the requested question.');
  return goal;
}
function validateSettlement(node, remaining, count, nesting = 0) {
  if (!object(node) || ++count.value > MAX_TREE_NODES || nesting > 32 || !Number.isSafeInteger(node.gain)) fail('invalid or excessive settling tree.');
  position(node.fen);
  if (node.kind === 'settled') return;
  if (node.kind === 'probe') { validateSettlement(node.next, remaining, count, nesting + 1); return; }
  if (remaining < 1) fail('settling tree exceeds its declared horizon.');
  if (['choice', 'recovery'].includes(node.kind)) { move(node.move); validateSettlement(node.next, remaining - 1, count, nesting + 1); return; }
  if (node.kind !== 'defenses' || !Array.isArray(node.replies) || !node.replies.length || node.replies.length > 512) fail('invalid settling defenses.');
  const seen = new Set();
  for (const reply of node.replies) {
    if (!object(reply) || seen.has(move(reply.move))) fail('duplicate settling defense.');
    seen.add(reply.move); validateSettlement(reply.next, remaining - 1, count, nesting + 1);
  }
}
function validateTree(tree, goal, remaining = goal.moves, count = { value: 0 }) {
  validateGoal(goal);
  if (!object(tree) || remaining < 1 || ++count.value > MAX_TREE_NODES) fail('invalid or excessive core tree.');
  move(tree.move);
  if (!Array.isArray(tree.replies) || !tree.replies.length || tree.replies.length > 512) fail('invalid core defenses.');
  const seen = new Set();
  for (const reply of tree.replies) {
    if (!object(reply) || seen.has(move(reply.move)) || Boolean(reply.next) === Boolean(reply.leaf)) fail('invalid core defense branch.');
    seen.add(reply.move);
    if (reply.next) validateTree(reply.next, goal, remaining - 1, count);
    else {
      if (remaining !== 1 || !object(reply.leaf) || !Number.isSafeInteger(reply.leaf.gain)) fail('core leaf has the wrong depth or gain.');
      position(reply.leaf.fen); validateSettlement(reply.leaf.settlement, goal.settlePlies, count);
    }
  }
  return tree;
}

function legalRecords(game) {
  const records = game.moves({ verbose: true }), seen = new Set();
  if (!Array.isArray(records) || records.length > 512) fail('unsupported legal move inventory.');
  for (const row of records) { const uci = move(material.uciOf(row)); if (seen.has(uci)) fail('duplicate legal move.'); seen.add(uci); }
  return records;
}
function play(game, uci, records = legalRecords(game)) {
  const record = records.find(row => material.uciOf(row) === uci);
  if (!record) fail('illegal continuation move.');
  // Applying the actual verbose record retains gate/drop fields; treating a
  // fifth UCI gate letter as a promotion would silently replay another move.
  const made = game.move(record);
  if (!made) fail('rules rejected a legal continuation.');
  return made;
}
function facadePositionKey(game) {
  const fen = game.fen(), fields = fen.split(/\s+/).slice(0, 4);
  if (fields[3] !== '-') {
    const targets = new Set(fields[3].match(/[a-h][1-8]/g) || []), pieces = pieceMap(fen);
    fields[3] = [...new Set(legalRecords(game).filter(row => targets.has(row.to) && !pieces.has(row.to) && row.captured).map(row => row.to))].sort().join('') || '-';
  }
  return fields.join(' ');
}
function facts(game, keys = [facadePositionKey(game)]) {
  const before = game.fen(), records = legalRecords(game);
  return records.map(record => {
    const uci = material.uciOf(record), made = play(game, uci, records);
    try { return { move: uci, capture: Boolean(made.captured || record.captured), promotion: Boolean(made.promotion || record.promotion), checking: game.isCheck(),
      terminal: game.isGameOver() || repeated([...keys, facadePositionKey(game)]) }; }
    finally { game.undo(); if (game.fen() !== before) fail('temporary move changed the replay position.'); }
  });
}
function requiredDefenses(game) {
  const legal = facts(game);
  return sorted((game.isCheck() ? legal : legal.filter(row => row.capture || row.promotion || row.checking)).map(row => row.move));
}
function usable(game, keys) {
  if (game.isGameOver() || repeated(keys)) fail('continuation ends in mate or a draw.');
}

async function inspectSettlement(game, certificate, { goal, solverColor, profile, baseline,
  keys = [facadePositionKey(game)], remaining = goal?.settlePlies, createGame, variant = game.variant || 'chess',
  count = { value: 0 }, statistics = { recoveries: 0, checkingDefenses: 0, terminalDefenseAudits: 0 } } = {}) {
  validateGoal(goal);
  if (typeof createGame !== 'function' || !['w', 'b'].includes(solverColor) || !Number.isSafeInteger(baseline)
    || !Number.isInteger(remaining) || remaining < 0 || remaining > goal.settlePlies) fail('settling replay needs its exact context.');
  const gain = () => material.materialBalance(game.fen(), solverColor, profile) - baseline;
  if (++count.value > MAX_TREE_NODES || !object(certificate) || certificate.fen !== game.fen() || certificate.gain !== gain()) fail('settling position or material count differs.');
  usable(game, keys);
  const solver = game.turn() === solverColor, checked = game.isCheck(), legal = facts(game, keys);
  const defenses = sorted((checked ? legal : legal.filter(row => row.capture || row.promotion || row.checking)).map(row => row.move));
  if (!solver) {
    statistics.terminalDefenseAudits = (statistics.terminalDefenseAudits || 0) + legal.filter(row => !checked && !row.capture && !row.promotion && !row.checking).length;
    if (legal.some(row => row.terminal)) fail('defender can end the game immediately, including by a non-capturing draw.');
  }
  if (certificate.kind === 'settled') {
    if (solver || checked || defenses.length || gain() < goal.minimumGain) fail('leaf omits a capture, promotion or checking defense.');
  } else if (certificate.kind === 'probe') {
    if (!solver || checked || gain() < goal.minimumGain) fail('invalid virtual static probe.');
    const probe = await createGame(material.passProbeFen(game.fen()), variant);
    try { await inspectSettlement(probe, certificate.next, { goal, solverColor, profile, baseline, keys: [...keys, facadePositionKey(probe)], remaining, createGame, variant, count, statistics }); }
    finally { probe.dispose?.(); }
  } else {
    if (!remaining) fail('settling recovery exceeds its remaining plies.');
    if (['choice', 'recovery'].includes(certificate.kind)) {
      const selected = legal.find(row => row.move === certificate.move);
      if (!solver || !selected) fail('illegal solver recovery.');
      const recovery = !checked && !selected.capture && !selected.promotion;
      if ((certificate.kind === 'recovery') !== recovery) fail('recovery kind differs from the actual move.');
      play(game, certificate.move);
      try {
        if (recovery) statistics.recoveries++;
        await inspectSettlement(game, certificate.next, { goal, solverColor, profile, baseline, keys: [...keys, facadePositionKey(game)], remaining: remaining - 1, createGame, variant, count, statistics });
      } finally { game.undo(); }
    } else {
      const declared = certificate.replies?.map(row => row.move);
      if (certificate.kind !== 'defenses' || solver || !checked && gain() < goal.minimumGain || !defenses.length
        || !Array.isArray(declared) || new Set(declared).size !== declared.length || !isDeepStrictEqual(sorted(declared), defenses)) fail('settling omits or invents a required defense.');
      for (const reply of certificate.replies) {
        const selected = legal.find(row => row.move === reply.move); play(game, reply.move);
        try {
          if (selected.checking) statistics.checkingDefenses++;
          await inspectSettlement(game, reply.next, { goal, solverColor, profile, baseline, keys: [...keys, facadePositionKey(game)], remaining: remaining - 1, createGame, variant, count, statistics });
        } finally { game.undo(); }
      }
    }
  }
  return { nodes: count.value, ...statistics };
}

async function replayMaterialRecovery(puzzle, { createGame, profile, expectedGoal } = {}) {
  if (typeof createGame !== 'function' || !object(puzzle) || !['w', 'b'].includes(puzzle.solverColor)
    || !Array.isArray(puzzle.initialMoves) || puzzle.initialMoves.length > 800) fail('replay needs a complete source and game factory.');
  validateGoal(puzzle.goal, expectedGoal); validateTree(puzzle.solution, puzzle.goal);
  position(puzzle.initialFen); position(puzzle.fen); puzzle.initialMoves.forEach(move);
  profile ||= puzzle.variant === 'chess' ? undefined : getPlayableProfile(puzzle.variant);
  if (puzzle.variant !== 'chess' && !profile) fail('exact variant profile unavailable.');
  const game = await createGame(puzzle.initialFen, puzzle.variant), keys = [];
  const count = { value: 0 }, statistics = { recoveries: 0, checkingDefenses: 0, terminalDefenseAudits: 0 };
  let baseline;
  try {
    keys.push(facadePositionKey(game));
    for (const uci of puzzle.initialMoves) { usable(game, keys); play(game, uci); keys.push(facadePositionKey(game)); }
    if (game.fen() !== puzzle.fen || game.turn() !== puzzle.solverColor) fail('source history does not reach the declared root.');
    usable(game, keys); baseline = material.materialBalance(game.fen(), puzzle.solverColor, profile);
    const gain = () => material.materialBalance(game.fen(), puzzle.solverColor, profile) - baseline;
    async function core(node, remaining, ledger) {
      if (++count.value > MAX_TREE_NODES || game.turn() !== puzzle.solverColor) fail('invalid solver core.');
      usable(game, ledger); play(game, node.move);
      try {
        const afterSolver = [...ledger, facadePositionKey(game)]; usable(game, afterSolver);
        const legal = sorted(legalRecords(game).map(material.uciOf)), declared = sorted(node.replies.map(row => row.move));
        if (!legal.length || !isDeepStrictEqual(legal, declared)) fail('core omits or invents a legal defense.');
        let longest = 0, leaves = 0;
        for (const reply of node.replies) {
          play(game, reply.move);
          try {
            const nextKeys = [...afterSolver, facadePositionKey(game)]; usable(game, nextKeys);
            if (reply.next) {
              if (remaining <= 1) fail('core exceeds its declared bound.');
              const next = await core(reply.next, remaining - 1, nextKeys); longest = Math.max(longest, next.moves); leaves += next.leaves;
            } else {
              if (remaining !== 1 || reply.leaf.fen !== game.fen() || reply.leaf.gain !== gain() || gain() < puzzle.goal.minimumGain) fail('core leaf differs from its exact bound or gain.');
              await inspectSettlement(game, reply.leaf.settlement, { goal: puzzle.goal, solverColor: puzzle.solverColor, profile, baseline, keys: nextKeys,
                createGame, variant: puzzle.variant, count, statistics }); leaves++;
            }
          } finally { game.undo(); }
        }
        return { moves: longest + 1, leaves };
      } finally { game.undo(); }
    }
    const result = await core(puzzle.solution, puzzle.goal.moves, keys);
    if (result.moves !== puzzle.goal.moves) fail('certificate length differs from the declared exact bound.');
    return { ...result, nodes: count.value, baseline, minimumGain: puzzle.goal.minimumGain, settlingPolicy: POLICY, ...statistics,
      scope: 'Legal strategy certificate only; uniqueness over other solver moves requires the independently completed proof search.' };
  } finally { game.dispose?.(); }
}

module.exports = { METHOD, POLICY, MAX_TREE_NODES, validateGoal, validateTree, facadePositionKey, requiredDefenses, inspectSettlement, replayMaterialRecovery };
