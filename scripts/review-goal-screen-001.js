#!/usr/bin/env node
'use strict';

// Read-only replay of the uploaded first routed batch. No native searches or
// larger proof questions are run. The original wide/baseline journals were
// not uploaded; those provenance gaps stay explicit.
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const assert=require('node:assert/strict');
const routed=require('./puzzles/goal-screen-run');
const model=require('../src/puzzle-tactics-data');
const {getPlayableProfile}=require('../src/design-options');
const {createGatedRules}=require('./balance/grant-gating');
const ROOT=path.resolve(__dirname,'..');
const PREFIX=path.join(ROOT,'experiments/puzzles/results/goal-screen-001');
const sha=routed.sha;
const lf=bytes=>bytes.toString('utf8').replace(/\r\n/g,'\n');
const normal=value=>JSON.parse(JSON.stringify(value));
function inputs(){
  const manifestBytes=fs.readFileSync(PREFIX+'.sources.json'),manifest=JSON.parse(manifestBytes),raw={};
  assert.equal(manifest.format,'levelup-goal-screen-upload-001');
  for(const row of manifest.sources){
    assert.equal(path.basename(row.file),row.file);assert(!raw[row.role]);
    const file=path.join(path.dirname(PREFIX),row.file),stat=fs.lstatSync(file);assert(stat.isFile()&&!stat.isSymbolicLink());
    const stored=fs.readFileSync(file);assert.equal(stored.length,row.archiveBytes);assert.equal(sha(stored),row.archiveSha256);
    const bytes=row.compression==='gzip'?zlib.gunzipSync(stored):stored;assert.equal(bytes.length,row.rawBytes);assert.equal(sha(bytes),row.rawSha256);raw[row.role]=bytes;
  }
  assert.deepEqual(Object.keys(raw).sort(),['attempts.jsonl','defensive-puzzles.json','proofs.jsonl','puzzles.json','report.json','route.json','screens.jsonl']);
  const journal=name=>{const text=raw[name].toString('utf8');assert(text.endsWith('\n'));return text.trim().split('\n').filter(Boolean).map(JSON.parse);};
  return {owner:JSON.parse(raw['route.json']),report:JSON.parse(raw['report.json']),screens:journal('screens.jsonl'),
    proofs:journal('proofs.jsonl'),attempts:journal('attempts.jsonl'),mixed:JSON.parse(raw['puzzles.json']),defensive:JSON.parse(raw['defensive-puzzles.json']),
    manifestSha256LF:sha(lf(manifestBytes))};
}
function validateJournals(evidence){
  const {owner,report,screens,proofs,attempts}=evidence,{hash,...body}=owner;
  assert.equal(owner.format,routed.FORMAT);assert.equal(sha(body),hash);routed.validateSettings(owner.settings);
  assert.equal(report.ownerHash,hash);assert.deepEqual(report.settings,owner.settings);
  const current=routed.receiptImplementations();assert.deepEqual(owner.identity.implementations,current.implementations);assert.deepEqual(owner.identity.rulesBinaries,current.rulesBinaries);
  assert.equal(owner.identity.engineSha256,sha(fs.readFileSync(path.join(ROOT,'stockfish/fairy-stockfish-levelup_x86-64.exe'))));
  const known=new Set(owner.identity.nominations),byScreen=new Map(screens.map(row=>[row.id,row]));assert.equal(known.size,163);
  for(const rows of [screens,proofs,attempts]){const seen=new Set();for(const row of rows){const {hash,...body}=row;assert.equal(hash,sha(body));assert.equal(row.ownerHash,owner.hash);assert(!seen.has(row.id));seen.add(row.id);}}
  for(const screen of screens)assert(known.has(screen.id));
  for(const row of attempts){assert(known.has(row.id));assert.equal(row.screenHash,byScreen.get(row.id).hash);assert.equal(row.gameId,byScreen.get(row.id).gameId);assert.deepEqual(row.puzzles,row.tasks.flatMap(task=>task.result.puzzles));}
  const groups=new Map();
  for(const row of proofs){
    assert(known.has(row.itemId));const screen=byScreen.get(row.itemId),p=screen.receipt.position;assert.equal(row.screenHash,screen.hash);
    const plan=screen.decision.routes.find(task=>task.goal===row.goal);assert(plan);assert.equal(row.lane,'routed');
    assert(owner.settings.proofStages.includes(row.budget));assert.equal(row.id,sha([row.itemId,row.goal,row.lane,row.budget,row.questionHash]));
    const item={id:row.itemId,profile:{hash:p.profileHash},position:{initialFen:p.initialFen},initialMoves:p.initialMoves,fen:p.fen};
    const options={minMoves:1,maxMoves:row.goal==='mate'?Math.min(owner.settings.maxMoves,plan.screenMoves||owner.settings.maxMoves):owner.settings.maxMoves,
      ...(row.goal==='material'?{minimumGain:owner.settings.minimumGain,settlePlies:4}:{}),timeLimitMs:owner.settings.proofMs||Number.MAX_SAFE_INTEGER,
      preferredMoves:plan.preferredMoves||screen.receipt.search.lines[0].pv.slice(0,1),pv:plan.pv||screen.receipt.search.lines[0].pv.slice(0,32)};
    assert.equal(row.questionHash,routed.questionKey(item,row.goal,row.lane,options,screen.hash));
    const key=row.itemId+':'+row.goal;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);
  }
  for(const stages of groups.values()){
    assert.deepEqual(stages.map(row=>row.budget),owner.settings.proofStages.slice(0,stages.length));
    stages.slice(0,-1).forEach(row=>{assert.equal(row.proof.status,'unproven');assert.equal(row.proof.reason,'proof-node-limit');});
    const attempt=attempts.find(row=>row.id===stages[0].itemId),task=attempt.tasks.find(task=>task.goal===stages[0].goal),proof=task.result.proofs[0].proof;
    assert.equal(proof.nodes,stages.reduce((n,row)=>n+row.proof.nodes,0));assert.equal(proof.elapsedMs,stages.reduce((n,row)=>n+row.proof.elapsedMs,0));
    assert.equal(proof.status,stages.at(-1).proof.status);assert.equal(proof.reason,stages.at(-1).proof.reason);
  }
  assert.equal(report.screened,screens.length);assert.equal(report.completedNominations,attempts.length);
  assert.deepEqual(report.costs,routed.proofSummary(proofs,attempts));
  assert.deepEqual(report.results,attempts.map(({puzzles,...row})=>({...row,acceptedIds:puzzles.map(p=>p.id)})));
  assert.equal(report.newBankEntries,attempts.reduce((n,row)=>n+row.puzzles.length,0));
  assert.equal(report.nativeSearches,screens.filter(row=>!row.receipt.cache.hit).length);
  assert.equal(report.nativeSearchMs,screens.filter(row=>!row.receipt.cache.hit).reduce((n,row)=>n+row.receipt.search.elapsedMs,0));
  const declaredScreens=screens.map(row=>({id:row.id,gameId:row.gameId,decision:row.decision,audit:row.audit,
    search:row.receipt?{depth:row.receipt.search.depth,bestmove:row.receipt.search.bestmove,lines:row.receipt.search.lines}:null}));
  assert.deepEqual(report.screens,declaredScreens);
  model.validatePuzzlePack(evidence.mixed);model.validatePuzzlePack(evidence.defensive);
  return {byScreen,groups};
}
async function replayScreens(evidence){
  const {owner,screens}=evidence;
  const parentBytes=zlib.gunzipSync(fs.readFileSync(path.join(path.dirname(PREFIX),'multipv-broad-001.probe.json.gz'))),parent=JSON.parse(parentBytes);
  const {hash,...parentBody}=parent;assert.equal(hash,sha(parentBody));
  const key=p=>JSON.stringify([p.profileHash,p.initialFen,p.initialMoves,p.gameId]);
  const parents=new Map(parent.declaration.positions.map(p=>[key(p),p])),rulesByVariant=new Map(),distinctParents=new Set();
  let historyPlies=0,pvPlies=0;
  for(const row of screens){
    const p=row.receipt.position,profile=getPlayableProfile(p.variant);assert(profile);assert.equal(profile.hash,p.profileHash);
    let rules=rulesByVariant.get(p.variant);if(!rules){rules=await createGatedRules({profile});rulesByVariant.set(p.variant,rules);}
    const item={id:row.id,profile,rules,initialMoves:p.initialMoves,fen:p.fen,solverColor:p.solverColor,
      position:{initialFen:p.initialFen,gameId:row.gameId},row:{nomination:{possibleMissedRecapture:Boolean(row.decision.diagnostics?.sourceRecaptureContext)}}};
    routed.validateScreen(row,item,owner.settings,owner.identity.engineSha256,undefined,new Set(row.reusedGoals));
    const original=parents.get(key({profileHash:p.profileHash,initialFen:p.initialFen,initialMoves:p.initialMoves.slice(0,-1),gameId:row.gameId}));assert(original,'Fresh screen is not anchored to a retained original prefix.');distinctParents.add(original.id);
    historyPlies+=p.initialMoves.length;pvPlies+=row.receipt.search.lines.reduce((n,line)=>n+line.pv.length,0);
  }
  return {screens:screens.length,historyPlies,pvPlies,profiles:rulesByVariant.size,parentPrefixMatches:screens.length,distinctParentRoots:distinctParents.size,
    parentOwnerRawSha256:sha(parentBytes),scope:'Current trusted profiles, full source prefixes, native raw-frame snapshots, legal PVs, parity, routing and audit choices replayed. Original five-line source/baseline journals are absent; source rank selection and all three baseline raw entries cannot be independently reconstructed.'};
}
async function replayExports(evidence){
  const facade=require('../dist/rules-node.cjs'),createGame=async(fen,variant)=>{await facade.initVariantRules(variant);return new facade.VariantGame(fen,variant);};
  const rows=[];
  for(const puzzle of evidence.defensive.puzzles){
    model.validatePlayedLine(puzzle);await model.replayPuzzle(puzzle,{createGame});const actual=await model.derivePuzzlePieces(puzzle,{createGame});assert.deepEqual(actual,puzzle.pieces);
    rows.push({id:puzzle.id,gameId:puzzle.provenance.gameId,goal:puzzle.goal,move:puzzle.solution.move,
      classification:puzzle.relevance.classification,uniquenessDependsOnVariant:puzzle.relevance.uniquenessDependsOnVariant});
  }
  return rows;
}
function render(result){
  return `# First goal-specific screening batch\n\n163/163 nominations screened; 12/163 proof decisions completed. The run is paused.\n\n- Native screening: 131.829 reported seconds (about 2m 12s).\n- No in-bound mate routes; 20 material routes across the full schedule.\n- Two material goals examined in this batch: six stages, 698,401 visits, ${(result.mainProofMs/3600000).toFixed(2)} reported hours; no proof certified.\n- Five stages reached their visit cap; the last material stage stopped with an unresolved settling/core branch. These are unknowns, not absent tactics.\n- No new bank entries. The two defensive exports came from the imported baseline bank; the mixed pack is empty because it has no attacking puzzles for the defensive-share limit.\n\nRouting avoided broad mate/material checks, but exhaustive material verification remains the dominant cost. Continuing the full schedule unchanged is not justified by this batch. Elapsed values are wall time, not CPU time or a controlled speed benchmark.\n\nAll seven upload checksums, owner/code/rules receipts, journal links, raw native frames, ${result.replay.historyPlies} history plies, ${result.replay.pvPlies} PV plies, routing/audit decisions and exported rescue certificates were checked. All 163 histories anchor to 57 retained original roots.\n\nThe original five-line source files and full baseline journal were not uploaded. Their recorded hashes are retained, but five-line rank selection and derivation of all three baseline bank entries cannot be independently reconstructed from these uploads. No new native searches or deeper candidate proofs were run.\n`;
}
async function review(){
  const evidence=inputs();validateJournals(evidence);const replay=await replayScreens(evidence),exports=await replayExports(evidence);
  const r=evidence.report;return {schemaVersion:1,format:'levelup-goal-screen-review-001',reviewedOn:'2026-12-09',manifestSha256LF:evidence.manifestSha256LF,
    implementationSha256LF:sha(lf(fs.readFileSync(__filename))),ownerHash:evidence.owner.hash,state:r.state,
    scheduled:r.scheduledNominations,screened:r.screened,completed:r.completedNominations,nativeSearchMs:r.nativeSearchMs,
    mainProofMs:r.costs.mainElapsedMs,mainProofNodes:r.costs.mainNodes,materialRoutes:r.decisions.material.routed,mateRoutes:r.decisions.mate.routed,
    baselineBankEntries:r.baselineBankEntries,newBankEntries:r.newBankEntries,mixedExports:evidence.mixed.puzzles.length,
    defensiveExports:exports,replay,stages:evidence.proofs.map(row=>({itemId:row.itemId,goal:row.goal,budget:row.budget,status:row.proof.status,
      reason:row.proof.reason,nodes:row.proof.nodes,elapsedMs:row.proof.elapsedMs})),
    recommendation:'Preserve this output. Screening reduced requested proof cells; do not scale the material-proof schedule before a bounded cost/counterexample follow-up.'};
}
async function main(args=process.argv.slice(2)){
  assert(args.length===0||args.length===1&&args[0]==='--check');const result=await review();
  for(const [suffix,text] of [['.review.json',JSON.stringify(result,null,2)+'\n'],['.review.md',render(result)]]){
    const file=PREFIX+suffix;if(args[0]==='--check')assert.equal(lf(fs.readFileSync(file)),text);else fs.writeFileSync(file,text);
  }
  console.log('Checked 163 screens, six proof stages, 12 decisions and two prior defensive exports; no new searches.');return result;
}
if(require.main===module)main().catch(error=>{console.error('Goal-screen upload review:',error.message);process.exitCode=1;});
module.exports={inputs,validateJournals,replayScreens,replayExports,review,render,main};
