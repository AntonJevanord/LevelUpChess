'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const run = require('../scripts/puzzles/goal-screen-run');
const { createGoalScreener } = require('../scripts/puzzles/goal-screen-engine');
const { selectCoherentDepth, exactCentipawnGap } = require('../scripts/puzzles/multipv-uci');

const INITIAL = '8/7k/8/8/8/8/8/A6K b - - 0 1';
const FEN = '7k/8/8/8/8/8/8/A6K w - - 1 2';
const NEXT = {
  a1a2: '7k/8/8/8/8/8/A7/7K b - - 2 2',
  a1b1: '7k/8/8/8/8/8/8/1A5K b - - 2 2',
};
const sha = run.sha;
const clone = value => JSON.parse(JSON.stringify(value));
function rules() {
  return { createBoard(initialFen) {
    let fen = initialFen;
    return { fen: () => fen, turn: () => fen.split(' ')[1], outcome: () => null,
      moves: () => fen === INITIAL ? ['h7h8'] : fen === FEN ? Object.keys(NEXT) : [],
      push(move) {
        if (fen === INITIAL && move === 'h7h8') { fen = FEN; return true; }
        if (fen === FEN && NEXT[move]) { fen = NEXT[move]; return true; }
        return false;
      },
      san: move => move, dispose() {}, isCheck: () => false };
  } };
}
function item(index = 0, route = null) {
  const nomination = { rank: 2, move: 'h7h8', fenAfterMove: FEN, opponentToMove: 'w', scoreLossCp: 200 };
  return { id: sha(['candidate',index]), rank: 2, route,
    position: { id: sha(['parent',index]), gameId: 'game-' + index, initialFen: INITIAL,
      initialMoves: [], profileHash: 'custom-fixture' },
    row: { hash: sha(['search',index]), nomination, search: { lines: [] } },
    profile: { hash: 'custom-fixture', variant: 'chess', registry: { allocations: [{ letter: 'a', id: 'fixture' }] } },
    rules: rules(), initialMoves: ['h7h8'], fen: FEN, solverColor: 'w' };
}
function decide({ item }) {
  return { method: 'test-routing-policy', routes: item.route ? [{ goal: item.route, reason: 'fixture-' + item.route,
    preferredMoves: ['a1a2'], pv: ['a1a2'] }] : [], decisions: [] };
}
function rows(out, name) {
  const file = path.join(out,name);
  return fs.existsSync(file) ? fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse) : [];
}
function rewriteRows(out,name,mutate) {
  const records = rows(out,name); mutate(records);
  fs.writeFileSync(path.join(out,name),records.map(row => {
    const { hash,...body }=row; return JSON.stringify({...body,hash:sha(body)});
  }).join('\n')+'\n');
}
function settings(change = {}) {
  return { ...run.DEFAULTS, proofStages: [25000,100000,250000], goals: ['mate','material'], auditPercent: 0, ...change };
}
function fixture(t,{ items = [item(0,'mate'),item(1,'material'),item(2)], options = {}, onSearch } = {}) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'levelup-goal-run-test-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const sourceRoot=path.join(root,'source'),out=path.join(root,'out'),enginePath=path.join(root,'native');
  fs.mkdirSync(sourceRoot);fs.writeFileSync(enginePath,'goal-run-fake-native');
  const original=Buffer.from('{"source":"fixture"}\n'),input=path.join(sourceRoot,'source.json');fs.writeFileSync(input,original);
  const source={root:sourceRoot,owner:{hash:sha('fixture-owner')},receipt:[{file:'source.json',sha256:sha(original)}],items,
    evidence:{profilesByHash:new Map(),verification:{fixture:true}},
    verify(){if(!fs.readFileSync(input).equals(original))throw new Error('Source fixture changed');}};
  const calls={screen:0,close:0,start:0,clear:0,proofs:[],goals:[]};
  class Engine {
    async start(){calls.start++;}
    async close(){calls.close++;}
    async newGame(){calls.clear++;}
    async perft(){return Object.keys(NEXT);}
    async searchMultiPV(request){
      calls.screen++;assert.equal(request.fen,INITIAL);assert.deepEqual(request.moves,['h7h8']);
      assert.equal(request.multipv,2);assert.equal(request.nodes,160000);onSearch?.();
      const rawLines=Object.keys(NEXT).map((move,i)=>`info depth 9 multipv ${i+1} score cp ${400-i*200} nodes 160001 time 5 pv ${move}`);
      const parsed=selectCoherentDepth(rawLines,2,'a1a2');
      return {requestedMultiPV:2,expectedVariations:2,nodeBudget:160000,bestmove:'a1a2',elapsedMs:5,
        ...parsed,gap:exactCentipawnGap(parsed),rawLines};
    }
  }
  const dependencies={loadSource:async()=>source,routeScreen:decide,
    createScreener:opts=>createGoalScreener({...opts,Engine}),
    mateProof:async opts=>{calls.proofs.push(['mate',opts.nodeLimit]);return {status:'no-forced-mate',nodes:17,elapsedMs:2};},
    materialProof:async opts=>{calls.proofs.push(['material',opts.nodeLimit]);return {status:'no-material-win',nodes:23,elapsedMs:3};},
    processNomination:async (candidate,goalSettings,proofs)=>{
      assert.equal(rows(out,'screens.jsonl').length,items.length,'all screens must be durable before any proof');
      assert.equal(goalSettings.goals.length,1);
      const goal=goalSettings.goals[0];calls.goals.push(goal);
      const proof=await proofs[goal==='mate'?'mateProof':'materialProof']({rules:candidate.rules,profile:candidate.profile,
        initialFen:INITIAL,initialMoves:candidate.initialMoves,fen:FEN,solverColor:'w'});
      return {id:candidate.id,positionId:candidate.position.id,gameId:candidate.position.gameId,
        nomination:candidate.row.nomination,proofs:[{goal,proof}],puzzles:[]};
    }};
  const args={probe:sourceRoot,out,enginePath,settings:settings(options),log(){}};
  return {root,out,input,source,items,dependencies,args,calls,
    execute:changes=>run.run({...args,...changes},dependencies)};
}

