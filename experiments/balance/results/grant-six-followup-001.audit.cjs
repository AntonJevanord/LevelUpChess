#!/usr/bin/env node
'use strict';
// Forensic replay against the published plan. The original owned runtime and
// manifests were not uploaded, and are not reconstructed as original evidence.
const fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto');
const zlib=require('node:zlib'),os=require('node:os');
const root=path.resolve(__dirname,'../../..');
const output=path.resolve(process.argv[2]||fs.mkdtempSync(path.join(os.tmpdir(),'levelup-grant-six-audit-')));
const journal=process.argv[3]||path.join(__dirname,'grant-six-followup-001.games.jsonl.gz');
const reportFile=process.argv[4]||path.join(__dirname,'grant-six-followup-001.uploaded-report.md.gz');
const read=file=>{const bytes=fs.readFileSync(file);return file.endsWith('.gz')?zlib.gunzipSync(bytes):bytes;};
const sha=x=>createHash('sha256').update(x).digest('hex');
const norm=x=>x.replace(/\r\n/g,'\n');
const median=x=>{const y=[...x].sort((a,b)=>a-b);return y.length?(y[Math.floor((y.length-1)/2)]+y[Math.floor(y.length/2)])/2:null;};
const timing=rows=>{const d=rows.map(row=>row.durationMs).filter(Number.isFinite);return {timedRecords:d.length,totalMs:d.reduce((a,b)=>a+b,0),meanMs:d.length?d.reduce((a,b)=>a+b,0)/d.length:null,medianMs:median(d),minMs:d.length?Math.min(...d):null,maxMs:d.length?Math.max(...d):null};};
async function main(){
 fs.mkdirSync(output,{recursive:true});
 const original=read(reportFile).toString('utf8'),bytes=read(journal);
 const journalRoot=path.join(output,'source');fs.mkdirSync(journalRoot,{recursive:true});fs.writeFileSync(path.join(journalRoot,'games.jsonl'),bytes);
 const identity=original.match(/Run: ([^.]+)\. Plan: ([^ ]+) \/ ([a-f0-9]{64})\. Engine: ([a-f0-9]{64})\./);
 if(!identity)throw Error('Report has no declared identity footer.');
 const overlay=require(path.join(root,'scripts/balance/gated-grants-overlay.js')).ensureGatedOverlay({root,cacheDirectory:path.join(output,'cache'),name:'grant-six-followup-v19-001',entryFile:'scripts/grant-six-followup.js',definitionFile:'src/balance-designs-grant-six-followup.js'});
 const base=overlay.directory, command=require(path.join(base,'scripts/grant-six-followup.js'));
 const plan=require(path.join(base,'scripts/balance/grant-six-followup-plan.js')).buildPlan();
 const planHash=sha(JSON.stringify(plan));
 if(planHash!==identity[3]||plan.id!==identity[2])throw Error('Source plan does not match the published reconstruction.');
 const manifest={runId:identity[1],planHash,engineSha256:identity[4],plan};
 process.stderr.write(`Replaying ${plan.id}: ${bytes.length} source bytes\n`);
 const records=await command.readRecords(journalRoot,manifest,require(path.join(base,'scripts/balance/grant-gating.js')).createGatedRules);
 const result=command.summarize(manifest,records), rendered=command.renderReport(result),latest=command.latestRecords(records);
 fs.writeFileSync(path.join(output,'recomputed.json'),JSON.stringify(result,null,2)+'\n');
 fs.writeFileSync(path.join(output,'recomputed.md'),rendered);
 const compact=row=>Object.fromEntries(Object.entries(row).filter(([key])=>!['grant','openings'].includes(key)));
 const groups=result.groups.map(group=>{const active=plan.groups.find(row=>row.id===group.id),all=active.schedule.map(game=>latest.get(game.id)).filter(Boolean);
 return {...compact(group), grant:{id:group.grant.id,label:group.grant.label,movement:group.grant.movement,cost:group.grant.cost,searchPrior:group.grant.searchPrior}, timing:timing(all), comparisons:group.comparisons.map(row=>({...compact(row),timing:timing(all.filter(record=>record.comparisonId===row.id))}))};});
 const audit={schemaVersion:1,format:'forensic-grant-six-followup-audit-001',reviewedOn:'2026-12-03',sourceCodeCommit:'8a7c37d4b6173b0ec71e08d3977edfe824f3f2b4',runId:manifest.runId,planId:plan.id,planHash,engineSha256:manifest.engineSha256,
 originalOwnedRuntimeProvenanceVerified:false,missingOriginalRuntimeManifest:true,
 reconstruction:'Published code plans and pinned historical Rank 1 source; not the missing original owned runtime. Plan and per-record profile/registry identities match.',
 source:{journal:{bytes:bytes.length,sha256:sha(bytes)},report:{bytes:Buffer.byteLength(original),sha256:sha(Buffer.from(original))}},
 validatedRecords:records.length,replayedPlies:records.reduce((n,row)=>n+row.moves.length,0),uniqueScheduledRecords:latest.size,scheduledGames:plan.schedule.length,
 finalizedGames:result.finalizedGames,scoredGames:result.scoredGames,latestOutcomes:result.latestOutcomes,historicalErrors:result.historicalErrors,
 incompleteTailBytes:records.incompleteTailBytes,reportExactAfterNewlineNormalization:norm(original)===norm(rendered),
 missingScheduledGames:plan.schedule.filter(game=>!latest.has(game.id)),unfinishedRecords:[...latest.values()].filter(row=>!['completed','truncated'].includes(row.status)).map(row=>({id:row.id,groupId:row.groupId,openingId:row.openingId,color:row.aColor,status:row.status,reason:row.reason,plies:row.moves.length})),
 timing:timing(records),groups,historicalComparison:result.historicalComparison,
 validationScope:['Declared schedule and immutable profile/registry identities','Start/final FEN and exact SAN history replay','Seirawan gate events, remaining rights and reserves','Opening prefix, quiet-position diagnostics and first-search record derivation','Terminal outcome/result/reason','Latest-attempt complete same-opening color-pair scoring','Pinned historical Rank 1 comparison on each candidate matching completed pairs']};
 fs.writeFileSync(path.join(output,'audit.json'),JSON.stringify(audit,null,2)+'\n');
 console.log(JSON.stringify({records:audit.validatedRecords,plies:audit.replayedPlies,finalized:audit.finalizedGames,scored:audit.scoredGames,exactReport:audit.reportExactAfterNewlineNormalization,missing:audit.missingScheduledGames.length,outcomes:audit.latestOutcomes},null,2));
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
