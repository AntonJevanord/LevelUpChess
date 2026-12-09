#!/usr/bin/env node
'use strict';
const path=require('node:path');
const {resolveEngine}=require('./generate-puzzles');
const focus=require('./puzzles/material-focus-run');
const HELP=`Focused material follow-up: two saved positions, not a new collection

  npm.cmd run puzzles:material:focus -- --check
  npm.cmd run puzzles:material:focus -- --out puzzle-results/material-focus-001
  npm.cmd run puzzles:material:focus -- --resume puzzle-results/material-focus-001

The two archived positions and their original histories ship with this build.
Each best/alternative first move is played before a fresh MultiPV 2 defender
analysis at 320k TOTAL nodes. Four native queries extend the old alternatives;
their scores remain labelled from the defender's perspective.

Twelve fixed-first-move strategy probes then compare the legacy up-to-three
policy with exact-three lexical/no-cache and exact-three PV/cache modes.
Each probe defaults to 1,000 visits AND a 2,000 ms watchdog. These are small
diagnostics, not puzzle certification or a full-root uniqueness audit.

  --nodes N         New output: 1,000–1,000,000 native nodes (default 320000)
  --proof-nodes N   New output: 1–10,000 visits per probe (default 1000)
  --proof-ms N      New output: 1–10,000 ms per probe (default 2000)
  --moves N         New output: exact comparison bound, 1–3 (default 3)
  --analysis-only   Save native continuation analyses; leave probes for resume
  --stop-after N    Finish at most 1–12 NEW proof probes this invocation
  --engine PATH    Compatible native executable, or FAIRY_STOCKFISH_PATH

--check validates the archived inputs without an engine, proofs or output.
Settings, source and code identities are fixed on resume. Ctrl+C preserves
completed native queries/probes; only the interrupted question restarts.
Output: focus.json, screens.jsonl, proofs.jsonl, report.json and report.md.
Nothing is appended to the paused study and no puzzles.json is created.
`;
function parseArgs(args){
  if(args.length===1&&['--help','-h'].includes(args[0]))return{help:true};
  const options={settings:{...focus.DEFAULTS}},seen=new Set();
  const numbers={nodes:'nodes','proof-nodes':'proofNodes','proof-ms':'proofMs',moves:'moves'};let changed=false;
  for(let i=0;i<args.length;i++){
    const key=args[i]?.startsWith('--')?args[i].slice(2):'';
    if(!['check','out','resume','analysis-only','stop-after','engine',...Object.keys(numbers)].includes(key)||seen.has(key))throw new Error('Unknown or repeated focus option; see --help.');
    seen.add(key);
    if(key==='check'||key==='analysis-only'){options[key==='check'?'check':'analysisOnly']=true;continue;}
    const value=args[++i];if(!value||value.startsWith('--'))throw new Error(`--${key} needs a value.`);
    if(numbers[key]||key==='stop-after'){
      if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value)))throw new Error(`Invalid --${key}.`);
      if(key==='stop-after')options.stopAfter=Number(value);else{options.settings[numbers[key]]=Number(value);changed=true;}
    }else options[key]=path.resolve(value);
  }
  focus.validateSettings(options.settings);
  if([options.out,options.resume,options.check].filter(Boolean).length!==1)throw new Error('Choose exactly one of --out, --resume or --check.');
  if(options.resume&&changed)throw new Error('Resume retains the original focus settings.');
  if(options.stopAfter!==undefined&&(options.stopAfter<1||options.stopAfter>12))throw new Error('--stop-after must be 1–12.');
  if(options.check&&(options.engine||options.analysisOnly||options.stopAfter!==undefined))throw new Error('--check starts no engine or proof; omit runtime options.');
  return options;
}
async function main(args=process.argv.slice(2),dependencies={}){
  const options=parseArgs(args),log=dependencies.log||console.log;
  if(options.help){log(HELP);return{help:true};}
  const controller=new AbortController(),abort=()=>controller.abort();process.on('SIGINT',abort);
  try{return await(dependencies.run||focus.run)({...options,out:options.out||options.resume,resume:Boolean(options.resume),
    signal:controller.signal,enginePath:options.check?undefined:dependencies.enginePath||resolveEngine(options.engine),log},dependencies);}
  finally{process.removeListener('SIGINT',abort);}
}
if(require.main===module)main().catch(error=>{console.error('Material focus:',error.message);process.exitCode=1;});
module.exports={HELP,parseArgs,main};