test('all fresh screens persist before selective proofs; cached duplicates and resumed work run no extra native search',async t=>{
  const f=fixture(t);
  const first=await f.execute({stopAfter:1});
  assert.equal(first.state,'paused');assert.equal(first.screened,3);assert.equal(first.completedNominations,1);
  assert.equal(first.nativeSearches,1);assert.equal(first.cachedScreens,2);assert.deepEqual(f.calls.goals,['mate']);
  assert.deepEqual(f.calls.proofs,[['mate',25000]]);assert.equal(f.calls.close,1);
  const before=fs.readFileSync(path.join(f.out,'screens.jsonl'));
  const result=await f.execute({resume:true});
  assert.equal(result.state,'complete');assert.equal(result.completedNominations,3);
  assert.deepEqual(f.calls.goals,['mate','material']);assert.deepEqual(f.calls.proofs,[['mate',25000],['material',25000]]);
  assert.equal(f.calls.screen,1);assert.equal(f.calls.start,1);assert.equal(f.calls.close,1);
  assert(fs.readFileSync(path.join(f.out,'screens.jsonl')).equals(before));
  assert.equal(rows(f.out,'attempts.jsonl')[2].tasks.length,0);
});

test('interrupted nomination resumes after its saved 25k stage, without repeating the stage or native screen',async t=>{
  const f=fixture(t,{items:[item(0,'mate')]});let interrupted=true;
  const controller=new AbortController();
  f.dependencies.mateProof=async opts=>{
    f.calls.proofs.push(['mate',opts.nodeLimit]);
    if(opts.nodeLimit===25000)return {status:'unproven',reason:'proof-node-limit',nodes:25001,elapsedMs:5};
    if(interrupted){controller.abort();throw Object.assign(new Error('Interrupted'),{name:'AbortError'});}
    return {status:'no-forced-mate',nodes:50000,elapsedMs:6};
  };
  const first=await f.execute({signal:controller.signal});
  assert.equal(first.state,'paused');assert.equal(first.completedNominations,0);
  assert.equal(rows(f.out,'proofs.jsonl').length,1);assert.equal(rows(f.out,'screens.jsonl').length,1);
  interrupted=false;
  const result=await f.execute({resume:true});
  assert.equal(result.state,'complete');assert.equal(result.costs.mainNodes,75001);
  assert.deepEqual(f.calls.proofs,[['mate',25000],['mate',100000],['mate',100000]]);
  const proof=rows(f.out,'attempts.jsonl')[0].tasks[0].result.proofs[0].proof;
  assert.deepEqual(proof.staging.attempts.map(a=>[a.budget,a.reused]),[[25000,true],[100000,false]]);
  assert.equal(f.calls.screen,1);assert.equal(f.calls.close,1);
});

