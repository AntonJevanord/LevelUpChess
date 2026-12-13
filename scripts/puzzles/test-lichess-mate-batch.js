
'use strict';

// Put alongside practical-mate-screen.js in scripts/puzzles/.
// Read puzzle-results/lichess-600/lichess-600.json from the Python sampler.
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {screenMate,traceMate}=require('./practical-mate-screen');
const {Chess}=require('chess.js');
const {resolveEngine}=require('../generate-puzzles');
const sha=x=>createHash('sha256').update(x).digest('hex');

class StockfishUci {
  constructor(binary){
    this.child=spawn(binary,[],{stdio:['pipe','pipe','pipe']});
    this.pending=[];this.buffer='';this.onLine=null;this.dead=null;this.stderr='';
    this.child.stdout.setEncoding('utf8');this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data',s=>this.stderr=(this.stderr+s).slice(-2500));
    this.child.stdout.on('data',s=>{
      this.buffer+=s;
      let k;
      while((k=this.buffer.indexOf('\n'))!==-1){
        const line=this.buffer.slice(0,k).trim();this.buffer=this.buffer.slice(k+1);
        this.onLine?.(line);
        for(const w of [...this.pending])if(w.match(line)){
          this.pending.splice(this.pending.indexOf(w),1);
          clearTimeout(w.timer);w.resolve(line);
        }
      }
    });
    this.child.on('error',e=>this.fail(e));
    this.child.on('exit',code=>this.fail(new Error(`Engine exited (${code}): ${this.stderr}`)));
  }
  fail(e){this.dead=e;for(const w of this.pending.splice(0)){clearTimeout(w.timer);w.reject(e);}}
  send(s){if(this.dead)throw this.dead;this.child.stdin.write(s+'\n');}
  wait(match,ms=180000){
    if(this.dead)return Promise.reject(this.dead);
    return new Promise((resolve,reject)=>{
      const w={match,resolve,reject,timer:null};
      w.timer=setTimeout(()=>{this.pending=this.pending.filter(x=>x!==w);reject(Error('Engine timed out: '+this.stderr));},ms);
      this.pending.push(w);
    });
  }
  async ready(){const p=this.wait(x=>x==='readyok');this.send('isready');await p;}
  async start(){
    const p=this.wait(x=>x==='uciok');this.send('uci');await p;
    // Fairy-Stockfish and ordinary Stockfish both default to chess;
    // avoid a Pegasus variant inherited from other experiments.
    this.send('setoption name UCI_Variant value chess');
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 32');
    this.send('setoption name UCI_LimitStrength value false');
    await this.ready();
  }
  async analyze({fen,multipv,nodes,depth}){
    this.send('setoption name MultiPV value '+multipv);
    await this.ready();
    const depths=new Map();
    this.onLine=line=>{
      if(!line.startsWith('info ')||!line.includes(' pv '))return;
      const d=/\bdepth (\d+)/.exec(line),m=/\bmultipv (\d+)/.exec(line);
      const s=/\bscore (cp|mate) (-?\d+)(?:\s+(lowerbound|upperbound))?/.exec(line);
      const p=/\bpv (.*)$/.exec(line);
      if(!d||!s||!p)return;
      const n=+d[1],rank=+(m?.[1]||1);
      if(!depths.has(n))depths.set(n,new Map());
      depths.get(n).set(rank,{multipv:rank,depth:n,score:{type:s[1],value:+s[2],bound:!!s[3]},pv:p[1].trim().split(/\s+/)});
    };
    try{
      const done=this.wait(x=>/^bestmove\b/.test(x));
      this.send('position fen '+fen);
      this.send(`go depth ${depth} nodes ${nodes}`);
      await done;
    }finally{this.onLine=null;}
    // A complete pair at the deepest available common depth.
    const complete=[...depths.entries()]
      .filter(([,rows])=>Array.from({length:multipv},(_,i)=>rows.has(i+1)).every(Boolean))
      .sort((a,b)=>b[0]-a[0]);
    const chosen=complete[0];
    return {complete:!!chosen,lines:chosen?Array.from({length:multipv},(_,i)=>chosen[1].get(i+1)):[]};
  }
  close(){try{this.child.stdin.write('quit\n');}catch{}this.child.kill();}
}

function args(argv){
  const x={input:path.resolve('puzzle-results/lichess-600/lichess-600.json'),
    out:null,engine:null,nodes:250000,depth:14,limit:Infinity,onlyMate:false,followLine:false};
  for(let i=0;i<argv.length;i++){
    const f=argv[i];
    if(f==='--only-mate'){x.onlyMate=true;continue;}
    if(f==='--follow-line'){x.followLine=true;continue;}
    if(!['--input','--out','--engine','--nodes','--depth','--limit'].includes(f)||i+1>=argv.length)throw Error('Bad option '+f);
    const value=argv[++i];
    if(f==='--input')x.input=path.resolve(value);
    if(f==='--out')x.out=path.resolve(value);
    if(f==='--engine')x.engine=value;
    if(f==='--nodes')x.nodes=+value;
    if(f==='--depth')x.depth=+value;
    if(f==='--limit')x.limit=+value;
  }
  if(!Number.isSafeInteger(x.nodes)||x.nodes<1||!Number.isSafeInteger(x.depth)||x.depth<1||
     (x.limit!==Infinity&&(!Number.isSafeInteger(x.limit)||x.limit<1)))throw Error('Invalid search limits');
  x.out??=path.join(path.dirname(x.input),x.followLine?'mate-follow-results.jsonl':'mate-screen-results.jsonl');
  return x;
}

