#!/usr/bin/env node
'use strict';

// Replay retained evidence only: no native query or material proof is run.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const focus=require('./puzzles/material-focus-run'),cases=require('./puzzles/material-focus-cases');
const {METHOD}=require('./puzzles/material-bound-probe');
const ROOT=path.resolve(__dirname,'..'),PREFIX=path.join(ROOT,'experiments/puzzles/results/material-focus-001');
const sha=focus.sha,lf=bytes=>bytes.toString('utf8').replace(/\r\n/g,'\n'),plain=value=>JSON.parse(JSON.stringify(value));
function inputs(){
  const bytes=fs.readFileSync(PREFIX+'.sources.json'),manifest=JSON.parse(bytes),raw={};
  assert.equal(manifest.schemaVersion,1);assert.equal(manifest.format,'levelup-material-focus-upload-001');
  for(const row of manifest.sources){
    assert.equal(path.basename(row.file),row.file);assert(!raw[row.role]);assert.equal(row.compression,'gzip');
    const file=path.join(path.dirname(PREFIX),row.file),stat=fs.lstatSync(file);assert(stat.isFile()&&!stat.isSymbolicLink());
    const stored=fs.readFileSync(file);assert.equal(stored.length,row.archiveBytes);assert.equal(sha(stored),row.archiveSha256);
    const source=zlib.gunzipSync(stored);assert.equal(source.length,row.rawBytes);assert.equal(sha(source),row.rawSha256);raw[row.role]=source;
  }
  assert.deepEqual(Object.keys(raw).sort(),['focus.json','proofs.jsonl','report.json','screens.jsonl']);
  const journal=name=>{const text=raw[name].toString('utf8');assert(text.endsWith('\n'));return text.trim().split('\n').filter(Boolean).map(JSON.parse);};
  return{owner:JSON.parse(raw['focus.json']),report:JSON.parse(raw['report.json']),screens:journal('screens.jsonl'),proofs:journal('proofs.jsonl'),manifestSha256LF:sha(lf(bytes))};
}
async function validateJournals(evidence){
  const{owner,report,screens,proofs}=evidence,{hash,...body}=owner;assert.equal(owner.format,focus.FORMAT);assert.equal(hash,sha(body));focus.validateSettings(owner.settings);
  const receipt=focus.implementationReceipt();assert.deepEqual(owner.identity.implementations,receipt.implementations);assert.deepEqual(owner.identity.rulesBinaries,receipt.rulesBinaries);
  assert.equal(owner.identity.engineSha256,sha(fs.readFileSync(path.join(ROOT,'stockfish/fairy-stockfish-levelup_x86-64.exe'))));
  const loaded=await cases.loadFocusCases();assert.deepEqual(owner.identity.source,loaded.source);
  const plans=focus.queryPlans(loaded.cases,owner.settings),byPlan=new Map(plans.map(row=>[row.id,row])),byCase=new Map(loaded.cases.map(row=>[row.id,row]));
  for(const rows of[screens,proofs]){const seen=new Set();for(const row of rows){const{hash,...body}=row;assert.equal(hash,sha(body));assert.equal(row.ownerHash,owner.hash);assert(!seen.has(row.id));seen.add(row.id);}}
  const byScreen=new Map();let historyPlies=0,pvPlies=0,rawLines=0;
  for(const row of screens){
    const c=byCase.get(row.caseId);assert(c);assert.equal(row.id,focus.nativeId(c,row.move));
    assert.deepEqual(focus.validateContinuation(c,row.move,row.receipt,owner.settings,owner.identity.engineSha256),row.summary);
    assert.equal(row.receipt.sourceId,c.childItems.find(item=>item.rootMove===row.move).id);
    assert.equal(row.receipt.cost.nativeSearches,1);assert.equal(row.receipt.cost.nativeSearchMs,row.receipt.search.elapsedMs);assert.equal(row.receipt.cache.hit,false);
    historyPlies+=row.receipt.position.initialMoves.length;pvPlies+=row.receipt.search.lines.reduce((n,line)=>n+line.pv.length,0);rawLines+=row.receipt.search.rawLines.length;byScreen.set(row.id,row);
  }
  for(const row of proofs){
    const plan=byPlan.get(row.id),c=byCase.get(row.caseId);assert(plan&&c);for(const field of['caseId','move','rank','san','mode'])assert.equal(row[field],plan[field]);
    assert.equal(row.screenHash,byScreen.get(focus.nativeId(c,row.move))?.hash);assert.equal(row.fullRootUniquenessAudited,false);assert.equal(row.strategyCertificateReplayed,false);
    const p=row.proof;assert.equal(p.status,'unproven');assert.equal(p.reason,'proof-time-limit');assert(!p.solution&&!p.goal);
    assert(p.nodes>0&&p.nodes<=owner.settings.proofNodes+1);assert(p.elapsedMs>=owner.settings.proofMs&&row.wallElapsedMs>=p.elapsedMs);
    assert.deepEqual(Object.keys(row.apiCalls).sort(),['boards','dispose','fen','isCheck','moves','outcome','push','san','turn']);
    for(const count of Object.values(row.apiCalls))assert(Number.isSafeInteger(count)&&count>=0);assert.equal(row.apiCalls.boards,row.apiCalls.dispose);
    if(row.mode!=='legacy-up-to-bound'){
      assert.equal(p.method,METHOD);assert.equal(p.candidateOnly,true);assert.equal(p.rootUniquenessAudited,false);assert.equal(p.minimalLengthAudited,false);
      assert.equal(p.requestedMoves,owner.settings.moves);assert.deepEqual(p.rootMoves,[row.move]);const m=p.metrics,lexical=row.mode==='exact-lexical';
      assert.equal(m.requestedBound,owner.settings.moves);assert.deepEqual(m.boundsEntered,[owner.settings.moves]);assert.deepEqual(m.rootMovesConsidered,[row.move]);
      assert.equal(m.ordering,lexical?'lexical':'pv');assert.equal(m.maxCacheEntries,lexical?0:2048);
      assert.equal(m.coreVisits+m.settleVisits+m.edgeVisits+m.otherVisits,p.nodes);assert.equal(m.boardCreations,row.apiCalls.boards);
      assert.equal(m.cacheHits,m.coreCacheHits+m.settleCacheHits);assert.equal(m.cacheEntries,m.cacheStores);assert(m.cacheEntries<=m.maxCacheEntries);
      assert.equal(m.coreQueries,3);assert.equal(m.maximumCoreDepth,2);assert.equal(m.maximumSettleDepth,owner.settings.settlePlies);assert.equal(m.stoppedPhase,'settle');assert.equal(m.cacheHits,0);
      if(lexical){assert.equal(m.cacheStores,0);assert.equal(m.hintUses,0);}
    }else assert.equal(p.metrics,undefined);
  }
  const comparisons=loaded.cases.map(c=>({caseId:c.id,gameId:c.gameId,comparison:cases.compareContinuations(c.alternatives.map(a=>byScreen.get(focus.nativeId(c,a.move)).summary))}));
  const expected={format:focus.FORMAT,ownerHash:owner.hash,state:'complete',finished:true,settings:owner.settings,nativeQueries:screens.length,
    scheduledNativeQueries:loaded.cases.reduce((n,c)=>n+c.alternatives.length,0),nativeSearchMs:screens.reduce((n,row)=>n+(row.receipt?.cost?.nativeSearchMs||0),0),
    completedProbes:proofs.length,scheduledProbes:plans.length,comparisons,
    scope:'Fixed-first-move strategy diagnostics only. No full-root uniqueness, no puzzle acceptance, no puzzle export. Unknown means unresolved within the diagnostic limits.',
    comparisonLimits:'Legacy up-to-bound and exact-bound modes ask different bound-policy questions. Exact lexical versus PV/cache changes two mechanisms together. Single-run wall times are not a controlled laptop speedup.',
    analyses:screens.map(({receipt,...row})=>({...row,nativeReceiptHash:sha(receipt)})),
    probes:proofs.map(({proof,...row})=>({...row,status:proof.status,reason:proof.reason,nodes:proof.nodes,elapsedMs:proof.elapsedMs,metrics:proof.metrics}))};
  assert.deepEqual(report,plain(expected));assert.equal(screens.length,4);assert.equal(proofs.length,12);
  return{loaded,byScreen,comparisons,replay:{screens:screens.length,historyPlies,pvPlies,rawLines,
    scope:'All child histories, raw native snapshots, selected PVs, parity and continuation summaries replayed. No fresh engine or exhaustive proof calls.'}};
}
async function review(){
  const evidence=inputs(),checked=await validateJournals(evidence),{owner,report,screens,proofs}=evidence;
  return{schemaVersion:1,format:'levelup-material-focus-review-001',reviewedOn:'2026-12-09',manifestSha256LF:evidence.manifestSha256LF,
    implementationSha256LF:sha(lf(fs.readFileSync(__filename))),ownerHash:owner.hash,state:report.state,settings:owner.settings,nativeQueries:screens.length,
    nativeSearchMs:report.nativeSearchMs,completedProbes:proofs.length,proved:proofs.filter(row=>row.proof.status==='proved').length,
    refuted:proofs.filter(row=>row.proof.status==='refuted').length,watchdogUnknowns:proofs.filter(row=>row.proof.reason==='proof-time-limit').length,
    replay:checked.replay,comparisons:checked.comparisons,
    continuations:screens.map(row=>({caseId:row.caseId,gameId:row.summary.gameId,move:row.move,san:row.summary.san,defenderScore:row.summary.defenderScore,
      qualifies:row.summary.qualifies,gainAfterThreeMoves:row.summary.material.materialTrace.find(entry=>entry.ply===owner.settings.moves*2)?.gain,
      originalHint:checked.loaded.cases.find(c=>c.id===row.caseId).alternatives.find(a=>a.move===row.move).material,material:row.summary.material})),
    modes:focus.MODES.map(mode=>{const rows=proofs.filter(row=>row.mode===mode),exact=mode!=='legacy-up-to-bound';return{mode,probes:rows.length,
      visits:rows.reduce((n,row)=>n+row.proof.nodes,0),elapsedMs:rows.reduce((n,row)=>n+row.proof.elapsedMs,0),wallElapsedMs:rows.reduce((n,row)=>n+row.wallElapsedMs,0),
      apiSanCalls:rows.reduce((n,row)=>n+row.apiCalls.san,0),apiBoardCreations:rows.reduce((n,row)=>n+row.apiCalls.boards,0),
      cacheHits:exact?rows.reduce((n,row)=>n+row.proof.metrics.cacheHits,0):null,
      probesStoppedInSettling:exact?rows.filter(row=>row.proof.metrics.stoppedPhase==='settle').length:null};}),scope:report.scope,
    recommendation:'Keep the larger run paused and defer both selected roots. Profile bounded tactical settling with known positive and negative/ambiguous controls before scaling; watchdog outcomes are unknown, not absent tactics.'};
}
function render(result){
  const rows=result.continuations.map(row=>`| ${row.gameId} | ${row.san} | ${row.defenderScore.value} cp | ${row.qualifies?'yes':'no'} | ${row.gainAfterThreeMoves} cp |`).join('\n');
  const modes=result.modes.map(row=>`| ${row.mode} | ${row.probes} | ${row.visits} | ${(row.elapsedMs/1000).toFixed(3)} | ${row.apiSanCalls} | ${row.cacheHits??'not recorded'} |`).join('\n');
  return `# Focused material diagnostic review\n\nThe four separately searched defender continuations completed in 3.523 reported seconds. All twelve bounded probes stopped at their two-second watchdog; none proved or refuted the goal. No puzzle was accepted or exported.\n\n| Source game | Fixed first move | Defender score | PV predicts +200 within 3 | Gain after third defender reply |\n| --- | --- | ---: | --- | ---: |\n${rows}\n\nFor equal-8, neither new continuation reaches the requested gain within three solver moves. Bxf6 reaches a settled +300 only after the fourth solver move in the saved line. This revises earlier screening hints; it does not prove that another defense or solver strategy fails.\n\nFor mixed-4, both Fb5+ and Qxg6 retain a qualifying gain in their saved continuations. This is an ambiguity warning, not an all-defense certificate or completed root-uniqueness audit. Native centipawn scores use the defender's perspective after the fixed first move; they are not the material-gain target.\n\n| Probe mode | Probes | Visits | Reported seconds | Public SAN calls | Cache hits |\n| --- | ---: | ---: | ---: | ---: | ---: |\n${modes}\n\nAll eight exact-bound probes entered the requested three-move bound, reached core depth two (root is depth zero), and stopped in tactical settling at depth four. Zero cache hits supply no measured cache-reuse benefit. Legacy and exact modes ask different bound-policy questions; lexical versus PV/cache changes two mechanisms together. Watchdog-limited wall times cannot establish a speedup. Wrapper counters show a large SAN-call volume, but are not CPU profiling.\n\nAll four raw upload archives, owner/source/code/rules/native-binary receipts, sixteen journal checksums, query bindings and report fields were checked. Replayed ${result.replay.historyPlies} history plies, ${result.replay.pvPlies} selected-frame PV plies and ${result.replay.rawLines} native raw lines. Positive-certificate replay is not applicable: every probe is unproven.\n\nRecommendation: keep the larger run paused and defer both selected roots. Profile bounded settling with a known positive material control and negative/ambiguous controls before scaling exhaustive verification. Extend incomplete alternatives before expensive proofs on other roots. Preserve unknown outcomes and verify any future positive certificate independently. No new native search or proof was run for this review.\n`;
}
async function main(args=process.argv.slice(2)){
  assert(args.length===0||args.length===1&&args[0]==='--check');const result=await review();
  for(const[suffix,text]of[['.review.json',JSON.stringify(result,null,2)+'\n'],['.review.md',render(result)]]){
    const file=PREFIX+suffix;if(args[0]==='--check')assert.equal(lf(fs.readFileSync(file)),text);else fs.writeFileSync(file,text);
  }
  console.log('Checked four native continuations and twelve bounded unknowns; no new searches or proofs.');return result;
}
if(require.main===module)main().catch(error=>{console.error('Material-focus upload review:',error.message);process.exitCode=1;});
module.exports={inputs,validateJournals,review,render,main};
