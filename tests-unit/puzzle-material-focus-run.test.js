'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const cli=require('../scripts/material-focus');
const focus=require('../scripts/puzzles/material-focus-run');
const {loadFocusCases}=require('../scripts/puzzles/material-focus-cases');
const {createGoalScreener}=require('../scripts/puzzles/goal-screen-engine');
const {selectCoherentDepth,exactCentipawnGap}=require('../scripts/puzzles/multipv-uci');
const {METHOD}=require('../scripts/puzzles/material-bound-probe');
let loaded;
test.before(async()=>{loaded=await loadFocusCases();});

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'levelup-focus-run-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const enginePath=path.join(root,'controlled-engine');fs.writeFileSync(enginePath,'controlled focus native engine');
  const rules=loaded.cases[0].item.rules,profile=loaded.cases[0].item.profile;
  const calls={search:[],close:0,proofs:[]};
  class Engine{
    async start(){}async newGame(){}async close(){calls.close++;}
    async pieceValues(){const pieces={};for(const a of profile.registry.allocations){const prior=profile.evaluation?.pieceValues[a.id];if(!prior)continue;
      const fields=Object.fromEntries(['rawMg','captureMg','evalMg','rawEg','captureEg','evalEg'].map(key=>[key,prior[key.endsWith('Mg')?'mg':'eg']]));pieces[a.letter]=fields;pieces[a.letter.toUpperCase()]=fields;}return{pieces};}
    async perft({fen}){const b=rules.createBoard(fen);try{return b.moves();}finally{b.dispose();}}
    async searchMultiPV(options){calls.search.push(options);
      const b=rules.createBoard(options.fen);let moves;try{for(const m of options.moves)assert(b.push(m));moves=b.moves().slice(0,2);}finally{b.dispose();}
      const rawLines=moves.map((move,i)=>`info depth 10 multipv ${i+1} score cp ${-100-i*100} nodes ${options.nodes} time 1 pv ${move}`);
      const snapshot=selectCoherentDepth(rawLines,Math.min(2,options.legalMoveCount),moves[0]);
      return{requestedMultiPV:2,expectedVariations:Math.min(2,options.legalMoveCount),nodeBudget:options.nodes,bestmove:moves[0],elapsedMs:1,...snapshot,gap:exactCentipawnGap(snapshot),rawLines};}
  }
  const limited=(options,mode)=>{calls.proofs.push({options,mode});return{status:'unproven',reason:'proof-node-limit',nodes:options.nodeLimit+1,elapsedMs:1,
    ...(mode==='exact'?{method:METHOD,candidateOnly:true,rootUniquenessAudited:false,requestedMoves:options.moves,metrics:{boundsEntered:[options.moves]}}:{})};};
  const dependencies={loadCases:async()=>loaded,createScreener:options=>createGoalScreener({...options,Engine}),
    legacyProof:async options=>limited(options,'legacy'),boundProof:async options=>limited(options,'exact')};
  return{root,enginePath,out:path.join(root,'out'),calls,dependencies};
}

test('focused CLI exposes a bounded check/run/resume workflow',async()=>{
  const options=cli.parseArgs(['--out','new']);assert.equal(options.settings.proofMs,2000);assert.equal(options.settings.proofNodes,1000);
  assert.equal(cli.parseArgs(['--resume','owned','--stop-after','1']).stopAfter,1);
  for(const args of [[],['--out','o','--proof-ms','0'],['--out','o','--proof-nodes','10001'],
    ['--resume','o','--nodes','160000'],['--check','--analysis-only'],['--out','o','--stop-after','13']])assert.throws(()=>cli.parseArgs(args));
  let optionsRead;await cli.main(['--check'],{run:options=>{optionsRead=options;},log(){}});assert.equal(optionsRead.enginePath,undefined);
});

