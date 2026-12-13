#!/usr/bin/env node
'use strict';

// Observation only. The receipt-pinned verifier is compiled in memory with
// guarded hooks; its legal choices, ordering, policy and limits are unchanged.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { performance } = require('node:perf_hooks');
const { createHash } = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(__dirname, 'puzzles/material-recovery-proof.js');
const BASE_SHA256_LF = '7c8cf7b2209d730b6755e4404c291ab08537fd650f369080b2cbc18c440ef6aa';
const FORMAT = 'levelup-material-recovery-profile-v1';
const CASES = ['archived-positive', 'authored-03', 'authored-04', 'authored-05', 'authored-06'];
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const lf = value => value.replace(/\r\n/g, '\n');

function instrumentProver({ source = fs.readFileSync(SOURCE, 'utf8'), onEvent = () => {}, readDiagnostic = fn => fn() } = {}) {
  source = lf(source);
  if (sha(source) !== BASE_SHA256_LF || typeof onEvent !== 'function' || typeof readDiagnostic !== 'function') throw new Error('The trusted material verifier source changed.');
  const replace = (before, after) => {
    if (source.split(before).length !== 2) throw new Error('Material profiling anchor changed.');
    source = source.replace(before, after);
  };
  replace('const unknown = () => ({ win: null });', 'const unknown = () => ({ win: null });\nlet __event = () => {}, __read = fn => fn();');
  replace('const cache = new Map(), hints = new Map();', 'const cache = new Map(), hints = new Map();\n  const __path = [];');
  replace('const result = await settleUncached(board, keys, remaining);\n    return store(key, result);',
    "const result = await settleUncached(board, keys, remaining);\n    if (result.win === null) __event({ type: 'unknown-return' });\n    return store(key, result);");
  replace('return await callback(child, [...keys, positionKey(child)]);',
    `const __start = nodes, __step = __read(() => ({ kind: 'move', move, fromFen: board.fen(), toFen: child.fen() }));
      __path.push(__step);
      try {
        const __result = await callback(child, [...keys, positionKey(child)]);
        __event({ type: 'branch', visits: nodes - __start, remaining,
          returned: __result?.win === null ? 'unknown' : __result?.win === true ? 'yes' : __result?.win === false ? 'no' : String(__result) },
          () => ({ path: __path.map(step => ({ ...step })), fen: child.fen() }));
        return __result;
      } finally { __path.pop(); }`);
  replace('if (!remaining) return unknown();',
    `if (!remaining) {
        __event({ type: 'horizon', remaining, gain: currentGain, checked, solverTurn },
          () => ({ path: __path.map(step => ({ ...step })), fen: board.fen() }));
        return unknown();
      }`);
  replace('if (!remaining) return checked || available.length ? unknown() : no();',
    `if (!remaining) {
      if (checked || available.length) __event({ type: 'horizon', remaining, gain: currentGain, checked, solverTurn },
        () => ({ path: __path.map(step => ({ ...step })), fen: board.fen() }));
      return checked || available.length ? unknown() : no();
    }`);
  replace('const result = await settle(probe, [...keys, positionKey(probe)], remaining);',
    `__path.push(__read(() => ({ kind: 'probe', fromFen: board.fen(), toFen: probe.fen() })));
        let result;
        try { result = await settle(probe, [...keys, positionKey(probe)], remaining); }
        finally { __path.pop(); }`);
  replace("if (error.code === 'PUZZLE_PROOF_LIMIT' || error.name === 'AbortError') throw error;\n        unresolvedStaticProbe = true;",
    "if (error.code === 'PUZZLE_PROOF_LIMIT' || error.name === 'AbortError') throw error;\n        __event({ type: 'probe-error', message: error.message });\n        unresolvedStaticProbe = true;");
  replace('module.exports = { METHOD, POLICY, validateRecoveryTree, proveMaterialRecovery };',
    'module.exports = { METHOD, POLICY, validateRecoveryTree, proveMaterialRecovery, setObserver(fn, read) { __event = fn; __read = read; } };');
  const compiled = new Module(SOURCE + '.profile.cjs', module);
  compiled.filename = SOURCE + '.profile.cjs'; compiled.paths = Module._nodeModulePaths(path.dirname(SOURCE));
  compiled._compile(source, compiled.filename); compiled.exports.setObserver(onEvent, readDiagnostic);
  return { proveMaterialRecovery: compiled.exports.proveMaterialRecovery, sha256LF: BASE_SHA256_LF };
}