function createChessBoard(fen){
  const chess=new Chess(fen);
  return {
    fen:()=>chess.fen(),
    moves:()=>chess.moves({verbose:true}).map(m=>m.from+m.to+(m.promotion||'')),
    push:uci=>{try{return !!chess.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]});}catch{return false;}},
    isCheckmate:()=>chess.isCheckmate(),
    dispose:()=>{}
  };
}

async function main(){
  const opt=args(process.argv.slice(2));
  const bytes=fs.readFileSync(opt.input);
  const dataset=JSON.parse(bytes.toString('utf8'));
  if(dataset.format!=='levelup-lichess-benchmark-001'||!Array.isArray(dataset.puzzles))throw Error('Unexpected Lichess JSON structure');
  const puzzles=dataset.puzzles.filter(p=>!opt.onlyMate||/^mate_[123]$/.test(p.category));
  const key=sha(JSON.stringify({source:sha(bytes),version:2,followLine:opt.followLine,nodes:opt.nodes,depth:opt.depth,
    onlyMate:opt.onlyMate,engine:opt.engine||'default',screen:sha(fs.readFileSync(require.resolve('./practical-mate-screen')))}));
  fs.mkdirSync(path.dirname(opt.out),{recursive:true});
  const completed=new Map();
  if(fs.existsSync(opt.out))for(const line of fs.readFileSync(opt.out,'utf8').split(/\r?\n/)){
    if(!line.trim())continue;
    const row=JSON.parse(line);if(row.runKey!==key)throw Error('Output has different parameters. Select another --out.');
    completed.set(row.id,row);
  }
  const engine=new StockfishUci(resolveEngine(opt.engine));
  let interrupted=false;
  process.on('SIGINT',()=>{interrupted=true;try{engine.send('stop');}catch{}});
  try{
    await engine.start();
    let used=0;
    for(let i=0;i<puzzles.length&&!interrupted;i++){
      const p=puzzles[i];if(completed.has(p.id))continue;if(used>=opt.limit)break;
      used++;
      let result=null,error=null;
      const start=Date.now();
      try{
        engine.send('ucinewgame');await engine.ready();
        // Benchmark all six categories. Do NOT tell the screen the Lichess answer.
        if(opt.followLine){
          result=await traceMate({fen:p.fen,analyze:q=>engine.analyze(q),
            createBoard:createChessBoard,lichessSolution:p.solution||[],
            nodes:opt.nodes,depth:opt.depth,maxMateMoves:3});
        } else {
          result=await screenMate({fen:p.fen,analyze:q=>engine.analyze(q),nodes:opt.nodes,depth:opt.depth,maxMateMoves:3});
        }
      }catch(e){error=String(e.stack||e);}
      if(interrupted)break;
      const row={runKey:key,id:p.id,category:p.category,rating:p.rating,fen:p.fen,
        expectedMateMoves:/^mate_([123])$/.test(p.category)?+p.category.slice(-1):null,
        status:result?.status||'error',result,error,elapsedMs:Date.now()-start,
        expectedSolution:p.solution||[],sameFullLine:result?.sameFullLine??null,
        sameSolverLine:result?.sameSolverLine??null};
      fs.appendFileSync(opt.out,JSON.stringify(row)+'\n');
      completed.set(p.id,row);
      console.log(`${i+1}/${puzzles.length} ${p.category.padEnd(12)} ${row.status.padEnd(28)} mate=${result?.mateMoves??'-'} ${p.id}`+
        (opt.followLine?` fullMatch=${result?.sameFullLine?'yes':'no'} line=${result?.played?.join(' ')||'-'}`:''));
    }
  }finally{engine.close();}
  const summary={format:'levelup-lichess-mate-screen-001',runKey:key,total:puzzles.length,
    completed:completed.size,categories:{},output:opt.out,followLine:opt.followLine};
  for(const row of completed.values()){
    const c=summary.categories[row.category]??={total:0,counts:{},correctDistance:0,fullLineMatches:0,solverLineMatches:0,confirmedMates:0,uniqueAtAllSteps:0};
    c.total++;c.counts[row.status]=(c.counts[row.status]||0)+1;
    if(row.expectedMateMoves!==null && row.result?.mateMoves===row.expectedMateMoves)c.correctDistance++;
    if(row.result?.sameFullLine)c.fullLineMatches++;
    if(row.result?.sameSolverLine)c.solverLineMatches++;
    if(row.result?.verifiedMate)c.confirmedMates++;
    if(row.result?.uniqueEveryStep)c.uniqueAtAllSteps++;
  }
  const summaryFile=opt.out.replace(/\.jsonl$/i,'')+'-summary.json';
  fs.writeFileSync(summaryFile,JSON.stringify(summary,null,2)+'\n');
  console.log('\nSummary:',summaryFile,'\nResults:',opt.out);
  console.log(JSON.stringify(summary.categories,null,2));
}
if(require.main===module)main().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
module.exports={StockfishUci,args};
