'use strict';

// Extend the frozen practical screen's answer policy. The engine still picks
// longer continuations; only fully enumerated immediate mating alternatives
// are accepted here. Earlier alternative solver moves need separate proof.
const legacy = require('./mate-screen');
const METHOD = 'practical-mate-terminal-alternatives-v2';
const POLICY = 'unique-continuations-all-immediate-finishers-v1';
const TREE_FORMAT = 'levelup-sampled-mate-tree-v1';

function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Mate screening cancelled.'), { name: 'AbortError' });
}
function terminalMoves(input, fen, declared) {
  if (!Array.isArray(declared) || !declared.length || new Set(declared).size !== declared.length) {
    throw new Error('A complete nonempty immediate-mate inventory is required.');
  }
  const board = input.rules.createBoard(fen);
  try {
    const solver = board.turn(), legal = board.moves();
    if (board.outcome()) throw new Error('Immediate mate alternatives need a nonterminal solver turn.');
    for (const move of declared) {
      cancelled(input.signal);
      if (!legal.includes(move)) throw new Error('An immediate mate alternative is not legal.');
      const child = input.rules.createBoard(fen);
      try {
        if (!child.push(move)) throw new Error('Rules rejected an immediate mate alternative.');
        const outcome = child.outcome();
        if (outcome?.reason !== 'checkmate' || outcome.result !== (solver === 'w' ? '1-0' : '0-1')
          || child.turn() === solver || !child.isCheck()) {
          throw new Error('An immediate mate alternative does not deliver solver checkmate.');
        }
      } finally { child.dispose(); }
    }
    return [...declared].sort();
  } finally { board.dispose(); }
}
function makeTree(steps) {
  let next = null;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (i === steps.length - 1) {
      next = { fen: step.fen, choices: step.acceptedMoves.map(move => ({ move, terminal: 'checkmate', replies: [] })) };
    } else {
      if (!step.defense || step.acceptedMoves.length !== 1) throw new Error('A sampled continuation lacks its selected defense.');
      next = { fen: step.fen, choices: [{ move: step.rank1, replies: [{ move: step.defense, next }] }] };
    }
  }
  return { format: TREE_FORMAT, allLegalDefenses: false, terminalAlternativesExact: true, root: next };
}

async function traceMate(input = {}) {
  const result = await legacy.traceMate(input);
  cancelled(input.signal);
  const steps = result.steps.map(step => ({ ...step, acceptedMoves: [] }));
  let terminalAlternatives = 0;
  for (const [index, step] of steps.entries()) {
    if (step.source === 'all-legal-mate-one' && step.mateMoves === 1 && step.rank1) {
      const preflight = result.preflights.find(scan => scan.role === 'solver' && scan.step === step.step && scan.fen === step.fen);
      if (!preflight?.complete || !preflight.mateMoves.includes(step.rank1)) {
        throw new Error('Immediate mate alternatives lack their complete matching preflight.');
      }
      step.acceptedMoves = terminalMoves(input, step.fen, preflight.mateMoves);
      step.answerEvidence = 'all-legal-immediate-mates';
      // Exact immediate mates are terminal answers, never middle-of-line moves.
      if (index !== steps.length - 1) throw new Error('A terminal mating step precedes another solver step.');
      terminalAlternatives += Math.max(0, step.acceptedMoves.length - 1);
    } else if (step.status === 'unique-mate-candidate' && step.rank1) {
      step.acceptedMoves = [step.rank1];
      step.answerEvidence = 'budgeted-engine-continuation';
    }
  }
  const policyEligible = Boolean(result.verifiedMate && !result.failure && steps.length
    && steps.every(step => step.acceptedMoves.length > 0));
  const status = policyEligible
    ? terminalAlternatives ? 'mate-line-candidate' : 'unique-mate-line-candidate'
    : result.status;
  return { ...result, method: METHOD, answerPolicy: POLICY, legacyStatus: result.status, status,
    policyEligible, steps, terminalAlternatives,
    acceptedOpeningMoves: policyEligible ? [...steps[0].acceptedMoves] : [],
    solutionTree: policyEligible ? makeTree(steps) : null,
    scope: 'Every legal immediate mating finisher is accepted. Earlier solver choices retain the budgeted unique-continuation policy. The tree records sampled defensive replies, not an all-defense mate proof. Fresh-root FEN context only.' };
}

async function screenMate(input = {}) {
  const result = await legacy.screenMate(input);
  cancelled(input.signal);
  const immediate = result.immediateMateExact && result.mateMoves === 1
    && ['unique-mate-candidate', 'ambiguous-mate'].includes(result.status);
  const acceptedMoves = immediate ? terminalMoves(input, input.fen, result.matingMoves)
    : result.status === 'unique-mate-candidate' && result.firstMove ? [result.firstMove] : [];
  return { ...result, method: METHOD, answerPolicy: POLICY, legacyStatus: result.status,
    status: immediate && acceptedMoves.length > 1 ? 'mate-line-candidate' : result.status,
    policyEligible: acceptedMoves.length > 0, acceptedMoves,
    terminalAlternatives: immediate ? acceptedMoves.length - 1 : 0,
    scope: immediate ? 'Every legal immediate mating finisher is accepted.'
      : 'Longer mates retain budgeted unique-continuation screening; not an all-defense proof.' };
}

module.exports = { METHOD, POLICY, TREE_FORMAT, terminalMoves, makeTree, screenMate, traceMate,
  inspectMateLines: legacy.inspectMateLines };
