'use strict';

// The complete mating tree remains the forced-mate certificate. This small
// metadata layer chooses the single defender line the player will see.
const METHOD = 'bounded-mate-unique-played-line-v1';
const POLICY = 'unique-played-line-v1';
const UCI = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;

function validatePlayedLine(puzzle) {
  const proof = puzzle?.provenance?.proof;
  if (!proof || typeof proof !== 'object') return null;
  const marked = Object.hasOwn(proof, 'uniquenessPolicy') || Object.hasOwn(proof, 'displayLine') || proof.method === METHOD;
  if (!marked) return null;
  const fail = () => { throw new Error('This puzzle has invalid or unsupported displayed-line proof metadata.'); };
  if (proof.method !== METHOD || proof.uniquenessPolicy !== POLICY || proof.status !== 'proved'
    || proof.allLegalDefenses !== true || puzzle.goal?.type !== 'mate'
    || !Number.isSafeInteger(puzzle.goal.moves) || puzzle.goal.moves < 1 || puzzle.goal.moves > 50
    || proof.moves !== puzzle.goal.moves || !Array.isArray(proof.displayLine)
    || proof.displayLine.length !== puzzle.goal.moves * 2 - 1
    || proof.displayLine.some(move => typeof move !== 'string' || !UCI.test(move))) fail();
  let node = puzzle.solution;
  for (let index = 0; index < proof.displayLine.length; index += 2) {
    if (!node || node.move !== proof.displayLine[index] || !Array.isArray(node.replies)) fail();
    if (index === proof.displayLine.length - 1) {
      if (node.replies.length) fail();
    } else {
      const reply = node.replies.find(row => row.move === proof.displayLine[index + 1]);
      if (!reply?.next) fail();
      node = reply.next;
    }
  }
  return [...proof.displayLine];
}

module.exports = { METHOD, POLICY, validatePlayedLine };
