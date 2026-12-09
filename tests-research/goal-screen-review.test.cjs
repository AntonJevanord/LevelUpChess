'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const audit=require('../scripts/review-goal-screen-001');

test('uploaded routed journals reproduce all ownership, costs and report links',()=>{
  const input=audit.inputs();const checked=audit.validateJournals(input);assert.equal(checked.byScreen.size,163);assert.equal(checked.groups.size,2);
  assert.equal(input.report.completedNominations,12);assert.equal(input.report.newBankEntries,0);
});
test('a recomputed row checksum cannot conceal a changed proof question or report cost',()=>{
  const input=audit.inputs();input.proofs[0].budget=12345;const {hash,...body}=input.proofs[0];
  input.proofs[0].hash=require('../scripts/puzzles/goal-screen-run').sha(body);assert.throws(()=>audit.validateJournals(input));
  const changed=audit.inputs();changed.report.costs.mainNodes++;assert.throws(()=>audit.validateJournals(changed));
});
test('all fresh native frames, histories, routes, audits and exported certificates replay',async()=>{
  const result=await audit.review();assert.equal(result.replay.screens,163);assert.equal(result.replay.historyPlies,6345);
  assert.equal(result.replay.pvPlies,3538);assert.equal(result.replay.distinctParentRoots,57);assert.equal(result.defensiveExports.length,2);
  assert.equal(result.mainProofNodes,698401);assert.equal(result.mainProofMs,11046207);assert.equal(result.mixedExports,0);
});
