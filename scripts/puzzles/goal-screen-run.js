'use strict';

// New owned experiment. The earlier verification/runtime remains byte-for-byte
// unchanged so its journals can still be resumed or imported.
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const old = require('./multipv-verify');
const wide = require('./multipv-wide');
const { validateEvidence } = require('./multipv-evidence');
const { createGoalScreener, validateGoalSearch } = require('./goal-screen-engine');
const { nativeParity } = require('./native-parity');
const { routeScreen } = require('./goal-screen-policy');
const { loadBaseline } = require('./goal-screen-baseline');
const storage = require('./goal-screen-storage');
const { proveMateLine } = require('./mate-proof-line');
const { proveMaterial } = require('./material-proof');
const { acquireLock } = require('../balance/storage');
const { pieceMap, pocketLetters } = require('../../src/profile-fen');
const model = require('../../src/puzzle-tactics-data');
const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-goal-screen-verification-v1';
const DEFAULTS = Object.freeze({ screenNodes: 160000, proofStages: [25000,100000,250000], proofMs: 0,
  maxMoves: 3, minimumGain: 200, auditPercent: 5, auditNodes: 25000, rescueShare: 20, goals: ['mate','material','rescue'] });
const FILES = [...new Set([...old.FILES, 'scripts/puzzle-multipv-route.js', 'scripts/puzzles/goal-screen-run.js',
  'scripts/puzzles/goal-screen-engine.js', 'scripts/puzzles/goal-screen-policy.js',
  'scripts/puzzles/goal-screen-baseline.js', 'scripts/puzzles/goal-screen-storage.js'])];