test('an audit selects one skipped goal and cannot escalate its fixed budget',async t=>{
  const s=settings({auditPercent:25,auditNodes:1234}),candidate=item(0);
  let choice;
  for(let i=0;i<200&&!choice;i++){
    candidate.profile.hash='audit-profile-'+i;
    choice=run.auditChoice(candidate,decide({item:candidate}),s,new Set());
  }
  assert(choice,'fixture must land in deterministic audit sample');
  const f=fixture(t,{items:[candidate],options:{auditPercent:25,auditNodes:1234}});
  const auditProof=async opts=>{f.calls.proofs.push(['audit',opts.nodeLimit]);return {status:'unproven',reason:'proof-node-limit',nodes:1235,elapsedMs:1};};
  f.dependencies.mateProof=auditProof;f.dependencies.materialProof=auditProof;
  const result=await f.execute();
  assert.deepEqual(f.calls.proofs,[['audit',1234]]);assert.deepEqual(f.calls.goals,[choice.goal]);
  assert.equal(result.costs.mainNodes,1235);assert.equal(result.costs.cells.reduce((n,c)=>n+c.audits,0),1);
  assert.equal(result.costs.cells.reduce((n,c)=>n+c.auditUnresolved,0),1);
  assert.equal(rows(f.out,'proofs.jsonl')[0].lane,'audit');
});

test('imported per-goal acceptance skips only that goal and leaves the inactive baseline unchanged',async t=>{
  const candidate=item(0,'mate'),f=fixture(t,{items:[candidate]});
  const baselineRoot=path.join(f.root,'baseline');fs.mkdirSync(baselineRoot);
  const baselineFile=path.join(baselineRoot,'bank.json');fs.writeFileSync(baselineFile,'{"bank":"preserved"}\n');
  const bytes=fs.readFileSync(baselineFile);
  f.dependencies.loadBaseline=async()=>({root:baselineRoot,owner:{hash:'baseline-owner'},receipt:[],puzzles:[],
    acceptedPuzzles:new Map([[candidate.id,[{goal:{type:'material',moves:1,minimumGain:200}}]]]),
    verifyUnchanged(){assert(fs.readFileSync(baselineFile).equals(bytes));}});
  const result=await f.execute({baseline:baselineRoot});
  assert.deepEqual(f.calls.goals,['mate']);assert.equal(result.completedNominations,1);
  assert.deepEqual(rows(f.out,'screens.jsonl')[0].reusedGoals,['material']);
  assert(fs.readFileSync(baselineFile).equals(bytes));
});

test('screen-only output resumes proofs, while recomputed checksums cannot hide changed native routing',async t=>{
  const f=fixture(t,{items:[item(0,'mate')]});
  const first=await f.execute({screenOnly:true});assert.equal(first.state,'screens-ready');assert.equal(f.calls.proofs.length,0);
  const original=fs.readFileSync(path.join(f.out,'screens.jsonl'));
  rewriteRows(f.out,'screens.jsonl',records=>{records[0].decision.routes[0].goal='material';});
  await assert.rejects(f.execute({resume:true}),/routing policy disagrees/);
  assert.equal(f.calls.screen,1);assert.equal(f.calls.proofs.length,0);assert(!fs.existsSync(path.join(f.out,'.goal-screen.lock')));
  fs.writeFileSync(path.join(f.out,'screens.jsonl'),original);
  const result=await f.execute({resume:true});assert.equal(result.state,'complete');assert.deepEqual(f.calls.goals,['mate']);
  assert.equal(f.calls.screen,1);
});

test('source mutation fails before committing the fresh screen and drains the native engine',async t=>{
  let f;f=fixture(t,{items:[item(0,'mate')],onSearch:()=>fs.appendFileSync(f.input,'changed')});
  await assert.rejects(f.execute(),/Source fixture changed/);
  assert.equal(rows(f.out,'screens.jsonl').length,0);assert.equal(rows(f.out,'proofs.jsonl').length,0);
  assert.equal(f.calls.close,1);assert(!fs.existsSync(path.join(f.out,'.goal-screen.lock')));
});

test('changed engine or owner settings rejects strict resume before doing more work',async t=>{
  const f=fixture(t,{items:[item(0,'mate')]});await f.execute({screenOnly:true});
  const ownerPath=path.join(f.out,'route.json'),originalOwner=fs.readFileSync(ownerPath),owner=JSON.parse(originalOwner);
  owner.settings.proofStages=[100000];fs.writeFileSync(ownerPath,JSON.stringify(owner));
  await assert.rejects(f.execute({resume:true}),/inputs, engine or implementation changed/);
  fs.writeFileSync(ownerPath,originalOwner);fs.appendFileSync(f.args.enginePath,'replacement');
  await assert.rejects(f.execute({resume:true}),/inputs, engine or implementation changed/);
  assert.equal(f.calls.screen,1);assert.equal(f.calls.proofs.length,0);
});