function measuredRules(rules) {
  const methods = Object.fromEntries(['createBoard', 'moves', 'san', 'push', 'outcome', 'fen', 'isCheck', 'turn', 'dispose']
    .map(name => [name, { calls: 0, errors: 0, inclusiveMs: 0, selfMs: 0 }]));
  const stack = []; let suppressed = 0;
  function measure(name, fn) {
    if (suppressed) return fn();
    const record = methods[name], frame = { child: 0 }, started = performance.now(); record.calls++; stack.push(frame);
    try { return fn(); } catch (error) { record.errors++; throw error; }
    finally {
      const elapsed = performance.now() - started; stack.pop();
      record.inclusiveMs += elapsed; record.selfMs += elapsed - frame.child;
      if (stack.length) stack.at(-1).child += elapsed;
    }
  }
  const withoutMeasurement = fn => { suppressed++; try { return fn(); } finally { suppressed--; } };
  function wrap(board) {
    const functions = new Map();
    return new Proxy(board, { get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== 'function') return value;
      if (!functions.has(property)) functions.set(property, (...args) => {
        const invoke = () => Reflect.apply(value, receiver, args);
        return Object.hasOwn(methods, property) ? measure(property, invoke) : invoke();
      });
      return functions.get(property);
    } });
  }
  const wrapped = new Proxy(rules, { get(target, property, receiver) {
    if (property === 'createBoard') return (...args) => measure('createBoard', () => wrap(Reflect.apply(target.createBoard, target, args)));
    return Reflect.get(target, property, receiver);
  } });
  return { rules: wrapped, methods, withoutMeasurement };
}

async function profileQuestion(question, { maxEvents = 50 } = {}) {
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 0 || maxEvents > 200) throw new Error('Choose 0–200 retained profiling events.');
  const measured = measuredRules(question.rules), events = [], topBranches = [];
  const counts = { horizonOrigins: 0, unknownReturns: 0, propagatedUnknownReturns: 0, branchResults: 0, probeErrors: 0 };
  const origins = { checkedSolver: 0, uncheckedSolver: 0, checkedDefender: 0, uncheckedDefender: 0 };
  const observer = (event, details = () => ({})) => {
    if (event.type === 'horizon') {
      counts.horizonOrigins++;
      origins[(event.checked ? 'checked' : 'unchecked') + (event.solverTurn ? 'Solver' : 'Defender')]++;
    } else if (event.type === 'unknown-return') counts.unknownReturns++;
    else if (event.type === 'branch') counts.branchResults++;
    else if (event.type === 'probe-error') counts.probeErrors++;
    const keepEvent = event.type !== 'unknown-return' && event.type !== 'branch' && events.length < maxEvents;
    const keepBranch = event.type === 'branch' && (topBranches.length < 10 || event.visits > topBranches.at(-1).visits);
    if (!keepEvent && !keepBranch) return;
    const row = { ...event, ...measured.withoutMeasurement(details) };
    if (keepEvent) events.push(row);
    if (keepBranch) { topBranches.push(row); topBranches.sort((a, b) => b.visits - a.visits); topBranches.splice(10); }
  };
  const compiled = instrumentProver({ onEvent: observer, readDiagnostic: measured.withoutMeasurement }), started = performance.now();
  const proof = await compiled.proveMaterialRecovery({ ...question, rules: measured.rules });
  counts.propagatedUnknownReturns = counts.unknownReturns - counts.horizonOrigins;
  return { proof, trace: { counts, origins, events, topBranches, maxEvents,
    scope: 'Retained paths include legal moves and explicitly marked virtual static probes. Propagated unknown returns exclude directly observed horizon origins; capped active branches have no completed return event.' },
    api: { methods: measured.methods, measuredWallMs: performance.now() - started,
      scope: 'Synchronous inclusive API time includes nested calls; self time subtracts measured nested calls. FEN reads used only to describe trace paths are excluded. Instrumentation still adds wall-time overhead. Timing is diagnostic, not an uninstrumented speed comparison.' },
    source: { file: 'scripts/puzzles/material-recovery-proof.js', sha256LF: compiled.sha256LF } };
}

