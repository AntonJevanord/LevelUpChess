'use strict';

// A deliberately small diagnostic. No result from this experiment is exported
// as a puzzle; restricting a first move cannot establish full-root uniqueness.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {loadFocusCases,summarizeContinuation,compareContinuations}=require('./material-focus-cases');
const {createGoalScreener}=require('./goal-screen-engine');
const {proveMaterialBound,METHOD:BOUND_METHOD}=require('./material-bound-probe');
const {proveMaterial}=require('./material-proof');
const {acquireLock}=require('../balance/storage');
const {renameWithRetrySync}=require('../balance/files');
const journal=require('./goal-screen-storage');
const model=require('../../src/puzzle-tactics-data');
const routed=require('./goal-screen-run');
const ROOT=path.resolve(__dirname,'../..'),sha=routed.sha;
const FORMAT='levelup-material-focus-study-v1';
const DEFAULTS=Object.freeze({nodes:320000,proofNodes:1000,proofMs:2000,moves:3,minimumGain:200,settlePlies:4});
const MODES=Object.freeze(['legacy-up-to-bound','exact-lexical','exact-pv-cache']);
const FILES=[...new Set([...routed.FILES,'scripts/material-focus.js','scripts/puzzles/material-focus-run.js',
  'scripts/puzzles/material-focus-cases.js','scripts/puzzles/material-bound-probe.js','scripts/review-goal-screen-001.js'])];