test('four independent defender searches persist before bounded probes and resume repeats neither',async t=>{
  const f=fixture(t),options={out:f.out,enginePath:f.enginePath,log(){}};
  const first=await focus.run({...options,analysisOnly:true},f.dependencies);
  assert.equal(first.state,'analysis-ready');assert.equal(first.nativeQueries,4);assert.equal(f.calls.proofs.length,0);assert.equal(f.calls.close,1);
  for(const row of first.analyses){assert.equal(row.summary.status,'unknown');assert.equal(row.summary.qualifies,null);assert.equal(row.summary.defenderScore.value,-100);}
  assert.equal(fs.existsSync(path.join(f.out,'puzzles.json')),false);
  const second=await focus.run({...options,resume:true,stopAfter:1},f.dependencies);
  assert.equal(second.state,'paused');assert.equal(second.completedProbes,1);assert.equal(f.calls.search.length,4);
  const third=await focus.run({...options,resume:true},f.dependencies);
  assert.equal(third.state,'complete');assert.equal(third.completedProbes,12);assert.equal(f.calls.proofs.length,12);assert.equal(f.calls.search.length,4);
  assert.equal(f.calls.proofs.filter(c=>c.mode==='legacy').length,4);
  for(const c of f.calls.proofs.filter(c=>c.mode==='exact'))assert.equal(c.options.moves,3);
  const before=fs.readFileSync(path.join(f.out,'proofs.jsonl'));
  await focus.run({...options,resume:true},f.dependencies);assert(fs.readFileSync(path.join(f.out,'proofs.jsonl')).equals(before));
});

test('native results must match the declared engine and budget before initial persistence',async t=>{
  const f=fixture(t);
  await assert.rejects(focus.run({out:f.out,enginePath:f.enginePath,log(){}},{...f.dependencies,createScreener:()=>({
    async screen(){return{engineSha256:'wrong',settings:{nodes:1}};},async close(){f.calls.close++;}
  })}),/receipt settings/);
  assert.equal(f.calls.close,1);assert.equal(fs.existsSync(path.join(f.out,'screens.jsonl')),false);
});

test('saved summaries cannot be forged by recomputing a row checksum; sources remain unchanged',async t=>{
  const f=fixture(t),options={out:f.out,enginePath:f.enginePath,analysisOnly:true,log(){}};
  await focus.run(options,f.dependencies);
  const file=path.join(f.out,'screens.jsonl'),rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
  rows[0].summary.qualifies=true;const{hash,...body}=rows[0];rows[0].hash=focus.sha(body);fs.writeFileSync(file,rows.map(JSON.stringify).join('\n')+'\n');
  const before=fs.readFileSync(file);await assert.rejects(focus.run({...options,resume:true},f.dependencies),/summary differs/);
  assert(fs.readFileSync(file).equals(before));assert.equal(f.calls.search.length,4);
});

test('focus output cannot be placed inside a paused owned experiment or its archives',t=>{
  const f=fixture(t),owned=path.join(f.root,'old-routed');fs.mkdirSync(owned);fs.writeFileSync(path.join(owned,'route.json'),'{}');
  assert.throws(()=>focus.assertOutput(path.join(owned,'nested-focus'),false),/owned experiment/);
  assert.throws(()=>focus.assertOutput(path.resolve(__dirname,'../experiments/puzzles/results/nested-focus'),false),/archived inputs/);
});

test('proved strategy replay rejects a different first move or easier goal before opening a board',async()=>{
  const c=loaded.cases[0],plan={mode:'exact-pv-cache',move:c.alternatives[0].move};
  const proof={status:'proved',method:METHOD,candidateOnly:true,rootUniquenessAudited:false,
    goal:{type:'material',moves:3,minimumGain:200,settlePlies:4,valuePolicy:'base-plus-level-v1'},solution:{move:'a1a2'}};
  await assert.rejects(focus.replayStrategy(proof,c,plan,focus.DEFAULTS,async()=>{throw new Error('Must not open');}),/differs from/);
  const wrong={...proof,solution:{move:plan.move},goal:{...proof.goal,minimumGain:100}};
  await assert.rejects(focus.replayStrategy(wrong,c,plan,focus.DEFAULTS,async()=>{throw new Error('Must not open');}),/differs from/);
});
