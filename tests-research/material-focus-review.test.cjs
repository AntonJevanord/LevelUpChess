'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const audit=require('../scripts/review-material-focus-001');
const {sha}=require('../scripts/puzzles/material-focus-run');
const rehash=row=>{const{hash,...body}=row;row.hash=sha(body);};

test('focused uploads reproduce native histories, PV signals and bounded costs',async()=>{
  const result=await audit.review();
  assert.equal(result.nativeQueries,4);assert.equal(result.nativeSearchMs,3523);
  assert.equal(result.completedProbes,12);assert.equal(result.watchdogUnknowns,12);
  assert.equal(result.proved,0);assert.equal(result.refuted,0);
  assert.deepEqual(result.continuations.map(row=>row.qualifies),[false,false,true,true]);
  assert.deepEqual(result.comparisons.map(row=>row.comparison.status),['no-current-material-signal','likely-ambiguous']);
  assert.equal(result.replay.historyPlies,160);assert.equal(result.replay.pvPlies,114);assert.equal(result.replay.rawLines,112);
  assert.deepEqual(result.modes.map(row=>row.cacheHits),[null,0,0]);
});
test('rehashed changes cannot alter fixed moves or claim an audited exact certificate',async()=>{
  const moved=audit.inputs();moved.proofs[1].move=moved.proofs[4].move;rehash(moved.proofs[1]);await assert.rejects(audit.validateJournals(moved));
  const uniqueness=audit.inputs();uniqueness.proofs[1].proof.rootUniquenessAudited=true;rehash(uniqueness.proofs[1]);await assert.rejects(audit.validateJournals(uniqueness));
});
test('report cost and native summary changes fail independent reconstruction',async()=>{
  const cost=audit.inputs();cost.report.nativeSearchMs++;await assert.rejects(audit.validateJournals(cost));
  const signal=audit.inputs();signal.screens[0].summary.qualifies=true;rehash(signal.screens[0]);await assert.rejects(audit.validateJournals(signal));
});