const cancelled=signal=>{if(signal?.aborted)throw Object.assign(new Error('Material focus paused.'),{name:'AbortError'});};
function validateSettings(s){
  if(!s||Object.keys(s).sort().join(',')!==Object.keys(DEFAULTS).sort().join(',')
    ||!Number.isSafeInteger(s.nodes)||s.nodes<1000||s.nodes>1000000
    ||!Number.isSafeInteger(s.proofNodes)||s.proofNodes<1||s.proofNodes>10000
    ||!Number.isSafeInteger(s.proofMs)||s.proofMs<1||s.proofMs>10000
    ||!Number.isSafeInteger(s.moves)||s.moves<1||s.moves>3||s.minimumGain!==200||s.settlePlies!==4)throw new Error('Invalid bounded material-focus settings; see --help.');
}
function assertOutput(out,resume){
  out=path.resolve(out);let ancestor=out;while(!fs.existsSync(ancestor))ancestor=path.dirname(ancestor);
  const canonical=path.join(fs.realpathSync(ancestor),path.relative(ancestor,out)),source=fs.realpathSync(path.join(ROOT,'experiments/puzzles/results'));
  if(canonical===source||canonical.startsWith(source+path.sep)||source.startsWith(canonical+path.sep))throw new Error('Keep focus output separate from archived inputs.');
  for(let at=fs.realpathSync(ancestor);;at=path.dirname(at)){
    const markers=['route.json','verification.json','wide.json','probe.json','collection.json','campaign.json','run.json','mining.json','generation.json','study.json','focus.json'];
    if(markers.some(name=>fs.existsSync(path.join(at,name)))&&!(resume&&canonical===at&&fs.existsSync(path.join(at,'focus.json'))))throw new Error('Keep focus output outside every existing owned experiment.');
    if(path.dirname(at)===at)break;
  }
  if(!fs.existsSync(out)){if(resume)throw new Error('Focus output does not exist.');return out;}
  if(!fs.lstatSync(out).isDirectory()||fs.lstatSync(out).isSymbolicLink())throw new Error('Use an ordinary focus output directory.');
  const names=fs.readdirSync(out);if(!resume&&names.length)throw new Error('Choose new/empty output, or resume its focus owner.');
  for(const name of names){
    const stat=fs.lstatSync(path.join(out,name));
    if(!/^(?:focus\.json|screens\.jsonl|proofs\.jsonl|report\.(?:json|md)|\.material-focus\.lock(?:\.reclaim)?|interrupted-tail\.[a-f0-9]{64}\.txt|\.(?:focus\.json|report\.(?:json|md)|interrupted-tail\.[a-f0-9]{64}\.txt)\.[a-f0-9-]+\.tmp)$/.test(name)
      ||!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1)throw new Error('Foreign or linked material-focus output.');
  }
  return out;
}
function writeOwner(out,owner){
  const file=path.join(out,'focus.json'),temp=path.join(out,`.focus.json.${randomUUID()}.tmp`);let fd;
  try{fd=fs.openSync(temp,'wx',0o600);fs.writeFileSync(fd,JSON.stringify(owner,null,2)+'\n');fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;renameWithRetrySync(temp,file);
    try{fd=fs.openSync(out,'r');fs.fsyncSync(fd);}catch(error){if(!['EINVAL','EISDIR','EPERM','EACCES','ENOTSUP'].includes(error.code))throw error;}}
  finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
function instrumentRules(rules,rootFen,rootMove){
  const counters={boards:0,fen:0,turn:0,moves:0,san:0,push:0,isCheck:0,outcome:0,dispose:0};
  return{counters,rules:{createBoard(fen){
    counters.boards++;const board=rules.createBoard(fen),wrapped={};
    for(const key of ['fen','turn','moves','san','push','isCheck','outcome','dispose'])if(typeof board[key]==='function'){
      wrapped[key]=(...args)=>{counters[key]++;if(key==='moves'&&rootMove&&board.fen()===rootFen)return board.moves().filter(move=>move===rootMove);
        if(key==='push'&&rootMove&&board.fen()===rootFen&&args[0]!==rootMove)return false;
        return board[key](...args);};
    }
    return wrapped;
  }}};
}
function queryPlans(cases,settings){
  return cases.flatMap(c=>c.alternatives.flatMap(a=>MODES.map(mode=>({id:sha([c.id,a.move,mode,settings]),caseId:c.id,move:a.move,rank:a.rank,san:a.san,mode}))));
}
function nativeId(c,move){return sha([c.id,move,'focused-defender-query-v1']);}
function implementationReceipt(){
  const moduleFile=require.resolve('ffish-es6');
  return{implementations:FILES.map(file=>({file,sha256LF:sha(fs.readFileSync(path.join(ROOT,file),'utf8').replace(/\r\n/g,'\n'))})),
    rulesBinaries:[moduleFile,path.join(path.dirname(moduleFile),'ffish.wasm')].map(file=>({file:path.relative(ROOT,file).split(path.sep).join('/'),sha256:sha(fs.readFileSync(file))}))};
}
async function replayStrategy(result,c,plan,settings,createGame){
  if(result.status!=='proved')return false;
  const goal=result.goal,legacy=plan.mode==='legacy-up-to-bound';
  if(!goal||goal.type!=='material'||!Number.isInteger(goal.moves)||goal.moves<1
    ||(legacy?goal.moves>settings.moves:goal.moves!==settings.moves)||goal.minimumGain!==settings.minimumGain
    ||goal.settlePlies!==settings.settlePlies||goal.valuePolicy!==model.MATERIAL_POLICY||result.solution?.move!==plan.move
    ||result.method!==(legacy?'bounded-material-with-tactical-settling':BOUND_METHOD)
    ||!legacy&&(result.candidateOnly!==true||result.rootUniquenessAudited!==false))throw new Error('The proved strategy differs from the selected first move, goal or bound policy.');
  await model.replayPuzzle({variant:c.root.variant,initialFen:c.root.initialFen,initialMoves:c.root.initialMoves,
    fen:c.root.fen,solverColor:c.root.solverColor,goal:result.goal,solution:result.solution},{createGame});
  return true;
}
function validateContinuation(c,move,receipt,settings,engineSha256){
  const child=c.childItems.find(item=>item.rootMove===move);
  if(!child)throw new Error('Unknown fixed first move.');
  if(child.screenEligible&&!receipt||!child.screenEligible&&receipt!==null)throw new Error('A nonterminal defender query must retain its native result.');
  if(receipt&&(receipt.engineSha256!==engineSha256||!isDeepStrictEqual(receipt.settings,
    {nodes:settings.nodes,multipv:2,skill:20,threads:1,hashMb:32,timeoutMs:60000})))throw new Error('Focused native receipt settings changed.');
  return summarizeContinuation(c,move,receipt,{maxMoves:settings.moves,minimumGain:settings.minimumGain,settlePlies:settings.settlePlies});
}
async function run({out,resume=false,check=false,analysisOnly=false,settings=DEFAULTS,enginePath,stopAfter,signal,log=console.log}={},dependencies={}){
  validateSettings(settings);cancelled(signal);
  const loaded=await(dependencies.loadCases||loadFocusCases)(),cases=loaded.cases;
  if(check){log(`Validated ${cases.length} archived positions and ${cases.reduce((n,c)=>n+c.alternatives.length,0)} legal first moves. No engine, proofs or output.`);return{source:loaded.source,cases:cases.map(c=>c.summary)};}
  out=assertOutput(out,resume);
  const identity={source:loaded.source,engineSha256:sha(fs.readFileSync(enginePath)),...implementationReceipt()};
  let owner;
  if(resume){owner=JSON.parse(fs.readFileSync(path.join(out,'focus.json'),'utf8'));const{hash,...body}=owner;
    if(owner.format!==FORMAT||hash!==sha(body)||!isDeepStrictEqual(owner.identity,identity))throw new Error('Focused source, native engine or implementation changed; preserve this output.');settings=owner.settings;validateSettings(settings);
  }else{const body={format:FORMAT,createdAt:new Date().toISOString(),identity,settings};owner={...body,hash:sha(body)};}
  fs.mkdirSync(out,{recursive:true});const unlock=acquireLock(out,owner.hash,'.material-focus.lock');
  const plans=queryPlans(cases,settings),byCase=new Map(cases.map(c=>[c.id,c])),byPlan=new Map(plans.map(p=>[p.id,p]));
  let screens=[],proofs=[],screener,state='analysing',ready=false,failure;
  const screenMap=new Map();
  const facade=require('../../dist/rules-node.cjs');
  const createGame=dependencies.createGame|| (async(fen,variant)=>{await facade.initVariantRules(variant);return new facade.VariantGame(fen,variant);});
  function exportResults(){
    const comparisons=cases.map(c=>({caseId:c.id,gameId:c.gameId,
      comparison:c.alternatives.every(a=>screenMap.has(nativeId(c,a.move)))?compareContinuations(c.alternatives.map(a=>screenMap.get(nativeId(c,a.move)).summary)):null}));
    const report={format:FORMAT,ownerHash:owner.hash,state,finished:state==='complete',...(failure?{error:failure}:{}),settings,
      nativeQueries:screens.length,scheduledNativeQueries:cases.reduce((n,c)=>n+c.alternatives.length,0),
      nativeSearchMs:screens.reduce((n,row)=>n+(row.receipt?.cost?.nativeSearchMs||0),0),
      completedProbes:proofs.length,scheduledProbes:plans.length,comparisons,
      scope:'Fixed-first-move strategy diagnostics only. No full-root uniqueness, no puzzle acceptance, no puzzle export. Unknown means unresolved within the diagnostic limits.',
      comparisonLimits:'Legacy up-to-bound and exact-bound modes ask different bound-policy questions. Exact lexical versus PV/cache changes two mechanisms together. Single-run wall times are not a controlled laptop speedup.',
      analyses:screens.map(({receipt,...row})=>({...row,nativeReceiptHash:sha(receipt)})),
      probes:proofs.map(({proof,...row})=>({...row,status:proof.status,reason:proof.reason,nodes:proof.nodes,elapsedMs:proof.elapsedMs,metrics:proof.metrics}))};
    journal.atomic(out,'report.json',report);
    journal.atomic(out,'report.md',`# Focused material diagnostics\n\nState: ${state}. ${screens.length}/${report.scheduledNativeQueries} defender searches and ${proofs.length}/${plans.length} bounded probes completed. Native searches reported ${(report.nativeSearchMs/1000).toFixed(2)} seconds.\n\nNo puzzle pack is created. Each selected first move is considered separately; a strategy certificate does not establish full-root uniqueness. Missing/short continuations remain unknown. Native scores belong to the defender after the selected first move.\n\n| Position | Move | Defender score | PV signal |\n| --- | --- | --- | --- |\n${screens.map(row=>`| ${byCase.get(row.caseId).gameId} | ${row.summary.san} | ${row.summary.defenderScore?row.summary.defenderScore.type+' '+row.summary.defenderScore.value:'unresolved'} | ${row.summary.status}: ${row.summary.reason} |`).join('\n')}\n\n| Position | Fixed first move | Mode | Result | Visits | Reported seconds | Certificate replayed |\n| --- | --- | --- | --- | ---: | ---: | --- |\n${proofs.map(row=>`| ${byCase.get(row.caseId).gameId} | ${row.san} | ${row.mode} | ${row.proof.status}${row.proof.reason?' ('+row.proof.reason+')':''} | ${row.proof.nodes} | ${(row.proof.elapsedMs/1000).toFixed(3)} | ${row.strategyCertificateReplayed?'yes':'no proved certificate'} |`).join('\n')}\n\n${report.comparisonLimits}\n\nThe legacy mode may stop at a shorter unresolved bound. Exact modes explicitly query ${settings.moves} solver moves; minimal length is not audited. Every probe has a ${settings.proofNodes}-visit ceiling and ${settings.proofMs} ms watchdog; setup, source replay and independent certificate validation add overhead. API-call counters are public wrapper calls, not all internal native operations. Keep the larger paused run unchanged.\n`);
    return report;
  }
  try{
    if(!resume)writeOwner(out,owner);
    screens=journal.readJournal(out,'screens.jsonl',owner.hash,{repair:true,validateRow:row=>{
      const c=byCase.get(row.caseId);if(!c||row.id!==nativeId(c,row.move)||!c.alternatives.some(a=>a.move===row.move))throw new Error('Unknown focused native question.');
      const actual=validateContinuation(c,row.move,row.receipt,settings,identity.engineSha256);
      if(!isDeepStrictEqual(actual,row.summary))throw new Error('Focused continuation summary differs from its transcript.');
    }});
    for(const row of screens)screenMap.set(row.id,row);
    proofs=journal.readJournal(out,'proofs.jsonl',owner.hash,{repair:true,validateRow:row=>{
      const plan=byPlan.get(row.id),c=byCase.get(row.caseId);
      if(!plan||!c||row.caseId!==plan.caseId||row.move!==plan.move||row.mode!==plan.mode||row.rank!==plan.rank||row.san!==plan.san||row.screenHash!==screenMap.get(nativeId(c,row.move))?.hash
        ||row.fullRootUniquenessAudited!==false||!row.proof||typeof row.proof.status!=='string')throw new Error('Focused proof question identity changed.');
    }});ready=true;
    for(const row of proofs){const replayed=await replayStrategy(row.proof,byCase.get(row.caseId),byPlan.get(row.id),settings,createGame);if(replayed!==row.strategyCertificateReplayed)throw new Error('Saved strategy certificate replay differs.');}
    for(const c of cases)for(const alternative of c.alternatives){
      cancelled(signal);const id=nativeId(c,alternative.move);if(screenMap.has(id))continue;
      const child=c.childItems.find(item=>item.rootMove===alternative.move);let receipt=null;
      if(child.screenEligible){
        screener||=(dependencies.createScreener||createGoalScreener)({enginePath,nodes:settings.nodes,signal,log});
        log(`Focused defender analysis ${screens.length+1}/${reportQueryCount(cases)}: ${c.gameId}, after ${alternative.san}.`);receipt=await screener.screen(child);
      }
      const summary=validateContinuation(c,alternative.move,receipt,settings,identity.engineSha256);
      const row=journal.append(out,'screens.jsonl',{id,caseId:c.id,move:alternative.move,receipt,summary},{ownerHash:owner.hash});
      screens.push(row);screenMap.set(id,row);exportResults();
    }
    await screener?.close();screener=undefined;
    if(analysisOnly){state='analysis-ready';return exportResults();}
    state='probing';const done=new Set(proofs.map(row=>row.id));let added=0;
    for(const plan of plans){
      if(done.has(plan.id))continue;cancelled(signal);if(stopAfter&&added>=stopAfter){state='paused';return exportResults();}
      const c=byCase.get(plan.caseId),screen=screenMap.get(nativeId(c,plan.move)),legacy=plan.mode==='legacy-up-to-bound';
      const measured=instrumentRules(c.item.rules,c.root.fen,legacy?plan.move:null),pv=screen.summary.pv||[plan.move];
      const base={rules:measured.rules,profile:c.item.profile,initialFen:c.root.initialFen,initialMoves:c.root.initialMoves,
        fen:c.root.fen,solverColor:c.root.solverColor,minimumGain:settings.minimumGain,settlePlies:settings.settlePlies,
        nodeLimit:settings.proofNodes,timeLimitMs:settings.proofMs,preferredMoves:[plan.move],signal};
      log(`Bounded probe ${proofs.length+1}/${plans.length}: ${c.gameId}, ${plan.san}, ${plan.mode}.`);
      const started=Date.now(),proof=legacy?await(dependencies.legacyProof||proveMaterial)({...base,minMoves:1,maxMoves:settings.moves})
        :await(dependencies.boundProof||proveMaterialBound)({...base,moves:settings.moves,rootMoves:[plan.move],pv:pv.slice(0,32),
          ordering:plan.mode==='exact-lexical'?'lexical':'pv',maxCacheEntries:plan.mode==='exact-lexical'?0:2048});
      cancelled(signal);const strategyCertificateReplayed=await replayStrategy(proof,c,plan,settings,createGame);
      const row=journal.append(out,'proofs.jsonl',{...plan,screenHash:screen.hash,proof,apiCalls:measured.counters,wallElapsedMs:Date.now()-started,
        fullRootUniquenessAudited:false,strategyCertificateReplayed,
        scope:'First move constrained for a strategy probe. A proved strategy is not a certified unique puzzle.'},{ownerHash:owner.hash});
      proofs.push(row);done.add(row.id);added++;exportResults();
    }
    state='complete';return exportResults();
  }catch(error){state=signal?.aborted||error.name==='AbortError'?'paused':'error';failure=state==='error'?error.message:undefined;
    if(ready){const result=exportResults();if(state==='paused')return result;}throw error;
  }finally{try{await screener?.close();}finally{unlock();}}
}
function reportQueryCount(cases){return cases.reduce((n,c)=>n+c.alternatives.length,0);}
module.exports={FORMAT,DEFAULTS,MODES,FILES,sha,validateSettings,assertOutput,writeOwner,instrumentRules,queryPlans,nativeId,implementationReceipt,replayStrategy,validateContinuation,run};