const HELP = `Bounded material verifier profile (no new Stockfish search)
  node scripts/profile-material-recovery.js --check
  node scripts/profile-material-recovery.js --case authored-03 --out puzzle-results/material-profile-03 --visits 2000
  --visits N: default 2000, maximum 10000; no proof clock.
Profiles one restricted first-move strategy using the archived 80k inputs.
Creates research reports only; no puzzle pack or resume operation.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  if (args.length === 1 && args[0] === '--check') return { check: true };
  const result = { caseId: 'authored-03', visits: 2000 }, seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i], value = args[++i];
    if (!['--case', '--out', '--visits'].includes(key) || seen.has(key) || !value || value.startsWith('--')) throw new Error('Invalid material profiling options; see --help.');
    seen.add(key);
    if (key === '--case') result.caseId = value;
    else if (key === '--out') result.out = path.resolve(value);
    else { if (!/^\d+$/.test(value)) throw new Error('Invalid profiling visit limit.'); result.visits = Number(value); }
  }
  if (!result.out || !CASES.includes(result.caseId) || !Number.isSafeInteger(result.visits) || result.visits < 1 || result.visits > 10000) throw new Error('Choose a known case, new output and 1–10000 visits.');
  return result;
}
function assertOutput(selected) {
  if (typeof selected !== 'string' || !selected) throw new Error('Choose a new profiling output directory.');
  const requested = path.resolve(selected); let ancestor = requested;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const out = path.join(fs.realpathSync(ancestor), path.relative(ancestor, requested));
  const inside = (parent, child) => { const relative = path.relative(parent, child); return !relative || !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep); };
  for (const part of ['experiments/puzzles', 'experiments/balance/results']) {
    const source = fs.realpathSync(path.join(ROOT, part));
    if (inside(source, out) || inside(out, source)) throw new Error('Keep profiling output outside archived sources.');
  }
  const markers = ['profile.json', 'recovery.json', 'controls.json', 'focus.json', 'route.json', 'verification.json', 'wide.json', 'probe.json', 'collection.json', 'campaign.json', 'run.json', 'mining.json', 'generation.json', 'study.json'];
  for (let at = fs.realpathSync(ancestor);; at = path.dirname(at)) {
    if (markers.some(name => fs.existsSync(path.join(at, name)))) throw new Error('Keep profiling output outside every owned run.');
    if (path.dirname(at) === at) break;
  }
  if (fs.existsSync(requested)) {
    const stat = fs.lstatSync(requested);
    if (!stat.isDirectory() || stat.isSymbolicLink() || fs.readdirSync(requested).length) throw new Error('Choose a new or empty profiling output.');
  }
  return out;
}
function render(result) {
  const rows = Object.entries(result.api.methods).map(([name, value]) => `| ${name} | ${value.calls} | ${value.inclusiveMs.toFixed(2)} | ${value.selfMs.toFixed(2)} |`).join('\n');
  return `# Material recovery profile\n\nCase: ${result.caseId}. Restricted first move: ${result.question.rootMoves[0]}. Result: ${result.proof.status}${result.proof.reason ? ' / ' + result.proof.reason : ''}. Visits: ${result.proof.nodes}. No proof time limit.\n\n| API | Calls | Inclusive ms | Self ms |\n| --- | ---: | ---: | ---: |\n${rows}\n\nObserved horizon origins: ${result.trace.counts.horizonOrigins}; other propagated unknown returns: ${result.trace.counts.propagatedUnknownReturns}. Retained ${result.trace.events.length} horizon/error samples and ${result.trace.topBranches.length} expensive completed branches. See JSON for exact paths, gain, check state, remaining horizon and source/implementation identity.\n\n${result.api.scope}\n\n${result.trace.scope}\n\nA restricted strategy does not establish root uniqueness. These observations do not change the verifier policy, frozen source or existing runs. No puzzle pack is exported.\n`;
}
async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args); if (options.help) { console.log(HELP); return { help: true }; }
  const out = options.check ? undefined : assertOutput(options.out);
  const runner = require('./puzzles/material-recovery-run'), archive = require('./review-material-recovery-002');
  const evidence = archive.inputs(), input = await runner.loadInputs({ bundle: evidence.bundle });
  instrumentProver();
  if (options.check) { console.log('Material profiler source and five archived inputs validate; no proof search.'); return { checked: true }; }
  const c = input.loaded.cases.find(row => row.id === options.caseId);
  const screen = evidence.bundle.baseline.screens.find(row => row.caseId === c.id), rootMove = screen.receipt.search.bestmove;
  const question = { profile: input.loaded.profile, initialFen: c.initialFen, initialMoves: c.initialMoves, fen: c.fen,
    solverColor: c.solverColor, moves: c.expectedMoves, minimumGain: 200, settlePlies: 4,
    nodeLimit: options.visits, timeLimitMs: 0, rootMoves: [rootMove], preferredMoves: [rootMove], pv: screen.receipt.search.lines[0].pv.slice(0, 64) };
  const body = { format: FORMAT, createdAt: new Date().toISOString(), caseId: c.id,
    sourceOwnerHash: evidence.owner.hash, inputHash: runner.sha(evidence.bundle), sourceManifestSha256LF: evidence.manifestSha256LF,
    implementation: runner.implementationReceipt(), profilerSha256LF: sha(lf(fs.readFileSync(__filename, 'utf8'))),
    profileHash: input.loaded.profile.hash, question };
  const owner = { ...body, hash: sha(body) }; fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'profile.json'), JSON.stringify(owner, null, 2) + '\n', { flag: 'wx' });
  const controller = new AbortController(), stop = () => controller.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try {
    console.log(`Profiling ${c.id}, first move ${rootMove}, ${options.visits} visits; no new native search.`);
    const result = await profileQuestion({ ...question, rules: input.loaded.rules, signal: controller.signal });
    let certificateReplay;
    if (result.proof.status === 'proved') certificateReplay = await require('./puzzles/material-recovery-replay').replayMaterialRecovery({
      variant: input.loaded.profile.variant, initialFen: c.initialFen, initialMoves: c.initialMoves, fen: c.fen,
      solverColor: c.solverColor, goal: result.proof.goal, solution: result.proof.solution },
    { createGame: input.loaded.createGame, profile: input.loaded.profile, expectedGoal: runner.expectedGoal(c, evidence.owner.settings) });
    const report = { format: FORMAT, ownerHash: owner.hash, caseId: c.id, question, ...result, certificateReplay };
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    fs.writeFileSync(path.join(out, 'report.md'), render(report), { flag: 'wx' });
    console.log(`Profile saved: ${path.join(out, 'report.md')}`); return report;
  } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
if (require.main === module) main().catch(error => { console.error('Material profiler:', error.message); process.exitCode = 1; });
module.exports = { BASE_SHA256_LF, FORMAT, CASES, HELP, sha, instrumentProver, measuredRules, profileQuestion, parseArgs, assertOutput, render, main };
