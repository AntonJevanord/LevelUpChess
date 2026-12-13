
'use strict';

/**
 * Lightweight MultiPV-2 mate screening and PV-following (engine evidence,
 * not a mathematical mate proof). Scores are from the side to move.
 */
function inspectMateLines(search, {maxMateMoves = 3, exactMateMoves = null, minDepth = 1} = {}) {
  if (!Number.isInteger(maxMateMoves) || maxMateMoves < 1 ||
      (exactMateMoves !== null && (!Number.isInteger(exactMateMoves) || exactMateMoves < 1)) ||
      !Number.isInteger(minDepth) || minDepth < 1) throw new Error('Invalid mate screening settings');
  const base = {status:'inconclusive', reason:'incomplete-multipv', mateMoves:null, firstMove:null};
  if (!search?.complete || !Array.isArray(search.lines)) return base;
  const lines = [...search.lines].sort((a,b)=>(a.multipv??0)-(b.multipv??0));
  const [first,second] = lines;
  if (!first || !second || first.multipv!==1 || second.multipv!==2 ||
      !Array.isArray(first.pv) || !first.pv[0] || !Array.isArray(second.pv) || !second.pv[0] ||
      first.pv[0]===second.pv[0] ||
      !Number.isInteger(first.depth) || first.depth!==second.depth || first.depth<minDepth ||
      ![first,second].every(x => ['cp','mate'].includes(x.score?.type) &&
        Number.isInteger(x.score.value) && !x.score.bound && !x.bound)) return base;
  const detail = {firstMove:first.pv[0], secondMove:second.pv[0],
                  depth:first.depth, best:first.score, runnerUp:second.score, pv:first.pv};
  if (first.score.type!=='mate' || first.score.value<=0)
    return {status:'no-mate', reason:'best-line-not-positive-mate', mateMoves:null, ...detail};
  const n=first.score.value;
  if (first.depth<2*n-1) return {status:'inconclusive',reason:'depth-below-mate-horizon',mateMoves:n,...detail};
  if (exactMateMoves!==null && n!==exactMateMoves)
    return {status:'no-mate',reason:'different-mate-distance',mateMoves:n,...detail};
  if (n>maxMateMoves) return {status:'no-mate',reason:'mate-exceeds-limit',mateMoves:n,...detail};
  if (second.score.type==='mate' && second.score.value>0 && second.score.value<n)
    return {status:'inconclusive',reason:'inconsistent-mate-ranking',mateMoves:n,...detail};
  if (second.score.type==='mate' && second.score.value>0 && second.score.value<=n)
    return {status:'ambiguous-mate',reason:'alternative-mates-within-limit',mateMoves:n,...detail};
  return {status:'unique-mate-candidate',reason:'unique-fastest-mate-at-search-budget',mateMoves:n,...detail,
          scope:'Engine search is not an exhaustive mate proof; verify before publication.'};
}

async function screenMate({fen, analyze, nodes=250000, depth=14, maxMateMoves=3, exactMateMoves=null, signal}={}) {
  if (typeof fen!=='string' || !fen.trim() || typeof analyze!=='function') throw Error('fen and analyze are required');
  if (!Number.isInteger(nodes)||nodes<1||!Number.isInteger(depth)||depth<1) throw Error('Invalid engine limits');
  const search=await analyze({fen,multipv:2,nodes,depth,signal});
  return inspectMateLines(search,{maxMateMoves,exactMateMoves});
}

/**
 * Re-search the attacking side's turn at each step; use the first PV's reply
 * as the defender move.  Board adapter: createBoard(fen) ->
 * {fen(), moves(), push(uci), isCheckmate(), dispose()}.
 * Each move is checked against the board's legal moves.
 *
 * Lichess solution is the full alternating UCI line, STARTING WITH solver.
 */