const sha = old.sha;
const snapshot = value => JSON.parse(JSON.stringify(value));
const abort = () => Object.assign(new Error('Goal-specific verification cancelled.'), { name: 'AbortError' });
const cancelled = signal => { if (signal?.aborted) throw abort(); };
function validateSettings(s) {
  const integer = (key, lo, hi) => Number.isSafeInteger(s[key]) && s[key] >= lo && s[key] <= hi;
  if (!s || Object.keys(s).sort().join(',') !== Object.keys(DEFAULTS).sort().join(',')
    || !integer('screenNodes',1000,1000000) || !integer('proofMs',0,3600000) || !integer('maxMoves',1,3)
    || !integer('minimumGain',1,10000) || !integer('auditPercent',0,25) || !integer('auditNodes',1,1000000)
    || !integer('rescueShare',0,50) || !Array.isArray(s.proofStages) || !s.proofStages.length || s.proofStages.length > 4
    || s.proofStages.some((n,i) => !Number.isSafeInteger(n) || n < 1 || n > 1000000 || i > 0 && n <= s.proofStages[i-1])
    || !Array.isArray(s.goals) || !s.goals.length || new Set(s.goals).size !== s.goals.length
    || s.goals.some(goal => !DEFAULTS.goals.includes(goal))) throw new Error('Invalid goal-specific screen settings; see --help.');
}
async function loadSource(directory) {
  const source = old.loadProbe(directory), evidence = source.wideInput
    ? await wide.validateWideEvidence(source.owner, source.report) : await validateEvidence(source.owner, source.report);
  if (source.receipt.some(row => row.file === 'positions.jsonl')) {
    const rows = source.wideInput ? wide.journal(source.root,source.owner,evidence.positions,false)
      : require('./multipv-probe').journal(source.root,source.owner,false);
    const order = rows => [...rows].sort((a,b) => a.hash.localeCompare(b.hash));
    if (!isDeepStrictEqual(order(rows),order(evidence.rows))) throw new Error('Source report and original result journal disagree.');
  }
  source.verify(); return { ...source, evidence, items: old.nominations(evidence) };
}
function hasVariant(item) {
  const custom = new Set(item.profile.registry.allocations.map(row => row.letter));
  return [...pieceMap(item.fen).values(),...pocketLetters(item.fen)].some(letter => custom.has(letter.toLowerCase()));
}
function compatible(puzzle, settings) {
  return settings.goals.includes(puzzle.goal.type) && puzzle.goal.moves <= settings.maxMoves
    && (puzzle.goal.type !== 'material' || puzzle.goal.minimumGain >= settings.minimumGain);
}
function auditChoice(item, decision, settings, reused = new Set()) {
  const skipped = ['mate','material'].filter(goal => settings.goals.includes(goal) && !reused.has(goal)
    && !decision.routes.some(route => route.goal === goal));
  if (!skipped.length || !settings.auditPercent) return null;
  const key = sha(['goal-screen-audit-v1',item.profile.hash,item.position.initialFen,item.initialMoves]);
  if (parseInt(key.slice(0,8),16) / 0x100000000 * 100 >= settings.auditPercent) return null;
  const goal = skipped[parseInt(key.slice(8,16),16) % skipped.length];
  return { goal, lane: 'audit', reason: 'predetermined-hash-sample-of-unrouted-goal', proofNodes: settings.auditNodes,
    sampleKey: key, scope: 'An unresolved audit does not show that screening was correct.' };
}
function validateScreen(row,item,settings,engineSha256,decide=routeScreen,reused=new Set(row.reusedGoals)) {
  if (row.itemHash!==sha([item.id,item.fen,item.initialMoves,item.profile.hash]) || row.gameId!==item.position.gameId) throw new Error('Saved screen position changed.');
  if (!isDeepStrictEqual(row.reusedGoals,[...reused].sort())) throw new Error('Saved screen baseline goals changed.');
  if (!row.receipt) {
    const expected=!hasVariant(item) ? {routes:[],decisions:[],reason:'no-variant-pieces-remain'}
      : settings.goals.every(goal => reused.has(goal)) ? {routes:[],decisions:[],reason:'all-requested-goals-already-verified'} : null;
    if (!expected || !isDeepStrictEqual(row.decision,expected) || row.audit!==null) throw new Error('A variant-present nomination lacks its fresh screen.');
    return;
  }
  const receipt=row.receipt,{descriptor,legalMoves}=validateGoalSearch(receipt.search,item,settings.screenNodes);
  const parity=nativeParity({nativeMoves:receipt.nativeParity?.nativeMoves,archivedMoves:legalMoves,fen:item.fen,profileHash:item.profile.hash});
  if (receipt.engineSha256!==engineSha256 || !isDeepStrictEqual(receipt.position,descriptor.position)
    || !parity.equal || !isDeepStrictEqual(parity,receipt.nativeParity)
    || receipt.cache?.key!==descriptor.cacheKey || typeof receipt.cache.hit!=='boolean'
    || !isDeepStrictEqual(receipt.settings,{nodes:settings.screenNodes,multipv:2,skill:20,threads:1,hashMb:32,timeoutMs:60000})
    || !isDeepStrictEqual(row.decision,snapshot(decide({item,search:receipt.search,settings})))
    || !isDeepStrictEqual(row.audit,auditChoice(item,row.decision,settings,reused))) throw new Error('Saved fresh screen or routing policy disagrees with its transcript.');
}
function plannedTasks(screen,settings,reused) {
  const tasks=screen.decision.routes.filter(route => settings.goals.includes(route.goal) && !reused.has(route.goal)).map(route => ({...route,lane:'routed'}));
  if (screen.audit) tasks.push(screen.audit);
  return tasks;
}
function taskOptions(task,screen,settings) {
  return {minMoves:1,maxMoves:task.goal==='mate' ? Math.min(settings.maxMoves,task.screenMoves || settings.maxMoves) : settings.maxMoves,
    ...(task.goal==='material' ? {minimumGain:settings.minimumGain,settlePlies:4} : {}),
    timeLimitMs:settings.proofMs || Number.MAX_SAFE_INTEGER,
    preferredMoves:task.preferredMoves || screen.receipt?.search.lines[0]?.pv.slice(0,1) || [],
    pv:task.pv || screen.receipt?.search.lines[0]?.pv.slice(0,32) || []};
}
function validateResult(row,item,screen,settings,reused) {
  const expected=plannedTasks(screen,settings,reused);
  if (row.gameId!==item.position.gameId || !isDeepStrictEqual(row.reusedGoals,[...reused].sort()) || row.tasks.length!==expected.length) throw new Error('Saved result goal plan changed.');
  for (let i=0;i<expected.length;i++) {
    const task=row.tasks[i],plan=expected[i];
    if (task.goal!==plan.goal || task.lane!==plan.lane || task.reason!==plan.reason || !Array.isArray(task.result?.puzzles)
      || task.result.id!==item.id || task.result.positionId!==item.position.id || task.result.gameId!==item.position.gameId
      || !isDeepStrictEqual(task.result.nomination,item.row.nomination)) throw new Error('Saved proof result is not bound to its planned goal.');
    for (const puzzle of task.result.puzzles) {
      const p=puzzle.provenance;
      if (puzzle.variant!==item.profile.variant || puzzle.fen!==item.fen || puzzle.initialFen!==item.position.initialFen
        || !isDeepStrictEqual(puzzle.initialMoves,item.initialMoves) || puzzle.solverColor!==item.solverColor
        || puzzle.goal.type!==task.goal || !compatible(puzzle,settings) || p?.gameId!==item.position.gameId
        || p.sourceProfileHash!==item.profile.hash || p.continuation?.sourceResultHash!==item.row.hash
        || p.continuation?.move!==item.row.nomination.move || p.continuation?.rank!==(item.rank || 2)) throw new Error('Saved puzzle differs from its exact nominated root or goal.');
    }
  }
  if (!isDeepStrictEqual(row.puzzles,row.tasks.flatMap(task => task.result.puzzles))) throw new Error('Saved result bank differs from its proof results.');
}
function questionKey(item, goal, lane, options, screenHash) {
  return sha([item.id,item.profile.hash,item.position.initialFen,item.initialMoves,item.fen,goal,lane,
    options.minMoves,options.maxMoves,options.minimumGain ?? null,options.settlePlies ?? null,
    options.timeLimitMs,options.preferredMoves,options.pv,screenHash]);
}
async function stagedProof({ item, goal, lane, options, screenHash, budgets, stageRows, save, prove, signal }) {
  const questionHash = questionKey(item,goal,lane,options,screenHash), attempts = [];
  let last;
  for (const budget of budgets) {
    cancelled(signal);
    const id = sha([item.id,goal,lane,budget,questionHash]), cached = stageRows.get(id);
    let row = cached;
    if (!row) {
      const proof = await prove({ ...options, nodeLimit: budget });
      cancelled(signal);
      row = save({ id,itemId:item.id,goal,lane,budget,questionHash,screenHash,proof });
      stageRows.set(id,row);
    } else if (row.questionHash !== questionHash || row.screenHash !== screenHash || row.budget !== budget) throw new Error('Saved proof stage differs from its exact question.');
    last = row.proof;
    attempts.push({ budget, nodes:last.nodes || 0, elapsedMs:last.elapsedMs || 0,
      status:last.status, reason:last.reason, reused:Boolean(cached) });
    // More visits do not resolve an unchanged material-settling horizon or a
    // time watchdog. Ambiguity and completed bounded negatives are final.
    if (last.status !== 'unproven' || last.reason !== 'proof-node-limit') break;
  }
  return { ...last, nodes:attempts.reduce((n,a) => n+a.nodes,0), elapsedMs:attempts.reduce((n,a) => n+a.elapsedMs,0),
    staging:{ attempts, finalAttemptNodes:last.nodes || 0, finalAttemptElapsedMs:last.elapsedMs || 0,
      note:'Every higher-budget search restarts. Nodes/time sum all attempts; ordinary-goal comparison is recorded separately.' } };
}
function proofSummary(stages, attempts) {
  const cells = ['mate','material'].map(goal => {
    const selected = stages.filter(row => row.goal === goal), tasks = attempts.flatMap(row => row.tasks || []).filter(task => task.goal === goal);
    return { goal, stages:selected.length, nodes:selected.reduce((n,row) => n+(row.proof.nodes || 0),0),
      elapsedMs:selected.reduce((n,row) => n+(row.proof.elapsedMs || 0),0),
      nodeLimits:selected.filter(row => row.proof.reason === 'proof-node-limit').length,
      tasks:tasks.length, audits:tasks.filter(task => task.lane === 'audit').length,
      auditDiscoveries:tasks.filter(task => task.lane === 'audit' && task.result.puzzles.length).length,
      auditUnresolved:tasks.filter(task => task.lane === 'audit' && task.result.proofs.some(p => p.proof?.status === 'unproven')).length };
  });
  const proofs = attempts.flatMap(row => row.tasks || []).flatMap(task => task.result.proofs || []);
  return { cells, mainNodes:cells.reduce((sum,row) => sum+row.nodes,0), mainElapsedMs:cells.reduce((sum,row) => sum+row.elapsedMs,0),
    rescueNodes:proofs.filter(row => row.goal === 'rescue').reduce((n,row) => n+(row.nodes || 0),0),
    recordedRelevanceNodes:proofs.reduce((n,row) => n+(row.relevance?.proof?.nodes || 0),0),
    recordedRelevanceElapsedMs:proofs.reduce((n,row) => n+(row.relevance?.proof?.elapsedMs || 0),0),
    costScope:'Main stages include interrupted-nomination completed stages. Time is reported wall time, not CPU time. Rescue counterfactual cost is not fully instrumented by the preserved verifier.' };
}
function receiptImplementations() {
  const moduleFile = require.resolve('ffish-es6');
  return { implementations:FILES.map(file => ({ file,sha256LF:sha(fs.readFileSync(path.join(ROOT,file),'utf8').replace(/\r\n/g,'\n')) })),
    rulesBinaries:[moduleFile,path.join(path.dirname(moduleFile),'ffish.wasm')].map(file => ({ file:path.relative(ROOT,file).split(path.sep).join('/'),sha256:sha(fs.readFileSync(file)) })) };
}
async function run({ probe:directory,baseline:baselineDirectory,out,resume=false,check=false,screenOnly=false,
  settings=DEFAULTS,enginePath,stopAfter,signal,log=console.log }={}, dependencies={}) {
  validateSettings(settings);
  const source = await (dependencies.loadSource || loadSource)(directory), { items,evidence } = source;
  const native = require('../../dist/rules-node.cjs');
  const createGame = dependencies.createGame || (async (fen,variant) => { await native.initVariantRules(variant); return new native.VariantGame(fen,variant); });
  const baseline = baselineDirectory ? await (dependencies.loadBaseline || loadBaseline)(baselineDirectory,{ source,items,createGame,signal }) : null;
  const verifyInputs = () => { source.verify(); baseline?.verifyUnchanged(); };
  if (check) { verifyInputs(); log(`Validated ${items.length} nominations; ${baseline?.puzzles.length || 0} prior verified bank entries. No new analysis, proofs or output.`);
    return { scheduled:items.length,baselinePuzzles:baseline?.puzzles.length || 0,verification:evidence.verification }; }
  out = storage.assertOutput([source.root,...(baseline ? [baseline.root] : [])],out,resume);
  const engineSha256 = sha(fs.readFileSync(enginePath));
  const identity = { sourceHash:source.owner.hash,sourceFiles:source.receipt,nominations:items.map(item => item.id),
    baseline:baseline ? { hash:baseline.owner.hash,files:baseline.receipt } : null,engineSha256,...receiptImplementations() };
  let owner;
  if (resume) {
    owner = JSON.parse(fs.readFileSync(path.join(out,'route.json'),'utf8'));
    const { hash,...body } = owner;
    if (owner.format !== FORMAT || sha(body) !== hash || !isDeepStrictEqual(owner.identity,identity)) throw new Error('Routing inputs, engine or implementation changed; preserve this run and use separate output.');
    settings = owner.settings; validateSettings(settings);
  } else { const body={ format:FORMAT,createdAt:new Date().toISOString(),identity,settings }; owner={ ...body,hash:sha(body) }; }
  fs.mkdirSync(out,{ recursive:true }); const unlock=acquireLock(out,owner.hash,'.goal-screen.lock');
  let screener, screens=[],stages=[],attempts=[],loaded=false,state='screening',failure;
  const byId=new Map(items.map(item => [item.id,item])), stageRows=new Map(), screenRows=new Map();
  const profiles=Object.fromEntries([...evidence.profilesByHash.values()].map(profile => [profile.variant,model.getProfileSnapshot(profile.variant)]));
  const imported=(baseline?.puzzles || []).filter(puzzle => compatible(puzzle,settings));
  function reusedGoals(item) { return new Set((baseline?.acceptedPuzzles.get(item.id) || []).filter(puzzle => compatible(puzzle,settings)).map(puzzle => puzzle.goal.type)); }
  function exportResults() {
    verifyInputs();
    const packs=old.choosePacks([...imported,...attempts.flatMap(row => row.puzzles)],profiles,settings.rescueShare);
    model.validatePuzzlePack(packs.mixed); model.validatePuzzlePack(packs.defensive);
    const costs=proofSummary(stages,attempts), uniqueScreens=screens.filter(row => row.receipt && !row.receipt.cache.hit);
    const decisions=Object.fromEntries(settings.goals.map(goal => {
      const outcomes=screens.flatMap(row => row.decision.decisions).filter(row => row.goal===goal && row.status!=='route');
      const reasons={};for (const row of outcomes) reasons[row.reason]=(reasons[row.reason] || 0)+1;
      return [goal,{routed:screens.filter(row => !row.reusedGoals.includes(goal) && row.decision.routes.some(route => route.goal===goal)).length,
        alreadyVerified:screens.filter(row => row.reusedGoals.includes(goal)).length,audits:screens.filter(row => row.audit?.goal===goal).length,
        unroutedReasons:reasons}];
    }));
    const report={ format:FORMAT,ownerHash:owner.hash,state,finished:state==='complete',...(failure ? {error:failure} : {}),
      settings,scheduledNominations:items.length,screened:screens.length,completedNominations:attempts.length,
      baselineBankEntries:imported.length,baselineEntriesOutsideGoalSettings:(baseline?.puzzles.length || 0)-imported.length,
      attackingPuzzles:packs.attackCount,defensivePuzzles:packs.defenseCount,mixedDefenseCount:packs.mixedDefenseCount,
      newBankEntries:attempts.reduce((n,row) => n+row.puzzles.length,0),
      completedTaskWallMs:attempts.flatMap(row => row.tasks).reduce((n,task) => n+(task.wallElapsedMs || 0),0),
      nativeSearches:uniqueScreens.length,cachedScreens:screens.filter(row => row.receipt?.cache.hit).length,
      nativeSearchMs:uniqueScreens.reduce((n,row) => n+(row.receipt.search.elapsedMs || 0),0),decisions,costs,
      scope:'Routing is a heuristic, not a proof or an absence claim. Audit node limits remain unknown. Proof budgets are visits, separate from native search nodes.',
      sourceVerification:evidence.verification,
      screens:screens.map(row => ({ id:row.id,gameId:row.gameId,decision:row.decision,audit:row.audit,
        search:row.receipt ? {depth:row.receipt.search.depth,bestmove:row.receipt.search.bestmove,lines:row.receipt.search.lines} : null })),
      results:attempts.map(({puzzles,...row}) => ({...row,acceptedIds:puzzles.map(puzzle => puzzle.id)})) };
    storage.atomic(out,'puzzles.json',packs.mixed); storage.atomic(out,'defensive-puzzles.json',packs.defensive); storage.atomic(out,'report.json',report);
    const reasons=Object.entries(decisions).flatMap(([goal,data]) => Object.entries(data.unroutedReasons).map(([reason,count]) => `| ${goal} | ${reason.replace(/-/g,' ')} | ${count} |`));
    const outcomes=task => task.result.proofs.map(row => row.proof ? `${row.proof.status}${row.proof.reason ? ' ('+row.proof.reason+')' : ''}` : row.status);
    const rows=attempts.map(row => `| ${row.gameId}, rank ${byId.get(row.id).rank} | ${row.tasks.map(task => `${task.goal}${task.lane==='audit' ? ' audit' : ''}: ${[...new Set(outcomes(task))].join(', ')}`).join('; ') || 'No new goal proof'} | ${row.puzzles.length} |`);
    storage.atomic(out,'report.md',`# Goal-specific puzzle verification\n\nState: ${state}. ${screens.length}/${items.length} nominations screened; ${attempts.length}/${items.length} proof decisions completed.\n\n${packs.attackCount} attacking and ${packs.defenseCount} defensive puzzles; ${imported.length} prior verified bank entries imported. Import puzzles.json for the mixed pack or defensive-puzzles.json for defensive review.\n\n${uniqueScreens.length} fresh native searches (${(report.nativeSearchMs/1000).toFixed(1)} reported seconds). All raw frames and full histories are in screens.jsonl.\n\n| Goal | Routed screens | Audit samples | Proof stages | Main visits | Reported proof seconds | Node limits |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n${costs.cells.map(row => `| ${row.goal} | ${decisions[row.goal]?.routed || 0} | ${decisions[row.goal]?.audits || 0} | ${row.stages} | ${row.nodes} | ${(row.elapsedMs/1000).toFixed(1)} | ${row.nodeLimits} |`).join('\n')}\n\n| Unrouted goal | Screening reason | Count |\n| --- | --- | ---: |\n${reasons.join('\n')}\n\n| Source nomination | Proof outcomes | New bank entries |\n| --- | --- | ---: |\n${rows.join('\n')}\n\nStages restart and their costs add. Only routed main proofs with a node-limit result escalate; audit proofs have one fixed budget. Material settling-horizon unknowns do not retry. Ordinary-goal comparison has a separate maximum-stage budget and is recorded separately when available.\n\nSkipped/deprioritized positions remain unproved. Audit unknowns cannot establish a false-negative rate. Material screening follows a legal PV and recapture window; only the unchanged bounded verifier can certify a tactic. Rescue proves immediate capture avoidance for one piece, not permanent safety or net material preservation.\n\n${costs.costScope}\n`);
    return report;
  }
  try {
    if (!resume) storage.atomic(out,'route.json',owner);
    const validateItem=row => { if (!byId.has(row.id)) throw new Error('Unknown owned nomination.'); };
    screens=storage.readJournal(out,'screens.jsonl',owner.hash,{repair:true,validateRow:row => {
      validateItem(row); const item=byId.get(row.id);
      validateScreen(row,item,settings,engineSha256,dependencies.routeScreen || routeScreen,reusedGoals(item));
    }});
    for (const row of screens) screenRows.set(row.id,row);
    stages=storage.readJournal(out,'proofs.jsonl',owner.hash,{repair:true,validateRow:row => {
      if (!byId.has(row.itemId) || !['mate','material'].includes(row.goal) || !['routed','audit'].includes(row.lane)
        || !Number.isSafeInteger(row.budget) || row.id!==sha([row.itemId,row.goal,row.lane,row.budget,row.questionHash])
        || row.screenHash!==screenRows.get(row.itemId)?.hash) throw new Error('Saved proof stage is not bound to a known screen.');
      const item=byId.get(row.itemId),screen=screenRows.get(row.itemId),task=plannedTasks(screen,settings,reusedGoals(item)).find(task => task.goal===row.goal && task.lane===row.lane);
      if (!task || !(row.lane==='audit' ? [settings.auditNodes] : settings.proofStages).includes(row.budget)
        || row.questionHash!==questionKey(item,row.goal,row.lane,taskOptions(task,screen,settings),screen.hash)
        || !row.proof || typeof row.proof.status!=='string') throw new Error('Saved stage differs from its bounded planned question.');
    }});
    for (const row of stages) stageRows.set(row.id,row);
    attempts=storage.readJournal(out,'attempts.jsonl',owner.hash,{repair:true,validateRow:row => {
      validateItem(row); if (row.screenHash!==screenRows.get(row.id)?.hash || !Array.isArray(row.tasks) || !Array.isArray(row.puzzles)) throw new Error('Saved result is not bound to its screen.');
      validateResult(row,byId.get(row.id),screenRows.get(row.id),settings,reusedGoals(byId.get(row.id)));
    }});
    loaded=true;
    for (const row of attempts) for (const puzzle of row.puzzles) { model.validatePlayedLine(puzzle); await model.replayPuzzle(puzzle,{createGame}); }
    const save=(name,body) => { verifyInputs(); return storage.append(out,name,body,{ownerHash:owner.hash}); };
    for (const item of items) {
      cancelled(signal); if (screenRows.has(item.id)) continue;
      const reused=reusedGoals(item); let receipt=null,decision;
      if (!hasVariant(item)) decision={routes:[],decisions:[],reason:'no-variant-pieces-remain'};
      else if (settings.goals.every(goal => reused.has(goal))) decision={routes:[],decisions:[],reason:'all-requested-goals-already-verified'};
      else {
        screener ||= (dependencies.createScreener || createGoalScreener)({enginePath,nodes:settings.screenNodes,signal,log});
        log(`Fresh screen ${screens.length+1}/${items.length}: ${item.position.gameId}, rank ${item.rank} alternative ${item.row.nomination.move}.`);
        receipt=await screener.screen(item); decision=(dependencies.routeScreen || routeScreen)({item,search:receipt.search,settings});
      }
      const audit=receipt ? auditChoice(item,decision,settings,reused) : null;
      const row=save('screens.jsonl',{id:item.id,itemHash:sha([item.id,item.fen,item.initialMoves,item.profile.hash]),gameId:item.position.gameId,
        receipt,decision,audit,reusedGoals:[...reused].sort()});
      screens.push(row);screenRows.set(row.id,row);exportResults();
    }
    // Native analysis is finished. Release its process/hash before the WASM
    // proof phase, rather than retaining an idle engine on the laptop.
    await screener?.close();screener=undefined;
    if (screenOnly) {state='screens-ready';return exportResults();}
    state='proving'; const done=new Set(attempts.map(row => row.id)); let added=0;
    for (const item of items) {
      if (done.has(item.id)) continue;
      cancelled(signal); if (stopAfter && added>=stopAfter) {state='paused';return exportResults();}
      const screen=screenRows.get(item.id),reused=reusedGoals(item),tasks=[];
      const routedTasks=plannedTasks(screen,settings,reused);
      for (const task of routedTasks) {
        cancelled(signal);
        log(`Proof ${attempts.length+1}/${items.length}: ${item.position.gameId}, ${task.goal} (${task.lane}).`);
        const budgets=task.lane==='audit' ? [settings.auditNodes] : settings.proofStages;
        const goalSettings={goals:[task.goal],maxMoves:task.goal==='mate' ? Math.min(settings.maxMoves,task.screenMoves || settings.maxMoves) : settings.maxMoves,
          proofNodes:budgets.at(-1),proofMs:settings.proofMs,minimumGain:settings.minimumGain,rescueShare:settings.rescueShare};
        const wrapper=goal => options => stagedProof({item,goal,lane:task.lane,
          options:{...options,...taskOptions(task,screen,settings)},
          screenHash:screen.hash,budgets,stageRows,signal,
          save:body => { const row=save('proofs.jsonl',body); stages.push(row); return row; },
          prove:goal==='mate' ? dependencies.mateProof || proveMateLine : dependencies.materialProof || proveMaterial });
        const started=Date.now(),result=await (dependencies.processNomination || old.processNomination)(item,goalSettings,
          {signal,createGame,mateProof:wrapper('mate'),materialProof:wrapper('material')});
        tasks.push({goal:task.goal,lane:task.lane,reason:task.reason,wallElapsedMs:Date.now()-started,result});
      }
      const row=save('attempts.jsonl',{id:item.id,screenHash:screen.hash,gameId:item.position.gameId,
        tasks,reusedGoals:[...reused].sort(),puzzles:tasks.flatMap(task => task.result.puzzles)});
      attempts.push(row);done.add(row.id);added++;exportResults();
      log(`Finished ${attempts.length}/${items.length}: ${row.puzzles.length} verified bank entries; ${routedTasks.length} goal checks.`);
    }
    state='complete';return exportResults();
  } catch (error) {
    state=signal?.aborted || error.name==='AbortError' ? 'paused' : 'error';failure=state==='error' ? error.message : undefined;
    if (loaded) { const report=exportResults(); if (state==='paused') return report; }
    throw error;
  } finally { try {await screener?.close();} finally {unlock();} }
}
module.exports={FORMAT,DEFAULTS,FILES,sha,validateSettings,loadSource,hasVariant,compatible,auditChoice,questionKey,
  validateScreen,stagedProof,proofSummary,receiptImplementations,run};
