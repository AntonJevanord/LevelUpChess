'use strict';

// Laptop experiment only. Never changes archived controls or frozen verifiers.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const storage = require('./goal-screen-storage');
const { acquireLock } = require('../balance/storage');
const { renameWithRetrySync } = require('../balance/files');
const { MultiPVEngine, selectCoherentDepth, exactCentipawnGap } = require('./multipv-uci');
const { itemDescriptor, replayRoot, assertPriors } = require('./goal-screen-engine');
const { nativeParity, assertCompatibleEngineHash } = require('./native-parity');
const { proveMaterialBound, METHOD } = require('./material-bound-probe');
const { proveMaterial } = require('./material-proof');
const { classifyVariantRelevance, buildOrdinaryCounterfactual, METHOD: RELEVANCE_METHOD, HISTORY_POLICY } = require('./variant-relevance');
const { createGatedRules } = require('../balance/grant-gating');
const controls = require('../verify-material-controls');
const model = require('../../src/puzzle-data');
const ROOT = path.resolve(__dirname, '../..'), sha = storage.sha;
const FORMAT = 'levelup-material-controls-laptop-v1';
const DEFAULTS = Object.freeze({ nodes: 1000000, proofNodes: 10000, proofMs: 60000, threads: 1, minimumGain: 200, settlePlies: 4 });
const NUMBER_FLAGS = { nodes: 'nodes', 'proof-nodes': 'proofNodes', 'proof-ms': 'proofMs', threads: 'threads' };
const plain = value => JSON.parse(JSON.stringify(value));
function cancelled(signal) { if (signal?.aborted) throw Object.assign(new Error('Material controls paused.'), { name: 'AbortError' }); }
function validateSettings(s) {
  if (!s || Object.keys(s).sort().join(',') !== Object.keys(DEFAULTS).sort().join(',')
    || !Number.isSafeInteger(s.nodes) || s.nodes < 1000 || s.nodes > 10000000
    || !Number.isSafeInteger(s.proofNodes) || s.proofNodes < 1 || s.proofNodes > 1000000
    || !Number.isSafeInteger(s.proofMs) || s.proofMs < 0 || s.proofMs > 3600000
    || !Number.isSafeInteger(s.threads) || s.threads < 1 || s.threads > 64
    || s.minimumGain !== 200 || s.settlePlies !== 4) throw new Error('Invalid seven-position settings; see --help.');
}
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const out = {}, seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i]?.startsWith('--') ? args[i].slice(2) : '';
    if (!['out', 'resume', 'check', 'analysis-only', 'stop-after', 'engine', ...Object.keys(NUMBER_FLAGS)].includes(key) || seen.has(key)) throw new Error('Unknown or repeated material-controls option.');
    seen.add(key);
    if (key === 'check' || key === 'analysis-only') { out[key === 'check' ? 'check' : 'analysisOnly'] = true; continue; }
    const value = args[++i]; if (!value || value.startsWith('--')) throw new Error(`--${key} needs a value.`);
    if (NUMBER_FLAGS[key] || key === 'stop-after') {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Invalid --${key}.`);
      out[NUMBER_FLAGS[key] || 'stopAfter'] = Number(value);
    } else out[key] = path.resolve(value);
  }
  if ([out.out, out.resume, out.check].filter(Boolean).length !== 1) throw new Error('Choose exactly one of --out, --resume or --check.');
  if (out.resume && Object.values(NUMBER_FLAGS).some(key => Object.hasOwn(out, key))) throw new Error('Resume retains the original settings.');
  if (out.check && (out.engine || out.analysisOnly || out.stopAfter !== undefined || Object.values(NUMBER_FLAGS).some(key => Object.hasOwn(out, key)))) throw new Error('--check validates inputs only; omit runtime options.');
  if (out.stopAfter !== undefined && (!Number.isSafeInteger(out.stopAfter) || out.stopAfter < 1 || out.stopAfter > 19)) throw new Error('--stop-after must be 1–19.');
  validateSettings({ ...DEFAULTS, ...Object.fromEntries(Object.values(NUMBER_FLAGS).filter(key => Object.hasOwn(out, key)).map(key => [key, out[key]])) });
  return out;
}
function assertOutput(selected, resume = false) {
  if (typeof selected !== 'string' || !selected) throw new Error('Choose a material-controls output directory.');
  const out = path.resolve(selected); let at = out;
  while (!fs.existsSync(at)) at = path.dirname(at);
  const canonical = path.join(fs.realpathSync(at), path.relative(at, out));
  for (const source of ['experiments/puzzles', 'experiments/balance/results']) {
    const base = fs.realpathSync(path.join(ROOT, source)), relative = path.relative(base, canonical), reverse = path.relative(canonical, base);
    const inside = value => !value || !path.isAbsolute(value) && value !== '..' && !value.startsWith('..' + path.sep);
    if (inside(relative) || inside(reverse)) throw new Error('Keep material-controls output separate from archived inputs.');
  }
  const markers = ['controls.json', 'focus.json', 'route.json', 'verification.json', 'wide.json', 'probe.json', 'collection.json', 'campaign.json', 'run.json', 'mining.json', 'generation.json', 'study.json'];
  for (let parent = fs.realpathSync(at);; parent = path.dirname(parent)) {
    if (markers.some(name => fs.existsSync(path.join(parent, name))) && !(resume && parent === canonical && fs.existsSync(path.join(parent, 'controls.json')))) throw new Error('Keep output outside every other owned experiment.');
    if (path.dirname(parent) === parent) break;
  }
  if (!fs.existsSync(out)) { if (resume) throw new Error('Material-controls output does not exist.'); return canonical; }
  if (!fs.lstatSync(out).isDirectory() || fs.lstatSync(out).isSymbolicLink()) throw new Error('Use an ordinary material-controls output directory.');
  const names = fs.readdirSync(out); if (!resume && names.length) throw new Error('Use a new/empty output directory or --resume.');
  for (const name of names) {
    const stat = fs.lstatSync(path.join(out, name));
    if (!/^(?:controls\.json|screens\.jsonl|proofs\.jsonl|report\.(?:json|md)|\.material-controls\.lock(?:\.reclaim)?|interrupted-tail\.[a-f0-9]{64}\.txt|\.(?:controls\.json|report\.(?:json|md)|interrupted-tail\.[a-f0-9]{64}\.txt)\.[a-f0-9-]+\.tmp)$/.test(name)
      || !stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error('Foreign or linked material-controls output.');
  }
  return canonical;
}
function implementationReceipt() {
  return { ...controls.fingerprints(), laptopImplementations: ['scripts/material-controls.js', 'scripts/puzzles/material-controls-run.js']
    .map(file => ({ file, sha256LF: sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) })) };
}
function plansFor(cases, settings) {
  return cases.flatMap(c => ['full', ...(c.id === 'archived-positive' ? ['legacy'] : []), ...(c.expectedMoves > 1 ? ['restricted'] : []), 'relevance']
    .map(mode => ({ id: sha([FORMAT, c.id, c.fen, c.initialMoves, c.expectedMoves, mode, settings]), caseId: c.id, mode, requestedMoves: c.expectedMoves })));
}
function itemFor(c, loaded) { return { id: c.id, position: { initialFen: c.initialFen }, initialMoves: c.initialMoves, fen: c.fen, solverColor: c.solverColor, rules: loaded.rules, profile: loaded.profile }; }
function nativeSettings(settings) { return { nodes: settings.nodes, multipv: 3, skill: 20, threads: settings.threads, hashMb: 32, timeoutMs: 60000 }; }
function validateScreen(row, c, loaded, settings, engineSha256) {
  const descriptor = itemDescriptor(itemFor(c, loaded)), legal = replayRoot(descriptor), r = row.receipt;
  if (row.id !== c.id || row.caseId !== c.id || !r || r.engineSha256 !== engineSha256 || !isDeepStrictEqual(r.settings, nativeSettings(settings))
    || !isDeepStrictEqual(r.position, descriptor.position)) throw new Error('Material-controls native receipt identity or settings changed.');
  const search = r.search, count = Math.min(3, legal.length);
  if (!search || search.requestedMultiPV !== 3 || search.expectedVariations !== count || search.nodeBudget !== settings.nodes
    || !Number.isFinite(search.elapsedMs) || search.elapsedMs < 0 || !Array.isArray(search.rawLines) || search.rawLines.some(line => typeof line !== 'string') || !legal.includes(search.bestmove)) throw new Error('Invalid material-controls native search.');
  const actual = selectCoherentDepth(search.rawLines, count, search.bestmove);
  for (const key of ['complete', 'depth', 'maximumDepth', 'lines', 'finalStats', 'bestmoveConsistent', 'newerDepthIncomplete']) if (!isDeepStrictEqual(actual[key], search[key])) throw new Error('Saved native snapshot differs from its transcript.');
  if (!actual.complete || !actual.bestmoveConsistent || !isDeepStrictEqual(search.gap, exactCentipawnGap(actual))) throw new Error('Native screen lacks a complete consistent MultiPV snapshot.');
  const parity = nativeParity({ nativeMoves: r.nativeParity?.nativeMoves, archivedMoves: legal, fen: c.fen, profileHash: loaded.profile.hash });
  if (!parity.equal || !isDeepStrictEqual(parity, r.nativeParity)) throw new Error('Native and archived material-controls moves disagree.');
  for (const line of search.lines) {
    const board = loaded.rules.createBoard(c.fen);
    try { for (const move of line.pv) if (board.outcome() || !board.push(move)) throw new Error('Illegal material-controls native continuation.'); }
    finally { board.dispose(); }
  }
  return legal;
}
function puzzleFor(c, proof, loaded) { return { variant: loaded.profile.variant, initialFen: c.initialFen, initialMoves: c.initialMoves, fen: c.fen, solverColor: c.solverColor, goal: proof.goal, solution: proof.solution }; }
function skipped(plan, full, settings) {
  if (plan.mode === 'legacy' && !settings.proofMs) return 'legacy-watchdog-required';
  if (plan.mode === 'restricted' && full?.result.status === 'proved') return 'full-root-already-proved';
  if (plan.mode === 'relevance' && full?.result.status !== 'proved') return 'full-root-not-proved';
  return null;
}
function validateBoundResult(result, moves, rootMove) {
  const restricted = rootMove !== undefined;
  if (result.method !== METHOD || result.requestedMoves !== moves || result.candidateOnly !== restricted
    || result.rootUniquenessAudited !== (result.status === 'proved' && !restricted) || result.minimalLengthAudited !== false
    || !isDeepStrictEqual(result.rootMoves, restricted ? [rootMove] : undefined)
    || result.metrics?.requestedBound !== moves || !isDeepStrictEqual(result.metrics?.boundsEntered, [moves])) throw new Error('Exact material result differs from its bound or root scope.');
}
function validateRelevance(result, c, loaded) {
  if (result.method !== RELEVANCE_METHOD || result.sourceProfileHash !== loaded.profile.hash || result.historyPolicy !== HISTORY_POLICY
    || !['exclusive', 'ordinary', 'unknown'].includes(result.classification)) throw new Error('Movement comparison source or method changed.');
  if (result.proof) {
    validateBoundResult(result.proof, c.expectedMoves);
    if (result.baselineProfileHash !== buildOrdinaryCounterfactual(loaded.profile).hash) throw new Error('Movement comparison baseline changed.');
  }
  if (result.classification === 'exclusive' && (result.reason !== 'ordinary-goal-exhaustively-refuted' || result.proof?.status !== 'no-material-win')) throw new Error('Exclusive movement claim lacks its negative comparison.');
  if (result.classification === 'ordinary' && result.reason === 'ordinary-goal-still-achievable' && !['proved', 'ambiguous'].includes(result.proof?.status)) throw new Error('Ordinary movement claim lacks its supporting comparison.');
  if (result.classification === 'ordinary' && !['ordinary-goal-still-achievable', 'no-changed-custom-movement-in-position'].includes(result.reason)) throw new Error('Unsupported ordinary material comparison.');
  if (result.classification === 'unknown' && result.proof && result.proof.status !== 'unproven') throw new Error('Unknown movement comparison has a conclusive proof.');
}
async function replayStage(row, c, plan, loaded, settings, dependencies) {
  if (row.result.status !== 'proved' || plan.mode === 'relevance') return false;
  const p = row.result, restricted = plan.mode === 'restricted', legacy = plan.mode === 'legacy';
  if (p.goal?.type !== 'material' || p.goal.moves !== c.expectedMoves || p.goal.minimumGain !== settings.minimumGain || p.goal.settlePlies !== settings.settlePlies || p.goal.valuePolicy !== model.MATERIAL_POLICY
    || p.method !== (legacy ? 'bounded-material-with-tactical-settling' : METHOD)
    || !legacy && (p.candidateOnly !== restricted || p.rootUniquenessAudited !== !restricted || p.requestedMoves !== c.expectedMoves)
    || restricted && (p.solution?.move !== row.rootMove || !isDeepStrictEqual(p.rootMoves, [row.rootMove]))) throw new Error('Proved control differs from its goal, first move or root-uniqueness scope.');
  await (dependencies.replay || model.replayPuzzle)(puzzleFor(c, p, loaded), { createGame: dependencies.createGame || loaded.createGame });
  return true;
}
function writeOwner(out, owner) {
  const target = path.join(out, 'controls.json'), temp = path.join(out, `.controls.json.${randomUUID()}.tmp`); let fd;
  try { if (fs.existsSync(target)) throw new Error('Material-controls owner already exists.');
    fd = fs.openSync(temp, 'wx', 0o600); fs.writeFileSync(fd, JSON.stringify(owner, null, 2) + '\n'); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined; renameWithRetrySync(temp, target);
    try { fd = fs.openSync(out, 'r'); fs.fsyncSync(fd); }
    catch (error) { if (!['EINVAL', 'EISDIR', 'EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error; }
  } finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
async function run(options = {}, dependencies = {}) {
  const { check, analysisOnly, signal } = options, log = options.log || dependencies.log || console.log;
  cancelled(signal);
  let settings = { ...DEFAULTS, ...Object.fromEntries(Object.values(NUMBER_FLAGS).filter(k => Object.hasOwn(options, k)).map(k => [k, options[k]])) };
  validateSettings(settings);
  const loaded = await (dependencies.loadCases || controls.load)(), cases = loaded.cases, byCase = new Map(cases.map(c => [c.id, c]));
  if (cases.length !== 7 || byCase.size !== 7) throw new Error('The laptop test needs seven distinct material controls.');
  for (const c of cases) { if (![1, 2].includes(c.expectedMoves)) throw new Error('Invalid control bound.'); replayRoot(itemDescriptor(itemFor(c, loaded))); }
  if (check) { log('Validated seven material controls and complete source histories. No engine, proof searches or output.'); return { checked: true, cases: cases.map(c => ({ id: c.id, moves: c.expectedMoves, fen: c.fen })) }; }
  const resume = Boolean(options.resume), out = assertOutput(typeof options.resume === 'string' ? options.resume : options.out, resume);
  if (resume && Object.values(NUMBER_FLAGS).some(k => Object.hasOwn(options, k))) throw new Error('Resume retains the original settings.');
  if (options.stopAfter !== undefined && (!Number.isSafeInteger(options.stopAfter) || options.stopAfter < 1 || options.stopAfter > 19)) throw new Error('--stop-after must be 1–19.');
  const enginePath = options.enginePath || dependencies.enginePath || require('../generate-puzzles').resolveEngine(options.engine);
  const engineSha256 = dependencies.engineSha256 || sha(fs.readFileSync(enginePath)); assertCompatibleEngineHash(engineSha256);
  const identity = { source: loaded.identity, cases: cases.map(({ id, expectedMoves, initialFen, initialMoves, fen, solverColor }) => ({ id, expectedMoves, initialFen, initialMoves, fen, solverColor })), engineSha256,
    ...(dependencies.implementationReceipt || implementationReceipt)() };
  let owner;
  if (resume) { owner = JSON.parse(fs.readFileSync(path.join(out, 'controls.json'), 'utf8')); const { hash, ...body } = owner;
    if (owner.format !== FORMAT || hash !== sha(body) || !isDeepStrictEqual(owner.identity, plain(identity))) throw new Error('Material-controls source, engine or implementation changed. Preserve this output.');
    settings = owner.settings; validateSettings(settings);
  } else { const body = { format: FORMAT, createdAt: new Date().toISOString(), identity, settings }; owner = { ...body, hash: sha(body) }; }
  fs.mkdirSync(out, { recursive: true }); const unlock = acquireLock(out, owner.hash, '.material-controls.lock');
  const plans = plansFor(cases, settings), byPlan = new Map(plans.map(p => [p.id, p]));
  let screens = [], proofs = [], engine, temporary, state = 'analysing', ready = false, errorMessage;
  const screenMap = new Map(), fullMap = new Map();
  function report() {
    const results = cases.map(c => { const screen = screenMap.get(c.id), full = fullMap.get(c.id), stages = proofs.filter(p => p.caseId === c.id);
      return { caseId: c.id, requestedMoves: c.expectedMoves, native: screen ? { bestmove: screen.receipt.search.bestmove, score: screen.receipt.search.lines[0].score, depth: screen.receipt.search.depth, elapsedMs: screen.receipt.search.elapsedMs } : null,
        full: full ? { status: full.result.status, reason: full.result.reason, nodes: full.result.nodes, elapsedMs: full.result.elapsedMs, strategyCertificateReplayed: full.strategyCertificateReplayed, fullRootUniquenessAudited: full.fullRootUniquenessAudited } : null,
        stages: stages.map(({ result, ...p }) => ({ ...p, status: result.classification || result.status, reason: result.reason, nodes: result.nodes, elapsedMs: result.elapsedMs, method: result.method, metrics: result.metrics })) }; });
    const result = { format: FORMAT, ownerHash: owner.hash, state, finished: state === 'complete', ...(errorMessage ? { error: errorMessage } : {}), settings,
      nativeQueries: screens.length, scheduledNativeQueries: cases.length, nativeSearchMs: screens.reduce((n, r) => n + r.receipt.search.elapsedMs, 0),
      completedStages: proofs.length, scheduledStages: plans.length, results,
      scope: 'Diagnostic only; no puzzle export. Full-root and restricted-first-move proofs remain separate. Unknowns are not failed tactics. Native scores use the solver-to-move perspective; proof gains use declared material counting.' };
    storage.atomic(out, 'report.json', result);
    storage.atomic(out, 'report.md', `# Seven-position material test\n\nState: ${state}. ${screens.length}/${cases.length} fresh native screens; ${proofs.length}/${plans.length} stage decisions. Native searches reported ${(result.nativeSearchMs / 1000).toFixed(2)} seconds.\n\n| Position | Solver moves | Native first move | Native score | Full-root result | Restricted strategy | Movement comparison |\n| --- | ---: | --- | --- | --- | --- | --- |\n${results.map(c => `| ${c.caseId} | ${c.requestedMoves} | ${c.native?.bestmove || 'pending'} | ${c.native ? c.native.score.type + ' ' + c.native.score.value : 'pending'} | ${c.full ? c.full.status + (c.full.reason ? ' (' + c.full.reason + ')' : '') : 'pending'} | ${c.stages.find(s => s.mode === 'restricted')?.status || 'not scheduled'} | ${c.stages.find(s => s.mode === 'relevance')?.status || 'pending'} |`).join('\n')}\n\n| Position | Stage | Result | Reason | Visits | Proof seconds | Certificate replayed |\n| --- | --- | --- | --- | ---: | ---: | --- |\n${proofs.map(p => `| ${p.caseId} | ${p.mode} | ${p.result.classification || p.result.status} | ${p.result.reason || ''} | ${p.result.nodes ?? p.result.proof?.nodes ?? ''} | ${p.result.elapsedMs !== undefined ? (p.result.elapsedMs / 1000).toFixed(3) : p.result.proof?.elapsedMs !== undefined ? (p.result.proof.elapsedMs / 1000).toFixed(3) : ''} | ${p.strategyCertificateReplayed ? 'yes' : 'no proved strategy'} |`).join('\n')}\n\nNative MultiPV 3 shares ${settings.nodes} nodes across its lines, with Skill 20, ${settings.threads} native thread(s) and cleared hash. Search scores are solver-perspective evaluations, not proof gains. Proof questions have ${settings.proofNodes} visits and ${settings.proofMs ? settings.proofMs + ' ms watchdog' : 'no time watchdog'}. Proofs run serially.\n\nThe goal is +2 declared material points, with queen=9 and Pegasus=6. Exact bounds are one or two solver moves with four-ply tactical settling. Later solver uniqueness is strict; minimum length is not audited. Restricted-root certificates do not establish uniqueness over other first moves. Ordinary-movement comparisons use the exact requested bound and retain capped/model-limited results as unknown. The legacy cross-check is skipped in node-only mode because the unchanged legacy prover requires a positive watchdog.\n\nCompleted stages, including caps and explicit skips, are retained on resume. Interrupted work may repeat. Reports refresh after each saved result. No puzzles.json is written and no old run is modified.\n`);
    return result;
  }
  function validateRow(row, index, remember = true) {
    const plan = byPlan.get(row.id), c = byCase.get(row.caseId), screen = screenMap.get(row.caseId), full = fullMap.get(row.caseId);
    if (!plan || plans[index]?.id !== plan.id || !c || row.mode !== plan.mode || row.requestedMoves !== plan.requestedMoves || row.screenHash !== screen?.hash || row.rootMove !== screen?.receipt.search.bestmove || !row.result) throw new Error('Material-controls proof-stage binding changed.');
    const skip = skipped(plan, full, settings);
    if (skip ? row.result.status !== 'skipped' || row.result.reason !== skip : row.result.status === 'skipped') throw new Error('Material-controls stage skip differs from its prerequisites.');
    if (row.fullRootUniquenessAudited !== (['full', 'legacy'].includes(plan.mode) && row.result.status === 'proved') || row.strategyCertificateReplayed !== (plan.mode !== 'relevance' && row.result.status === 'proved')) throw new Error('Material-controls proof claims changed.');
    if (plan.mode === 'relevance' && !skip) validateRelevance(row.result, c, loaded);
    if (['full', 'restricted'].includes(plan.mode) && !skip) validateBoundResult(row.result, c.expectedMoves, plan.mode === 'restricted' ? row.rootMove : undefined);
    if (!skip && plan.mode !== 'relevance' && !['proved', 'unproven', 'ambiguous', 'no-material-win', 'too-short'].includes(row.result.status)) throw new Error('Invalid material proof status.');
    if (remember && plan.mode === 'full') fullMap.set(c.id, row);
  }
  try {
    if (!resume) writeOwner(out, owner);
    screens = storage.readJournal(out, 'screens.jsonl', owner.hash, { repair: true, validateRow: row => { const c = byCase.get(row.caseId); if (!c) throw new Error('Unknown material screen.'); validateScreen(row, c, loaded, settings, engineSha256); } });
    for (const row of screens) screenMap.set(row.id, row);
    proofs = storage.readJournal(out, 'proofs.jsonl', owner.hash, { repair: true, validateRow }); ready = true;
    if (proofs.length && screens.length !== cases.length) throw new Error('Proof stages require all seven native screens.');
    for (const row of proofs) if (await replayStage(row, byCase.get(row.caseId), byPlan.get(row.id), loaded, settings, dependencies) !== row.strategyCertificateReplayed) throw new Error('Saved material certificate replay changed.');
    for (const c of cases) {
      if (screenMap.has(c.id)) continue; cancelled(signal);
      const descriptor = itemDescriptor(itemFor(c, loaded)), legalMoves = replayRoot(descriptor);
      if (!engine) {
        temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-material-controls-')); let variantPath;
        if (loaded.profile.config) { variantPath = path.join(temporary, loaded.profile.variant + '.ini'); fs.writeFileSync(variantPath, loaded.profile.config); }
        engine = new (dependencies.Engine || MultiPVEngine)({ path: enginePath, variantPath, variant: loaded.profile.variant, options: { skill: 20, threads: settings.threads, hash: 32, timeoutMs: 60000 } });
        await engine.start({ signal }); if (loaded.profile.evaluation?.pieceValues) assertPriors(loaded.profile, await engine.pieceValues({ signal }));
      }
      const nativeMoves = await engine.perft({ fen: c.fen, signal }), parity = nativeParity({ nativeMoves, archivedMoves: legalMoves, fen: c.fen, profileHash: loaded.profile.hash });
      if (!parity.equal) throw new Error('Native and archived material-controls moves disagree.');
      await engine.newGame({ signal }); log(`Material screen ${screens.length + 1}/7: ${c.id}; MultiPV 3, ${settings.nodes} total nodes.`);
      const search = await engine.searchMultiPV({ fen: c.initialFen, moves: c.initialMoves, nodes: settings.nodes, multipv: 3, legalMoveCount: legalMoves.length, signal });
      cancelled(signal); const body = { id: c.id, caseId: c.id, receipt: { engineSha256, position: descriptor.position, settings: nativeSettings(settings), search, nativeParity: parity } };
      validateScreen(body, c, loaded, settings, engineSha256);
      const row = storage.append(out, 'screens.jsonl', body, { ownerHash: owner.hash }); screens.push(row); screenMap.set(c.id, row); report();
    }
    await engine?.close(); engine = undefined;
    if (analysisOnly) { state = 'analysis-ready'; return report(); }
    state = 'proving'; const done = new Set(proofs.map(r => r.id)); let added = 0;
    for (const plan of plans) {
      if (done.has(plan.id)) continue; cancelled(signal);
      if (options.stopAfter && added >= options.stopAfter) { state = 'paused'; return report(); }
      const c = byCase.get(plan.caseId), screen = screenMap.get(c.id), rootMove = screen.receipt.search.bestmove, full = fullMap.get(c.id), skip = skipped(plan, full, settings), started = Date.now();
      log(`Material stage ${proofs.length + 1}/${plans.length}: ${c.id}, ${plan.mode}${skip ? ' (skipped: ' + skip + ')' : ''}.`);
      const base = { rules: loaded.rules, profile: loaded.profile, initialFen: c.initialFen, initialMoves: c.initialMoves, fen: c.fen, solverColor: c.solverColor,
        minimumGain: settings.minimumGain, settlePlies: settings.settlePlies, nodeLimit: settings.proofNodes, timeLimitMs: settings.proofMs, signal,
        preferredMoves: [rootMove], pv: screen.receipt.search.lines[0].pv.slice(0, 64), moves: c.expectedMoves };
      let result;
      if (skip) result = { status: 'skipped', reason: skip };
      else if (plan.mode === 'relevance') result = await (dependencies.classifyRelevance || classifyVariantRelevance)({ puzzle: puzzleFor(c, full.result, loaded), profile: loaded.profile,
        rulesFactory: dependencies.rulesFactory || createGatedRules, nodeLimit: settings.proofNodes, timeLimitMs: settings.proofMs, signal,
        proveGoal: opts => (dependencies.boundProof || proveMaterialBound)({ ...opts, moves: opts.maxMoves }) });
      else if (plan.mode === 'legacy') result = await (dependencies.legacyProof || proveMaterial)({ ...base, minMoves: 1, maxMoves: c.expectedMoves });
      else result = await (dependencies.boundProof || proveMaterialBound)({ ...base, ...(plan.mode === 'restricted' ? { rootMoves: [rootMove] } : {}) });
      cancelled(signal);
      const body = { ...plan, screenHash: screen.hash, rootMove, result, wallElapsedMs: Date.now() - started,
        strategyCertificateReplayed: false, fullRootUniquenessAudited: ['full', 'legacy'].includes(plan.mode) && result.status === 'proved' };
      body.strategyCertificateReplayed = await replayStage(body, c, plan, loaded, settings, dependencies);
      validateRow(body, proofs.length, false);
      const row = storage.append(out, 'proofs.jsonl', body, { ownerHash: owner.hash }); proofs.push(row); if (plan.mode === 'full') fullMap.set(c.id, row); done.add(row.id); added++; report();
      log(`  ${result.classification || result.status}${result.reason ? ': ' + result.reason : ''}${result.elapsedMs !== undefined ? '; ' + (result.elapsedMs / 1000).toFixed(2) + 's, ' + result.nodes + ' visits' : ''}.`);
    }
    state = 'complete'; return report();
  } catch (error) {
    state = signal?.aborted || error.name === 'AbortError' ? 'paused' : 'error'; errorMessage = state === 'error' ? error.message : undefined;
    if (ready) { const result = report(); if (state === 'paused') return result; } throw error;
  } finally { try { await engine?.close(); } finally { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); unlock(); } }
}
module.exports = { FORMAT, DEFAULTS, sha, parseArgs, validateSettings, assertOutput, implementationReceipt, plansFor, validateScreen, validateBoundResult, validateRelevance, replayStage, run };
