'use strict';

// Controlled native screening transcript, real variant rules and exhaustive
// proof/export/replay. The native protocol itself has a separate engine smoke.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {run,DEFAULTS}=require('../scripts/puzzles/goal-screen-run');
const {createGoalScreener}=require('../scripts/puzzles/goal-screen-engine');
const {selectCoherentDepth,exactCentipawnGap}=require('../scripts/puzzles/multipv-uci');
const {createGatedRules}=require('../scripts/balance/grant-gating');
const {getPlayableProfile}=require('../src/design-options');
const model=require('../src/puzzle-tactics-data');

test('fresh post-mistake mate signal routes only mate and exports a genuinely proved variant puzzle',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'levelup-routed-real-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const sourceRoot=path.join(root,'source');fs.mkdirSync(sourceRoot);
  const enginePath=path.join(root,'controlled-native');fs.writeFileSync(enginePath,'controlled native fixture');
  const variant='levelup-gated-aa42fefbdca54126f693',profile=getPlayableProfile(variant);
  const rules=await createGatedRules({profile});
  const initialFen='7k/8/5KQ1/8/f7/8/8/8[] b - - 0 1',board=rules.createBoard(initialFen);
  let fen;
  try{assert(board.push('a4a2'));fen=board.fen();assert.equal(board.turn(),'w');}
  finally{board.dispose();}
  const item={id:'controlled-nomination',rank:2,rules,profile,initialMoves:['a4a2'],fen,solverColor:'w',
    position:{id:'controlled-original-root',gameId:'controlled-game',variant,initialFen,ply:0,cohort:'authored',source:{runId:'controlled-source',attempt:1}},
    row:{hash:'controlled-source-result',nomination:{rank:2,move:'a4a2',fenAfterMove:fen,opponentToMove:'w'},search:{lines:[{pv:[]},{pv:['a4a2']}]}}};
  const source={root:sourceRoot,owner:{hash:'controlled-owner'},receipt:[],items:[item],verify(){},
    evidence:{profilesByHash:new Map([[profile.hash,profile]]),verification:{scope:'Controlled source fixture, real variant proof.'}}};
  let nativeSearches=0;
  class Engine{
    async start(){} async close(){} async newGame(){}
    async pieceValues(){const pieces={};for(const a of profile.registry.allocations){const prior=profile.evaluation?.pieceValues[a.id];if(!prior)continue;
      const values=Object.fromEntries(['rawMg','captureMg','evalMg','rawEg','captureEg','evalEg'].map(key=>[key,prior[key.endsWith('Mg')?'mg':'eg']]));
      pieces[a.letter]=values;pieces[a.letter.toUpperCase()]=values;}return{pieces};}
    async perft({fen}){const b=rules.createBoard(fen);try{return b.moves();}finally{b.dispose();}}
    async searchMultiPV(options){nativeSearches++;assert.deepEqual(options.moves,['a4a2']);
      const b=rules.createBoard(fen);let second;try{assert(b.moves().includes('g6g7'));second=b.moves().find(move=>move!=='g6g7');}finally{b.dispose();}
      const rawLines=[`info depth 12 multipv 1 score mate 1 nodes ${options.nodes} time 1 pv g6g7`,
        `info depth 12 multipv 2 score cp 200 nodes ${options.nodes} time 1 pv ${second}`];
      const snapshot=selectCoherentDepth(rawLines,2,'g6g7');return{requestedMultiPV:2,expectedVariations:2,nodeBudget:options.nodes,
        bestmove:'g6g7',elapsedMs:1,...snapshot,gap:exactCentipawnGap(snapshot),rawLines};}
  }
  const dependencies={loadSource:async()=>source,createScreener:options=>createGoalScreener({...options,Engine})};
  const options={probe:sourceRoot,out:path.join(root,'output'),enginePath,
    settings:{...DEFAULTS,goals:['mate'],auditPercent:0,proofStages:[5000]},log(){}};
  const report=await run(options,dependencies);assert.equal(report.state,'complete');assert.equal(report.attackingPuzzles,1);
  assert.equal(report.costs.cells.find(row=>row.goal==='material').stages,0);assert.equal(nativeSearches,1);
  const pack=model.validatePuzzlePack(fs.readFileSync(path.join(options.out,'puzzles.json'),'utf8'));
  assert.equal(pack.puzzles.length,1);assert.equal(pack.puzzles[0].solution.move,'g6g7');assert.equal(pack.puzzles[0].goal.type,'mate');
  assert.equal(pack.puzzles[0].goal.moves,1);assert.equal(pack.puzzles[0].relevance.classification,'ordinary');
  const before=fs.readFileSync(path.join(options.out,'proofs.jsonl'));
  const resumed=await run({...options,resume:true},dependencies);assert.equal(resumed.state,'complete');assert.equal(nativeSearches,1);
  assert(fs.readFileSync(path.join(options.out,'proofs.jsonl')).equals(before));
});
