'use strict';

// A separate, resumable policy comparison. Native evidence is reused, never
// searched again, and archived verifiers/runs remain byte-identical.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const storage = require('./goal-screen-storage');
const { acquireLock } = require('../balance/storage');
const { renameWithRetrySync } = require('../balance/files');
const baselineAudit = require('../review-material-controls-node-only-001');
const { proveMaterialRecovery, METHOD, POLICY } = require('./material-recovery-proof');
const { replayMaterialRecovery } = require('./material-recovery-replay');
const { classifyVariantRelevance, buildOrdinaryCounterfactual, METHOD: RELEVANCE_METHOD, HISTORY_POLICY } = require('./variant-relevance');
const { createGatedRules } = require('../balance/grant-gating');
const controls = require('../verify-material-controls');
const ROOT = path.resolve(__dirname, '../..'), sha = storage.sha;
const FORMAT = 'levelup-material-recovery-controls-v1';
const INPUT_FORMAT = 'levelup-material-recovery-inputs-v1';
const DEFAULTS = Object.freeze({ proofNodes: 10000, proofMs: 0, minimumGain: 200, settlePlies: 4 });
const plain = value => JSON.parse(JSON.stringify(value));
function cancelled(signal) { if (signal?.aborted) throw Object.assign(new Error('Material recovery paused.'), { name: 'AbortError' }); }
function validateSettings(s) {
  if (!s || Object.keys(s).sort().join(',') !== Object.keys(DEFAULTS).sort().join(',')
    || !Number.isSafeInteger(s.proofNodes) || s.proofNodes < 1 || s.proofNodes > 1000000
    || !Number.isSafeInteger(s.proofMs) || s.proofMs < 0 || s.proofMs > 3600000
    || s.minimumGain !== 200 || s.settlePlies !== 4) throw new Error('Invalid material-recovery settings.');
}
function assertOutput(selected, resume = false) {
  if (typeof selected !== 'string' || !selected) throw new Error('Choose a recovery output directory.');
  const requested = path.resolve(selected); let ancestor = requested;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const out = path.join(fs.realpathSync(ancestor), path.relative(ancestor, requested));
  const inside = (parent, child) => { const r = path.relative(parent, child); return !r || !path.isAbsolute(r) && r !== '..' && !r.startsWith('..' + path.sep); };
  for (const source of ['experiments/puzzles', 'experiments/balance/results']) {
    const root = fs.realpathSync(path.join(ROOT, source));
    if (inside(root, out) || inside(out, root)) throw new Error('Keep recovery output separate from archived inputs.');
  }
  const markers = ['recovery.json', 'controls.json', 'focus.json', 'route.json', 'verification.json', 'wide.json', 'probe.json', 'collection.json', 'campaign.json', 'run.json', 'mining.json', 'generation.json', 'study.json'];
  for (let at = fs.realpathSync(ancestor);; at = path.dirname(at)) {
    if (markers.some(name => fs.existsSync(path.join(at, name))) && !(resume && at === out && fs.existsSync(path.join(at, 'recovery.json')))) throw new Error('Keep recovery output outside every other owned run.');
    if (path.dirname(at) === at) break;
  }
  if (!fs.existsSync(requested)) { if (resume) throw new Error('Recovery output does not exist.'); return out; }
  const directory = fs.lstatSync(requested);
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Error('Use an ordinary recovery output directory.');
  const names = fs.readdirSync(out); if (!resume && names.length) throw new Error('Choose a new/empty recovery output or resume it.');
  for (const name of names) {
    const stat = fs.lstatSync(path.join(out, name));
    if (!/^(?:recovery\.json|inputs\.json|proofs\.jsonl|report\.(?:json|md)|\.material-recovery\.lock(?:\.reclaim)?|interrupted-tail\.[a-f0-9]{64}\.txt|\.(?:recovery\.json|inputs\.json|report\.(?:json|md)|interrupted-tail\.[a-f0-9]{64}\.txt)\.[a-f0-9-]+\.tmp)$/.test(name)
      || !stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error('Foreign or linked recovery output.');
  }
  return out;
}
function atomicOwned(out, name, value) {
  if (!['recovery.json', 'inputs.json'].includes(name)) throw new Error('Unsupported recovery owner filename.');
  const target = path.join(out, name), temp = path.join(out, `.${name}.${randomUUID()}.tmp`); let fd;
  try {
    if (fs.existsSync(target)) throw new Error('A recovery input or owner is immutable.');
    fd = fs.openSync(temp, 'wx', 0o600); fs.writeFileSync(fd, JSON.stringify(value, null, 2) + '\n'); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    renameWithRetrySync(temp, target);
    try { fd = fs.openSync(out, 'r'); fs.fsyncSync(fd); }
    catch (error) { if (!['EINVAL', 'EISDIR', 'EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error; }
  } finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
let defaultInputPromise;
async function loadInputs({ bundle } = {}) {
  if (bundle) {
    if (bundle.format !== INPUT_FORMAT) throw new Error('Unsupported recovery input bundle.');
    const checked = await baselineAudit.validate(bundle.baseline);
    if (bundle.sourceIdentity.baselineOwnerHash !== bundle.baseline.owner.hash) throw new Error('Recovery baseline owner changed.');
    return { loaded: checked.loaded, baseline: bundle.baseline, sourceIdentity: bundle.sourceIdentity };
  }
  return defaultInputPromise ||= (async () => {
    const evidence = baselineAudit.inputs(), checked = await baselineAudit.validate(evidence);
    return { loaded: checked.loaded, baseline: plain({ owner: evidence.owner, report: evidence.report, proofs: evidence.proofs, screens: evidence.screens }),
      sourceIdentity: { source: 'material-controls-node-only-001', manifestSha256LF: evidence.manifestSha256LF, baselineOwnerHash: evidence.owner.hash } };
  })();
}
function implementationReceipt() {
  return { ...controls.fingerprints(), recoveryImplementations: ['scripts/material-recovery.js', 'scripts/puzzles/material-recovery-run.js',
    'scripts/puzzles/material-recovery-proof.js', 'scripts/puzzles/material-recovery-replay.js', 'scripts/review-material-controls-node-only-001.js']
    .map(file => ({ file, sha256LF: sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) })) };
}
function selectCases(cases, only) {
  if (only === undefined) return cases;
  if (!Array.isArray(only) || !only.length || new Set(only).size !== only.length || only.some(id => !cases.some(c => c.id === id))) throw new Error('Choose distinct known recovery case IDs.');
  return cases.filter(c => only.includes(c.id));
}
function plansFor(cases, settings) {
  return cases.flatMap(c => ['full', ...(c.expectedMoves > 1 ? ['restricted'] : []), 'relevance'].map(mode => ({
    id: sha([FORMAT, METHOD, POLICY, c.id, c.fen, c.initialMoves, c.expectedMoves, mode, settings]), caseId: c.id, mode, requestedMoves: c.expectedMoves })));
}
function expectedGoal(c, settings) { return { type: 'material', moves: c.expectedMoves, minimumGain: settings.minimumGain, valuePolicy: 'base-plus-level-v1', settlePlies: settings.settlePlies, settlingPolicy: POLICY }; }
function puzzleFor(c, p, loaded) { return { variant: loaded.profile.variant, initialFen: c.initialFen, initialMoves: c.initialMoves, fen: c.fen, solverColor: c.solverColor, goal: p.goal, solution: p.solution }; }
function validateResult(p, c, mode, rootMove) {
  const restricted = mode === 'restricted';
  if (!p || !['proved', 'unproven', 'ambiguous', 'no-material-win'].includes(p.status) || p.method !== METHOD || p.settlingPolicy !== POLICY
    || p.requestedMoves !== c.expectedMoves || p.candidateOnly !== restricted || p.rootUniquenessAudited !== (p.status === 'proved' && !restricted)
    || p.minimalLengthAudited !== false || !isDeepStrictEqual(p.rootMoves, restricted ? [rootMove] : undefined)
    || p.metrics?.requestedBound !== c.expectedMoves || !isDeepStrictEqual(p.metrics?.boundsEntered, [c.expectedMoves])) throw new Error('Recovery proof differs from its exact goal or root scope.');
}
function validateRelevance(result, c, loaded) {
  if (result.method !== RELEVANCE_METHOD || result.sourceProfileHash !== loaded.profile.hash || result.historyPolicy !== HISTORY_POLICY
    || result.settlingPolicy !== POLICY || !['exclusive', 'ordinary', 'unknown'].includes(result.classification)) throw new Error('Recovery movement comparison identity changed.');
  if (result.proof) {
    validateResult(result.proof, c, 'full');
    if (result.baselineProfileHash !== buildOrdinaryCounterfactual(loaded.profile).hash) throw new Error('Recovery ordinary-movement baseline changed.');
  }
  if (result.classification === 'exclusive' && (result.reason !== 'ordinary-goal-exhaustively-refuted' || result.proof?.status !== 'no-material-win')) throw new Error('Exclusive recovery comparison lacks its negative proof.');
  if (result.classification === 'ordinary' && result.reason === 'ordinary-goal-still-achievable' && !['proved', 'ambiguous'].includes(result.proof?.status)) throw new Error('Ordinary recovery comparison lacks a positive result.');
  if (result.classification === 'ordinary' && !['ordinary-goal-still-achievable', 'no-changed-custom-movement-in-position'].includes(result.reason)) throw new Error('Unsupported ordinary recovery comparison.');
  if (result.classification === 'unknown' && result.proof && result.proof.status !== 'unproven') throw new Error('Unknown recovery comparison carries a conclusive result.');
}
async function replayStage(row, c, settings, loaded, dependencies) {
  if (row.mode === 'relevance' || row.result.status !== 'proved') return false;
  if (!isDeepStrictEqual(row.result.goal, expectedGoal(c, settings)) || row.mode === 'restricted' && row.result.solution?.move !== row.rootMove) throw new Error('Recovery certificate uses another goal or restricted first move.');
  await (dependencies.replay || replayMaterialRecovery)(puzzleFor(c, row.result, loaded), { createGame: loaded.createGame, profile: loaded.profile, expectedGoal: expectedGoal(c, settings) });
  return true;
}
function skipReason(plan, full) {
  if (plan.mode === 'restricted' && full?.result.status === 'proved') return 'full-root-already-proved';
  if (plan.mode === 'restricted' && full?.result.status === 'unproven'
    && ['proof-node-limit', 'proof-time-limit'].includes(full.result.reason)
    && isDeepStrictEqual(full.result.metrics?.rootMovesConsidered, [full.rootMove])) return 'full-cap-before-first-strategy-completed';
  if (plan.mode === 'relevance' && full?.result.status !== 'proved') return 'full-root-not-proved';
  return null;
}
async function run(options = {}, dependencies = {}) {
  const log = options.log || dependencies.log || console.log, signal = options.signal; cancelled(signal);
  const resume = Boolean(options.resume);
  if (resume && (options.only !== undefined || options.proofNodes !== undefined || options.proofMs !== undefined)) throw new Error('Resume retains the original selection and recovery settings.');
  let settings = { ...DEFAULTS, ...(options.proofNodes !== undefined ? { proofNodes: options.proofNodes } : {}), ...(options.proofMs !== undefined ? { proofMs: options.proofMs } : {}) }; validateSettings(settings);
  const out = options.check ? undefined : assertOutput(typeof options.resume === 'string' ? options.resume : options.out, resume);
  let owner, bundle;
  if (resume) {
    owner = JSON.parse(fs.readFileSync(path.join(out, 'recovery.json'))); const { hash, ...body } = owner;
    bundle = JSON.parse(fs.readFileSync(path.join(out, 'inputs.json')));
    if (owner.format !== FORMAT || hash !== sha(body) || owner.identity?.inputsHash !== sha(bundle)) throw new Error('Recovery owner or copied inputs changed.');
  }
  const input = await (dependencies.loadInputs || loadInputs)({ bundle }), { loaded, baseline, sourceIdentity } = input;
  if (!loaded?.cases?.length || !loaded.rules?.createBoard || !loaded.createGame || !baseline?.owner?.hash || !Array.isArray(baseline.screens) || !Array.isArray(baseline.proofs)) throw new Error('Recovery controls need a validated baseline and rule factories.');
  bundle ||= plain({ format: INPUT_FORMAT, sourceIdentity, baseline });
  const cases = selectCases(loaded.cases, resume ? owner.selection : options.only), byCase = new Map(cases.map(c => [c.id, c]));
  const screens = new Map(baseline.screens.map(row => [row.caseId, row]));
  if (cases.some(c => !screens.get(c.id)?.receipt?.search?.lines?.[0]?.pv?.length)) throw new Error('Recovery input lacks a selected native hint.');
  if (options.check) { log(`Validated ${cases.length} material-recovery controls; ${plansFor(cases, settings).length} staged decisions. No new native or proof search.`); return { checked: true, method: METHOD, settlingPolicy: POLICY, cases: cases.map(c => ({ id: c.id, moves: c.expectedMoves })), sourceIdentity }; }
  const identity = plain({ source: loaded.identity, baseline: sourceIdentity, inputsHash: sha(bundle), method: METHOD, settlingPolicy: POLICY,
    cases: cases.map(({ id, expectedMoves, initialFen, initialMoves, fen, solverColor }) => ({ id, expectedMoves, initialFen, initialMoves, fen, solverColor })),
    ...(dependencies.implementationReceipt || implementationReceipt)() });
  if (resume) {
    if (!isDeepStrictEqual(owner.identity, identity)) throw new Error('Recovery source, policy, rules or implementation changed; preserve this output.');
    settings = owner.settings; validateSettings(settings);
  } else { const body = { format: FORMAT, createdAt: new Date().toISOString(), identity, selection: cases.map(c => c.id), settings }; owner = { ...body, hash: sha(body) }; }
  const plans = plansFor(cases, settings), byPlan = new Map(plans.map(p => [p.id, p]));
  if (options.stopAfter !== undefined && (!Number.isSafeInteger(options.stopAfter) || options.stopAfter < 1 || options.stopAfter > plans.length)) throw new Error(`--stop-after must be 1–${plans.length}.`);
  fs.mkdirSync(out, { recursive: true }); const unlock = acquireLock(out, owner.hash, '.material-recovery.lock');
  let rows = [], state = 'proving', ready = false, failure; const fullMap = new Map();
  function validateRow(row, index, remember = true) {
    const plan = byPlan.get(row.id), c = byCase.get(row.caseId), screen = screens.get(row.caseId), full = fullMap.get(row.caseId);
    if (!plan || plans[index]?.id !== plan.id || !c || row.mode !== plan.mode || row.requestedMoves !== c.expectedMoves
      || row.screenHash !== screen?.hash || row.sourceOwnerHash !== baseline.owner.hash || row.rootMove !== screen?.receipt.search.bestmove
      || !isDeepStrictEqual(row.goal, expectedGoal(c, settings)) || !row.result) throw new Error('Recovery stage binding changed.');
    const skipped = skipReason(plan, full);
    if (skipped ? row.result.status !== 'skipped' || row.result.reason !== skipped : row.result.status === 'skipped') throw new Error('Recovery stage skip differs from its prerequisites.');
    if (!skipped) { if (plan.mode === 'relevance') validateRelevance(row.result, c, loaded); else validateResult(row.result, c, plan.mode, row.rootMove); }
    const proved = plan.mode !== 'relevance' && row.result.status === 'proved';
    if (row.strategyCertificateReplayed !== proved || row.fullRootUniquenessAudited !== (plan.mode === 'full' && proved)) throw new Error('Recovery certificate scope changed.');
    if (remember && plan.mode === 'full') fullMap.set(c.id, row);
  }
  function report() {
    const results = cases.map(c => { const full = fullMap.get(c.id), old = baseline.proofs.find(r => r.caseId === c.id && r.mode === 'full'), native = screens.get(c.id).receipt.search;
      return { caseId: c.id, requestedMoves: c.expectedMoves, nativeFirstMove: native.bestmove, baseline: { status: old?.result.status, reason: old?.result.reason, nodes: old?.result.nodes, elapsedMs: old?.result.elapsedMs },
        full: full ? { status: full.result.status, reason: full.result.reason, nodes: full.result.nodes, elapsedMs: full.result.elapsedMs, replayed: full.strategyCertificateReplayed, metrics: full.result.metrics } : null,
        stages: rows.filter(r => r.caseId === c.id).map(({ result, ...row }) => ({ ...row, status: result.classification || result.status, reason: result.reason, nodes: result.nodes ?? result.proof?.nodes, elapsedMs: result.elapsedMs ?? result.proof?.elapsedMs, metrics: result.metrics ?? result.proof?.metrics })) }; });
    const result = { format: FORMAT, ownerHash: owner.hash, method: METHOD, settlingPolicy: POLICY, state, finished: state === 'complete', ...(failure ? { error: failure } : {}), settings, selection: owner.selection,
      reusedNativeQueries: cases.length, newNativeQueries: 0, completedStages: rows.length, scheduledStages: plans.length, results,
      scope: 'Research strategy certificates only; no puzzle pack. Core uniqueness is strict; recovery choice only needs existence. Settlement permits every legal solver recovery and requires defensive captures, promotions, checks, check evasions and immediate terminal defenses; other quiet strategic threats remain outside this bounded model.',
      comparisonScope: 'The new settling policy differs from the baseline. Visits and wall times do not establish an isolated algorithm speedup. Review positive certificates and negative/ambiguity controls before a larger experiment.' };
    storage.atomic(out, 'report.json', result);
    const description = r => !r ? 'pending' : r.status + (r.reason ? ` (${r.reason})` : '');
    storage.atomic(out, 'report.md', `# Material recovery policy comparison\n\nState: ${state}. ${rows.length}/${plans.length} staged decisions. Reused ${cases.length} native MultiPV receipts; no new native searches or games.\n\n| Position | Solver moves | Native first move | Baseline full-root | Recovery full-root | Restricted strategy | Movement comparison |\n| --- | ---: | --- | --- | --- | --- | --- |\n${results.map(r => `| ${r.caseId} | ${r.requestedMoves} | ${r.nativeFirstMove} | ${description(r.baseline)} | ${description(r.full)} | ${r.stages.find(s => s.mode === 'restricted')?.status || 'not scheduled'} | ${r.stages.find(s => s.mode === 'relevance')?.status || 'pending'} |`).join('\n')}\n\n| Position | Stage | Result | Visits | Reported seconds | Certificate replayed |\n| --- | --- | --- | ---: | ---: | --- |\n${rows.map(r => `| ${r.caseId} | ${r.mode} | ${description({ status: r.result.classification || r.result.status, reason: r.result.reason })} | ${r.result.nodes ?? r.result.proof?.nodes ?? ''} | ${((r.result.elapsedMs ?? r.result.proof?.elapsedMs ?? 0) / 1000).toFixed(3)} | ${r.strategyCertificateReplayed ? 'yes' : 'no proved main strategy'} |`).join('\n')}\n\nMethod: ${METHOD}. Policy: ${POLICY}. Each question has ${settings.proofNodes} verifier visits and ${settings.proofMs ? settings.proofMs + ' ms watchdog' : 'no time watchdog'}. Every real recovery consumes one settling ply. Virtual static probes are not actual solver moves. Core uniqueness remains strict; recovery choices need existence, not uniqueness. The core bound is exact and minimum length is not audited.\n\nThe independent recovery validator replays every accepted main strategy with source history, rights, clocks, repetition, material counts and all required defenses. Restricted-first-move certificates do not establish full-root uniqueness. The ordinary-movement comparison records a separate bounded result. Unknowns remain unresolved. No old run or browser validator is changed, and no puzzles.json is exported.\n\n${result.comparisonScope}\n`);
    return result;
  }
  try {
    if (!resume) { atomicOwned(out, 'inputs.json', bundle); atomicOwned(out, 'recovery.json', owner); }
    rows = storage.readJournal(out, 'proofs.jsonl', owner.hash, { repair: true, validateRow }); ready = true;
    for (const row of rows) if (await replayStage(row, byCase.get(row.caseId), settings, loaded, dependencies) !== row.strategyCertificateReplayed) throw new Error('Saved recovery certificate replay changed.');
    const done = new Set(rows.map(row => row.id)); let added = 0;
    for (const plan of plans) {
      if (done.has(plan.id)) continue; cancelled(signal);
      if (options.stopAfter && added >= options.stopAfter) { state = 'paused'; return report(); }
      const c = byCase.get(plan.caseId), screen = screens.get(c.id), rootMove = screen.receipt.search.bestmove, full = fullMap.get(c.id), skipped = skipReason(plan, full), started = Date.now();
      log(`Recovery stage ${rows.length + 1}/${plans.length}: ${c.id}, ${plan.mode}${skipped ? ` (skipped: ${skipped})` : ''}.`);
      const base = { rules: loaded.rules, profile: loaded.profile, initialFen: c.initialFen, initialMoves: c.initialMoves, fen: c.fen, solverColor: c.solverColor,
        moves: c.expectedMoves, minimumGain: settings.minimumGain, settlePlies: settings.settlePlies, nodeLimit: settings.proofNodes, timeLimitMs: settings.proofMs, signal,
        preferredMoves: [rootMove], pv: screen.receipt.search.lines[0].pv.slice(0, 64) };
      let result;
      if (skipped) result = { status: 'skipped', reason: skipped };
      else if (plan.mode === 'relevance') result = { ...await (dependencies.classify || classifyVariantRelevance)({ puzzle: puzzleFor(c, full.result, loaded), profile: loaded.profile,
        rulesFactory: dependencies.rulesFactory || createGatedRules, nodeLimit: settings.proofNodes, timeLimitMs: settings.proofMs, signal,
        proveGoal: opts => (dependencies.prove || proveMaterialRecovery)({ ...opts, moves: opts.maxMoves }) }), settlingPolicy: POLICY };
      else result = await (dependencies.prove || proveMaterialRecovery)({ ...base, ...(plan.mode === 'restricted' ? { rootMoves: [rootMove] } : {}) });
      cancelled(signal);
      const body = { ...plan, goal: expectedGoal(c, settings), sourceOwnerHash: baseline.owner.hash, screenHash: screen.hash, rootMove, result,
        strategyCertificateReplayed: false, fullRootUniquenessAudited: plan.mode === 'full' && result.status === 'proved' };
      const replayStarted = Date.now();
      body.strategyCertificateReplayed = await replayStage(body, c, settings, loaded, dependencies);
      body.certificateReplayMs = Date.now() - replayStarted; body.wallElapsedMs = Date.now() - started;
      validateRow(body, rows.length, false);
      const row = storage.append(out, 'proofs.jsonl', body, { ownerHash: owner.hash }); rows.push(row); if (plan.mode === 'full') fullMap.set(c.id, row); done.add(row.id); added++; report();
      log(`  ${result.classification || result.status}${result.reason ? ': ' + result.reason : ''}${result.elapsedMs !== undefined ? '; ' + (result.elapsedMs / 1000).toFixed(3) + 's / ' + result.nodes + ' visits' : ''}.`);
    }
    state = 'complete'; return report();
  } catch (error) {
    state = signal?.aborted || error.name === 'AbortError' ? 'paused' : 'error'; failure = state === 'error' ? error.message : undefined;
    if (ready) { const result = report(); if (state === 'paused') return result; } throw error;
  } finally { unlock(); }
}
module.exports = { FORMAT, INPUT_FORMAT, DEFAULTS, sha, validateSettings, assertOutput, atomicOwned, loadInputs, implementationReceipt,
  selectCases, plansFor, expectedGoal, validateResult, validateRelevance, replayStage, run };
