'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const command=require('../scripts/puzzle-multipv-route');
const routed=require('../scripts/puzzles/goal-screen-run');

test('goal routing CLI freezes settings and separates screen-only/check/proof-resume modes',async () => {
  const args=command.parseArgs(['--probe','p','--out','o','--screen-only','--baseline','b']);
  assert.equal(args.screenOnly,true);assert.equal(args.settings.screenNodes,160000);
  assert.deepEqual(args.settings.proofStages,[25000,100000,250000]);
  assert.equal(command.parseArgs(['--probe','p','--resume','o','--stop-after','12']).stopAfter,12);
  for (const invalid of [[],['--probe','p'],['--probe','p','--out','o','--resume','r'],
    ['--probe','p','--resume','r','--proof-stages','25000,100000'],
    ['--probe','p','--out','o','--proof-stages','100,100'],
    ['--probe','p','--out','o','--audit-percent','26'],['--probe','p','--out','o','--screen-nodes','0'],
    ['--probe','p','--out','o','--goals','mate,mate'],['--probe','p','--check','--screen-only']]) assert.throws(() => command.parseArgs(invalid));
  let called;
  await command.main(['--probe','p','--check'],{run:options=>{called=options;},log(){}});
  assert.equal(called.enginePath,undefined);assert.equal(called.check,true);
});

test('proof stages persist and reuse completed questions after an interrupted escalation',async () => {
  const rows=new Map(),calls=[],base={item:{id:'item',profile:{hash:'profile'},position:{initialFen:'initial'},initialMoves:[],fen:'root'},
    goal:'mate',lane:'routed',options:{minMoves:1,maxMoves:3,timeLimitMs:Number.MAX_SAFE_INTEGER,preferredMoves:[],pv:[]},
    screenHash:'screen',budgets:[3,7,11],stageRows:rows,save:body=>body};
  await assert.rejects(routed.stagedProof({...base,prove:async options=>{
    calls.push(options.nodeLimit);if(options.nodeLimit===7)throw Object.assign(new Error('interrupted'),{name:'AbortError'});
    return {status:'unproven',reason:'proof-node-limit',nodes:4,elapsedMs:10};
  }}),/interrupted/);
  assert.equal(rows.size,1);
  const result=await routed.stagedProof({...base,prove:async options=>{
    calls.push(options.nodeLimit);return {status:'proved',nodes:6,elapsedMs:20,solution:{move:'a1a2',replies:[]},moves:1};
  }});
  assert.deepEqual(calls,[3,7,7]);assert.equal(result.nodes,10);assert.equal(result.elapsedMs,30);
  assert.equal(result.staging.finalAttemptNodes,6);assert.equal(result.staging.attempts[0].reused,true);
  assert.deepEqual(result.staging.attempts.map(row=>row.budget),[3,7]);
});

test('ambiguity, bounded negatives, time limits and material settling unknowns never escalate',async () => {
  for (const answer of [{status:'ambiguous'},{status:'no-forced-mate'},
    {status:'unproven',reason:'proof-time-limit'},{status:'unproven',reason:'unresolved-settling-or-core-branch'}]) {
    let calls=0;
    const result=await routed.stagedProof({item:{id:'i',profile:{hash:'p'},position:{initialFen:'f'},initialMoves:[],fen:'root'},
      goal:'material',lane:'routed',options:{minMoves:1,maxMoves:3,preferredMoves:[],pv:[],timeLimitMs:10},
      screenHash:'s',budgets:[10,100,1000],stageRows:new Map(),save:body=>body,
      prove:async()=>{calls++;return {...answer,nodes:5,elapsedMs:1};}});
    assert.equal(calls,1);assert.equal(result.status,answer.status);
  }
});

test('audits are stable, at most one skipped requested attack goal, and respect baseline acceptance',() => {
  const settings={...routed.DEFAULTS,auditPercent:25};let chosen=0;
  for(let i=0;i<100;i++) {
    const item={profile:{hash:'profile-'+i},position:{initialFen:'f'},initialMoves:['e2e4']};
    const decision={routes:[{goal:'rescue'},{goal:'mate'}]};
    const audit=routed.auditChoice(item,decision,settings);
    assert.deepEqual(routed.auditChoice(item,decision,settings),audit);
    if(audit){chosen++;assert.equal(audit.goal,'material');assert.equal(audit.proofNodes,25000);}
    assert.equal(routed.auditChoice(item,decision,settings,new Set(['material'])),null);
  }
  assert(chosen>0 && chosen<100);
});

test('proof summary counts each durable stage rather than final cumulative wrappers again',() => {
  const stages=[{goal:'mate',proof:{nodes:26,elapsedMs:10,reason:'proof-node-limit'}},
    {goal:'mate',proof:{nodes:60,elapsedMs:20,status:'proved'}},
    {goal:'material',proof:{nodes:26,elapsedMs:30,reason:'proof-node-limit'}}];
  const result=routed.proofSummary(stages,[]);
  assert.equal(result.mainNodes,112);assert.equal(result.mainElapsedMs,60);
  assert.equal(result.cells.find(row=>row.goal==='mate').nodeLimits,1);
});