async function traceMate({fen, analyze, createBoard, lichessSolution=[], nodes=250000,
  depth=14, maxMateMoves=3, signal}={}) {
  if(typeof createBoard!=='function') throw Error('createBoard(fen) is required');
  if(!Array.isArray(lichessSolution)) throw Error('lichessSolution must be an array');
  if(!Number.isInteger(maxMateMoves)||maxMateMoves<1) throw Error('Invalid maxMateMoves');
  if(typeof analyze!=='function'||typeof fen!=='string'||!fen.trim()) throw Error('fen and analyze are required');
  const board=createBoard(fen);
  const played=[], steps=[];
  let root=null, failure=null, verifiedMate=false;
  try {
    for(let step=1;step<=maxMateMoves;step++) {
      if(signal?.aborted) throw new Error('Analysis aborted');
      const positionFen=board.fen();
      const s=inspectMateLines(await analyze({fen:positionFen,multipv:2,nodes,depth,signal}),
        {maxMateMoves:maxMateMoves-step+1});
      if(!root) root=s;
      const record={step,fen:positionFen,rank1:s.firstMove||null,rank2:s.secondMove||null,
        mateMoves:s.mateMoves,status:s.status,reason:s.reason,best:s.best||null,
        runnerUp:s.runnerUp||null,depth:s.depth||null,defense:null,
        lichessSolverMove:lichessSolution[(step-1)*2]||null,
        sameSolverMove:null};
      steps.push(record);
      if(!s.firstMove || s.best?.type!=='mate' || s.best.value<=0 ||
         s.status==='inconclusive' || s.mateMoves>maxMateMoves-step+1) {
        failure='engine-did-not-confirm-continuation';break;
      }
      record.sameSolverMove=record.lichessSolverMove===s.firstMove;
      const legal=board.moves();
      if(!legal.includes(s.firstMove)||!board.push(s.firstMove)) {
        failure='illegal-engine-solver-move';break;
      }
      played.push(s.firstMove);
      if(board.isCheckmate()) {
        verifiedMate=true;
        if(s.mateMoves!==1) failure='mate-distance-inconsistent-with-play';
        break;
      }
      if(s.mateMoves===1) {failure='mate-in-one-not-delivered';break;}
      const reply=s.pv?.[1];
      if(!reply || !board.moves().includes(reply)||!board.push(reply)) {
        failure='missing-or-illegal-pv-defense';break;
      }
      record.defense=reply;
      played.push(reply);
    }
    if(!verifiedMate&&!failure)failure='move-limit-reached-before-mate';
  } finally {board.dispose();}
  const expected=lichessSolution;
  const sameFullLine=expected.length>0 &&
    verifiedMate && played.length===expected.length && played.every((m,i)=>m===expected[i]);
  const solverLine=played.filter((_,i)=>i%2===0);
  const lichessSolverLine=expected.filter((_,i)=>i%2===0);
  const sameSolverLine=expected.length>0 && verifiedMate &&
    solverLine.length===lichessSolverLine.length && solverLine.every((m,i)=>m===lichessSolverLine[i]);
  const uniqueEveryStep=steps.length>0 && steps.every(s=>s.status==='unique-mate-candidate');
  let status;
  if(!verifiedMate || failure)status='inconclusive';
  else if(root?.status==='ambiguous-mate')status='ambiguous-first-move';
  else if(root?.status!=='unique-mate-candidate')status='inconclusive';
  else if(!uniqueEveryStep)status='nonunique-continuation';
  else status='unique-mate-line-candidate';
  return {status,rootStatus:root?.status||'inconclusive',mateMoves:root?.mateMoves||null,
    firstMove:played[0]||null,steps,played,solverLine,verifiedMate,
    rootUnique:root?.status==='unique-mate-candidate',uniqueEveryStep,
    sameFullLine,sameSolverLine,lichessSolution:expected,
    firstDivergence:expected.length?(()=>{const n=Math.min(expected.length,played.length);
      for(let i=0;i<n;i++)if(expected[i]!==played[i])return i;
      return expected.length===played.length?null:n;})():null,
    failure,engineSearches:steps.length,
    scope:'Following an engine PV is not a proof against every legal defense.'};
}

module.exports={inspectMateLines,screenMate,traceMate};
