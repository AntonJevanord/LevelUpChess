
'use strict';
const assert=require('node:assert/strict');
const {inspectMateLines,screenMate}=require('./practical-mate-screen');
const score=(type,value)=>({type,value});
function result(a,b,depth=12){return {complete:true,lines:[{multipv:1,depth,score:a,pv:['e2e4','e7e5']},{multipv:2,depth,score:b,pv:['d2d4']}]};}
(async()=>{
 assert.equal(inspectMateLines(result(score('mate',2),score('mate',3))).status,'unique-mate-candidate');
 assert.equal(inspectMateLines(result(score('mate',2),score('cp',1500))).status,'unique-mate-candidate');
 assert.equal(inspectMateLines(result(score('mate',2),score('mate',2))).status,'ambiguous-mate');
 assert.equal(inspectMateLines(result(score('cp',500),score('cp',200))).status,'no-mate');
 assert.equal(inspectMateLines(result(score('mate',3),score('mate',4)),{exactMateMoves:2}).status,'no-mate');
 assert.equal(inspectMateLines(result(score('mate',2),score('mate',1))).status,'inconclusive');
 assert.equal(inspectMateLines(result(score('mate',2),score('cp',0),2)).status,'inconclusive');
 assert.equal(inspectMateLines({complete:false,lines:[]}).status,'inconclusive');
 let calls=0;
 const out=await screenMate({fen:'dummy',analyze:async q=>{calls++;assert.equal(q.multipv,2);return result(score('mate',1),score('mate',2));}});
 assert.equal(out.status,'unique-mate-candidate');assert.equal(calls,1);
 console.log('All practical mate screen mock tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

// PV-following smoke test: reanalyze on each solver turn, compare to Lichess.
(async()=>{
  const {traceMate}=require('./practical-mate-screen');
  const graph={
    a:{fen:'a',turn:'w',moves:{e2e4:'b',d2d4:'x'}},
    b:{fen:'b',turn:'b',moves:{e7e5:'c'}},
    c:{fen:'c',turn:'w',moves:{d1h5:'d',c2c4:'x'}},
    d:{fen:'d',turn:'b',moves:{b8c6:'e'}},
    e:{fen:'e',turn:'w',moves:{h5f7:'mate',h5h4:'x'}},
    x:{fen:'x',turn:'w',moves:{}},
    mate:{fen:'mate',turn:'b',moves:{}}
  };
  function createBoard(f){let v=f;return {fen:()=>v,moves:()=>Object.keys(graph[v].moves),push(m){if(!graph[v].moves[m])return false;v=graph[v].moves[m];return true;},isCheckmate:()=>v==='mate',dispose(){}};}
  const searches={
    a:[{multipv:1,depth:12,score:score('mate',3),pv:['e2e4','e7e5','d1h5']},{multipv:2,depth:12,score:score('cp',500),pv:['d2d4']}],
    c:[{multipv:1,depth:12,score:score('mate',2),pv:['d1h5','b8c6','h5f7']},{multipv:2,depth:12,score:score('mate',3),pv:['c2c4']}],
    e:[{multipv:1,depth:12,score:score('mate',1),pv:['h5f7']},{multipv:2,depth:12,score:score('cp',300),pv:['h5h4']}]
  };
  const calls=[];
  const outcome=await traceMate({fen:'a',createBoard,lichessSolution:['e2e4','e7e5','d1h5','b8c6','h5f7'],
    analyze:async({fen,multipv})=>{calls.push(fen);assert.equal(multipv,2);return {complete:true,lines:searches[fen]};}});
  assert.deepEqual(calls,['a','c','e']);
  assert.equal(outcome.status,'unique-mate-line-candidate');
  assert.equal(outcome.sameFullLine,true);
  assert.equal(outcome.sameSolverLine,true);
  assert.equal(outcome.verifiedMate,true);
  const alt=await traceMate({fen:'a',createBoard,lichessSolution:['e2e4','e7e5','c2c4','b8c6','h5f7'],
    analyze:async({fen})=>({complete:true,lines:searches[fen]})});
  assert.equal(alt.sameFullLine,false);
  assert.equal(alt.firstDivergence,2);
  console.log('All PV-following mate tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
