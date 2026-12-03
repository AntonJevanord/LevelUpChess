'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { UciEngine } = require('../balance/uci');
const { acquireLock } = require('../balance/storage');
const { renameWithRetrySync } = require('../balance/files');
const { ensureGatedOverlay } = require('../balance/gated-grants-overlay');
const { openResearchOverlay } = require('../balance/research-overlay');
const { createGatedRules } = require('../balance/grant-gating');
const { checkCapabilities } = require('../balance/capabilities');
const { assertCompatibleEngineHash } = require('./native-parity');
const { buildPlan } = require('./collection-plan');

const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-puzzle-family-collection-001';
const OWNER = 'collection-runtime.json', MANIFEST = 'collection.json', LOCK = '.puzzle-collection.lock';
const OVERLAY = Object.freeze({ name: 'puzzle-family-collector-v20-001', entryFile: 'scripts/puzzle-collect.js', definitionFile: 'src/gated-roster-v19.js' });
const FINAL = new Set(['completed', 'truncated']);
const OWN_TEMP = /^(?:collection-runtime\.json|collection\.json|profile\.json|profile\.ini|preflight\.json|collection-report\.json|collection-report\.md)\.[a-f0-9-]{36}\.tmp$/;
const sha = value => createHash('sha256').update(value).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const canonical = value => JSON.stringify(value);
function ordinary(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Use ordinary puzzle collection files and directories.');
}
function atomic(file, content) {
  if (fs.existsSync(file)) ordinary(file);
  const temp = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temp, content, { flag: 'wx' }); renameWithRetrySync(temp, file); }
  finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function validateOutput(root) {
  ordinary(root, true);
  const names = new Set([OWNER, MANIFEST, LOCK, 'profile.json', 'profile.ini', 'preflight.json', 'games.jsonl', 'collection-report.json', 'collection-report.md', 'runtime']);
  for (const name of fs.readdirSync(root)) {
    const file = path.join(root, name), stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || (!names.has(name) && !OWN_TEMP.test(name) && !/^recovered-tail-[a-f0-9]{64}\.bin$/.test(name))
      || (name === 'runtime' ? !stat.isDirectory() : !stat.isFile())) throw new Error('Foreign or linked puzzle collection output.');
  }
}
function latestRecords(records) {
  const latest = new Map();
  for (const row of records) if (!latest.has(row.id) || row.attempt > latest.get(row.id).attempt) latest.set(row.id, row);
  return latest;
}
function readJournal(root, manifest, { repairTail = false } = {}) {
  const file = path.join(root, 'games.jsonl');
  if (!fs.existsSync(file)) return [];
  ordinary(file); const bytes = fs.readFileSync(file), boundary = bytes.lastIndexOf(10) + 1, tail = bytes.subarray(boundary);
  if (tail.length && !repairTail) throw new Error('Puzzle collection journal has an incomplete tail; resume its owner before using it as a source.');
  const games = new Map(manifest.plan.schedule.map(game => [game.id, game])), seen = new Set();
  const rows = bytes.subarray(0, boundary).toString('utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  for (const row of rows) {
    const game = games.get(row.id), key = `${row.id}:${row.attempt}`;
    if (!game || row.runId !== manifest.runId || row.purpose !== 'puzzle-only' || row.profileHash !== manifest.plan.profile.hash
      || row.registryHash !== manifest.plan.profile.registryHash || row.engineSha256 !== manifest.engineSha256
      || !['completed', 'truncated', 'aborted', 'error'].includes(row.status) || !Number.isSafeInteger(row.attempt) || row.attempt < 1
      || seen.has(key) || !['1-0', '0-1', '1/2-1/2', '*'].includes(row.result)
      || (row.status === 'completed' ? row.result === '*' : row.result !== '*')
      || !Array.isArray(row.moves) || !Array.isArray(row.sans) || row.moves.length !== row.sans.length
      || row.moves.length > manifest.plan.settings.maxPlies || !isDeepStrictEqual(row.moves.slice(0, game.openingMoves.length), game.openingMoves)
      || row.status === 'truncated' && row.moves.length !== manifest.plan.settings.maxPlies
      || !isDeepStrictEqual(row.openingMoves, game.openingMoves)
      || ['unitId', 'cohortId', 'openingId', 'aColor'].some(field => row[field] !== game[field])
      || !isDeepStrictEqual(row.whiteStrength, game.whiteStrength) || !isDeepStrictEqual(row.blackStrength, game.blackStrength)) throw new Error('A puzzle collection journal record changed its declared identity.');
    seen.add(key);
    if (row.firstSearch && (!['w', 'b'].includes(row.firstSearch.color)
      || !isDeepStrictEqual(row.firstSearch.strength, row.firstSearch.color === 'w' ? game.whiteStrength : game.blackStrength)
      || !isDeepStrictEqual(row.firstSearch.limits, { nodes: manifest.plan.settings.nodes }))) throw new Error('A puzzle collection first-search budget or strength changed.');
    if (row.status === 'completed' && row.moves.length > game.openingMoves.length && !row.firstSearch) throw new Error('A completed puzzle collection game has no first-search receipt.');
  }
  if (tail.length) {
    const backup = path.join(root, `recovered-tail-${sha(tail)}.bin`);
    if (fs.existsSync(backup)) { ordinary(backup); if (!fs.readFileSync(backup).equals(tail)) throw new Error('Journal-tail backup changed.'); }
    else fs.writeFileSync(backup, tail, { flag: 'wx' });
    fs.truncateSync(file, boundary);
  }
  return rows;
}
function readManifest(root, overlayHash) {
  validateOutput(root); ordinary(path.join(root, MANIFEST));
  const manifest = json(path.join(root, MANIFEST)), plan = buildPlan(manifest.plan?.target?.id);
  if (manifest.schemaVersion !== 1 || manifest.format !== FORMAT || manifest.purpose !== 'puzzle-only'
    || !/^[a-f0-9]{64}$/.test(manifest.engineSha256 || '') || manifest.planHash !== sha(canonical(plan))
    || !isDeepStrictEqual(manifest.plan, plan) || manifest.overlaySha256 !== overlayHash
    || !Number.isSafeInteger(manifest.jobs) || manifest.jobs < 1 || manifest.jobs > 8) throw new Error('Puzzle collection plan, engine or owned runtime changed.');
  for (const [name, expected] of [['profile.json', JSON.stringify(plan.profile, null, 2) + '\n'], ['profile.ini', plan.profile.config]]) {
    ordinary(path.join(root, name)); if (fs.readFileSync(path.join(root, name), 'utf8') !== expected) throw new Error('Puzzle collection profile artifact changed.');
  }
  return manifest;
}
async function replayRecords(manifest, records, rules) {
  const start = rules.startingFen(manifest.plan.army, manifest.plan.army);
  for (const row of records) {
    if (row.startFen !== start) throw new Error('Puzzle collection changed its starting army.');
    const board = rules.createBoard(start);
    try {
      let firstPosition;
      for (const [index, move] of row.moves.entries()) {
        if (index === row.openingMoves.length) firstPosition = { fen: board.fen(), color: board.turn() };
        if (board.outcome() || board.san(move) !== row.sans[index] || !board.push(move)) throw new Error('Puzzle collection history does not replay.');
      }
      if (row.moves.length === row.openingMoves.length) firstPosition = { fen: board.fen(), color: board.turn() };
      if (board.fen() !== row.finalFen || row.firstSearch && (!firstPosition || row.firstSearch.fen !== firstPosition.fen || row.firstSearch.color !== firstPosition.color)) throw new Error('Puzzle collection final position or first search changed.');
      const outcome = board.outcome();
      if (row.status === 'completed' ? !outcome || row.result !== outcome.result || row.reason !== outcome.reason : outcome || row.result !== '*') throw new Error('Puzzle collection recorded outcome changed.');
    } finally { board.dispose(); }
  }
}
function summarize(manifest, records) {
  const latest = latestRecords(records), rows = [...latest.values()];
  const tally = selected => ({ completed: selected.filter(row => row.status === 'completed').length,
    truncated: selected.filter(row => row.status === 'truncated').length, aborted: selected.filter(row => row.status === 'aborted').length,
    errors: selected.filter(row => row.status === 'error').length,
    whiteWins: selected.filter(row => row.status === 'completed' && row.result === '1-0').length,
    draws: selected.filter(row => row.status === 'completed' && row.result === '1/2-1/2').length,
    blackWins: selected.filter(row => row.status === 'completed' && row.result === '0-1').length });
  return { schemaVersion: 1, format: FORMAT, purpose: 'puzzle-only', runId: manifest.runId,
    target: manifest.plan.target, settings: manifest.plan.settings, scheduledGames: manifest.plan.scheduledGames,
    attempts: records.length, finalizedGames: rows.filter(row => FINAL.has(row.status)).length, ...tally(rows),
    cohorts: manifest.plan.cohorts.map(cohort => ({ ...cohort,
      scheduledGames: manifest.plan.schedule.filter(game => game.cohortId === cohort.id).length,
      ...tally(rows.filter(row => row.cohortId === cohort.id)) })),
    interpretation: 'Puzzle-only full-family self-play. These outcomes do not enter balance scores, piece values or army ratings. Weak and mixed-strength games nominate positions; strong independent mining must verify every exported tactic.' };
}
function renderReport(report) {
  return ['# Full-family puzzle collection', '', `${report.finalizedGames}/${report.scheduledGames} games finalized for ${report.target.name}.`, '', report.interpretation, '',
    `${report.settings.nodes.toLocaleString('en-US')} nodes per move, one thread and ${report.settings.hashMb} MiB per engine. Equal-skill games share one engine; mixed-skill games use two.`, '',
    '| Cohort | Scheduled | Completed | White / Draw / Black | Truncated | Aborted | Errors |',
    '| --- | ---: | ---: | :--- | ---: | ---: | ---: |',
    ...report.cohorts.map(row => `| ${row.label} | ${row.scheduledGames} | ${row.completed} | ${row.whiteWins} / ${row.draws} / ${row.blackWins} | ${row.truncated} | ${row.aborted} | ${row.errors} |`), '',
    'The shared cases include the untouched starting position and short pawn prefixes; mining excludes those forced plies. The default Pegasus pilot uses ordinary pawns, while pawn-family targets use their actual upgraded rules. All starting pieces of the target family are upgraded on both sides, and no reserves are purchased. Keep the complete owned directory and stop workers before mining.', ''].join('\n');
}
function writeReport(root, manifest, records) {
  const report = summarize(manifest, records);
  atomic(path.join(root, 'collection-report.json'), JSON.stringify(report, null, 2) + '\n');
  atomic(path.join(root, 'collection-report.md'), renderReport(report)); return report;
}
function cancelled() { const error = new Error('Puzzle collection paused.'); error.name = 'AbortError'; return error; }
function controls(signals, input) {
  const controller = new AbortController(); let mode = null;
  const stop = () => { mode = 'now'; controller.abort(); };
  const key = chunk => { for (const letter of String(chunk).toLowerCase()) {
    if (letter === 'q' || letter === '\u0003') stop();
    else if (letter === 'g' && mode !== 'now') mode = 'game';
    else if (letter === 'p' && !mode) mode = 'pair';
  } };
  signals.on('SIGINT', stop); signals.on('SIGTERM', stop);
  const active = Boolean(input?.isTTY), wasRaw = input?.isRaw;
  if (active) { input.setRawMode?.(true); input.resume(); input.on('data', key); }
  return { signal: controller.signal, mode: () => mode, stop,
    close() { signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop);
      if (active) { input.off('data', key); input.setRawMode?.(Boolean(wasRaw)); input.pause(); } } };
}
async function checkCollection({ plan, enginePath, rules, Engine = UciEngine, signal, log = console.log, variantPath }) {
  const engine = new Engine({ path: enginePath, variantPath, variant: plan.profile.variant, options: { skill: 20, threads: 1, hash: 32 } });
  try {
    const metadata = await engine.start({ signal }), option = metadata.options?.['Skill Level'];
    if (!option || option.type !== 'spin' || option.min > 4 || option.max < 20) throw new Error('The collector needs native Skill Levels 4 through 20.');
    const startFen = rules.startingFen(plan.army, plan.army), starts = new Set([startFen]);
    for (const opening of plan.openings) {
      const board = rules.createBoard(startFen);
      try { for (const move of opening.moves) if (board.outcome() || !board.push(move)) throw new Error('A puzzle collection opening prefix is illegal.'); starts.add(board.fen()); }
      finally { board.dispose(); }
    }
    const checked = await checkCapabilities({ engine, rules, startFens: [...starts], whiteKing: 0, blackKing: 0, signal });
    for (const fen of starts) {
      const board = rules.createBoard(fen);
      try { if (!isDeepStrictEqual((await engine.perft({ fen, signal })).sort(), board.moves().sort())) throw new Error('Native and archived moves differ at a puzzle prefix.'); }
      finally { board.dispose(); }
    }
    const values = await engine.pieceValues({ signal });
    for (const allocation of plan.profile.registry.allocations) {
      const prior = plan.profile.evaluation.pieceValues[allocation.id];
      if (!prior) throw new Error('The puzzle source profile needs every frozen search prior.');
      for (const letter of [allocation.letter, allocation.letter.toUpperCase()]) for (const field of ['rawMg', 'captureMg', 'evalMg', 'rawEg', 'captureEg', 'evalEg']) {
        if (values.pieces[letter]?.[field] !== prior[field.endsWith('Mg') ? 'mg' : 'eg']) throw new Error('A native puzzle collection search prior changed.');
      }
    }
    log(`Puzzle collection preflight passed ${checked.probes} movement checks and ${starts.size} start/prefix positions. No games played by preflight.`);
    return { schemaVersion: 1, engineName: metadata.idname, capabilityChecks: checked.probes, startingPositions: starts.size, searchesStarted: 0 };
  } finally { await engine.close(); }
}
async function playGame({ game, manifest, rules, enginePath, variantPath, attempt, signal, Engine = UciEngine }) {
  const startFen = rules.startingFen(manifest.plan.army, manifest.plan.army), board = rules.createBoard(startFen), engines = [];
  const started = Date.now(), moves = [], sans = []; let status = 'aborted', result = '*', reason = 'not-started', firstSearch = null;
  try {
    for (const move of game.openingMoves) { sans.push(board.san(move)); if (!board.push(move)) throw new Error('Opening prefix became illegal.'); moves.push(move); }
    if (signal?.aborted) throw cancelled();
    const equal = isDeepStrictEqual(game.whiteStrength, game.blackStrength);
    for (const strength of equal ? [game.whiteStrength] : [game.whiteStrength, game.blackStrength]) {
      const engine = new Engine({ path: enginePath, variantPath, variant: manifest.plan.profile.variant,
        options: { ...strength, threads: 1, hash: manifest.plan.settings.hashMb } });
      engines.push(engine); await engine.start({ signal }); await engine.newGame({ signal });
    }
    while (true) {
      if (signal?.aborted) throw cancelled();
      const outcome = board.outcome();
      if (outcome) { status = 'completed'; ({ result, reason } = outcome); break; }
      if (moves.length >= manifest.plan.settings.maxPlies) { status = 'truncated'; reason = 'max-plies'; break; }
      const color = board.turn(), before = board.fen(), engine = engines[equal || color === 'w' ? 0 : 1];
      const search = await engine.search({ fen: startFen, moves, nodes: manifest.plan.settings.nodes, signal });
      if (!firstSearch) firstSearch = { fen: before, color, strength: color === 'w' ? game.whiteStrength : game.blackStrength,
        limits: { nodes: manifest.plan.settings.nodes }, info: search.scoreInfo || search.info || null };
      if (!search.move || !board.moves().includes(search.move)) throw new Error('Native move differs from the archived puzzle collection rules.');
      sans.push(board.san(search.move)); if (!board.push(search.move)) throw new Error('Archived rules rejected the engine move.'); moves.push(search.move);
    }
  } catch (error) { status = signal?.aborted || error.name === 'AbortError' ? 'aborted' : 'error'; reason = error.message; }
  finally { await Promise.allSettled(engines.map(engine => engine.close())); }
  const row = { ...game, runId: manifest.runId, attempt, purpose: 'puzzle-only', status, result, reason,
    startFen, finalFen: board.fen(), moves, sans, firstSearch, durationMs: Date.now() - started,
    engineSha256: manifest.engineSha256, profileHash: manifest.plan.profile.hash, registryHash: manifest.plan.profile.registryHash };
  board.dispose(); return row;
}
async function runCollection({ root, plan, jobs = 3, resume = false, reportOnly = false, enginePath, overlaySha256,
  Engine = UciEngine, makeRules = createGatedRules, check = checkCollection, signals = process, input = process.stdin, log = console.log } = {}) {
  validateOutput(root); let manifest;
  if (resume || reportOnly) manifest = readManifest(root, overlaySha256);
  else {
    manifest = { schemaVersion: 1, format: FORMAT, purpose: 'puzzle-only', runId: randomUUID(), createdAt: new Date().toISOString(),
      jobs, plan, planHash: sha(canonical(plan)), engineSha256: sha(fs.readFileSync(enginePath)), overlaySha256 };
    atomic(path.join(root, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
    atomic(path.join(root, 'profile.json'), JSON.stringify(plan.profile, null, 2) + '\n'); atomic(path.join(root, 'profile.ini'), plan.profile.config);
  }
  if (resume) for (const name of fs.readdirSync(root)) if (OWN_TEMP.test(name)) {
    ordinary(path.join(root, name)); fs.unlinkSync(path.join(root, name));
  }
  if (!reportOnly && sha(fs.readFileSync(enginePath)) !== manifest.engineSha256) throw new Error('Resume needs the original collection executable.');
  const records = readJournal(root, manifest, { repairTail: !reportOnly }), rules = await makeRules({ profile: manifest.plan.profile });
  await replayRecords(manifest, records, rules);
  let report = writeReport(root, manifest, records);
  if (reportOnly) return { report, out: root };
  const control = controls(signals, input), latest = latestRecords(records), byId = new Map(manifest.plan.schedule.map(row => [row.id, row]));
  const units = manifest.plan.units.map(unit => ({ ...unit, games: unit.gameIds.map(id => byId.get(id)).filter(game => !FINAL.has(latest.get(game.id)?.status)) })).filter(unit => unit.games.length);
  let cursor = 0, failure, sinceReport = 0;
  try {
    const preflight = await check({ plan: manifest.plan, enginePath, rules, Engine, signal: control.signal, log, variantPath: path.join(root, 'profile.ini') });
    atomic(path.join(root, 'preflight.json'), JSON.stringify(preflight, null, 2) + '\n');
    log(`Puzzle-only ${manifest.plan.target.name}: ${report.finalizedGames}/${manifest.plan.scheduledGames} finalized. q / Ctrl+C now; g after game; p after cohort/color unit.`);
    async function worker(number) {
      while (!control.mode() && !failure && cursor < units.length) {
        const unit = units[cursor++];
        for (const game of unit.games) {
          if (['now', 'game'].includes(control.mode()) || failure) break;
          const attempt = (latest.get(game.id)?.attempt || 0) + 1;
          log(`[worker ${number + 1}] Starting ${game.id}, attempt ${attempt}.`);
          const row = await playGame({ game, manifest, rules, enginePath, variantPath: path.join(root, 'profile.ini'), attempt, signal: control.signal, Engine });
          const fd = fs.openSync(path.join(root, 'games.jsonl'), 'a');
          try { fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
          records.push(row); latest.set(row.id, row); report = summarize(manifest, records);
          if (++sinceReport >= 10) { writeReport(root, manifest, records); sinceReport = 0; }
          log(`[worker ${number + 1}] Finished ${game.id}: ${row.result} (${row.reason}); ${report.finalizedGames}/${manifest.plan.scheduledGames} finalized.`);
          if (row.status === 'error') { failure = new Error('Puzzle collection paused after an engine/rules error; resume retries unscored attempts.'); control.stop(); break; }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(manifest.jobs, units.length) }, (_, number) => worker(number)));
    report = writeReport(root, manifest, records);
    if (failure) throw failure;
    return { report, stopped: Boolean(control.mode()), out: root };
  } catch (error) {
    if (!failure && (control.signal.aborted || error.name === 'AbortError')) return { report: writeReport(root, manifest, records), stopped: true, out: root };
    throw error;
  } finally { control.close(); writeReport(root, manifest, records); }
}
function ownedOverlay(root) {
  ordinary(root, true); ordinary(path.join(root, OWNER)); ordinary(path.join(root, 'runtime'), true);
  const owner = json(path.join(root, OWNER));
  if (owner.schemaVersion !== 1 || owner.format !== FORMAT || !/^runtime\/[a-z0-9-]+$/.test(owner.directory || '')
    || !/^[a-f0-9]{64}$/.test(owner.manifestSha256 || '')) throw new Error('Keep the complete owned puzzle collection directory.');
  const overlay = openResearchOverlay({ directory: path.join(root, owner.directory), manifestSha256: owner.manifestSha256 });
  if (!isDeepStrictEqual(fs.readdirSync(path.join(root, 'runtime')), [path.basename(overlay.directory)])) throw new Error('Puzzle collection contains a foreign owned runtime.');
  if (overlay.manifest.name !== OVERLAY.name || overlay.manifest.entryFile !== OVERLAY.entryFile
    || overlay.manifest.definitionFile !== OVERLAY.definitionFile) throw new Error('This is not the declared full-family puzzle collector.');
  return { owner, overlay };
}
async function execute(options, { sourceRoot = ROOT, enginePath, log = console.log, run = runCollection, ensure = ensureGatedOverlay } = {}) {
  if (options.check) {
    assertCompatibleEngineHash(sha(fs.readFileSync(enginePath)));
    const overlay = ensure({ ...OVERLAY, root: sourceRoot }), owned = require(path.join(overlay.directory, 'scripts/puzzles/collection-run'));
    const plan = require(path.join(overlay.directory, 'scripts/puzzles/collection-plan')).buildPlan(options.piece);
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-puzzle-collection-check-'));
    try { const ini = path.join(temp, 'profile.ini'); fs.writeFileSync(ini, plan.profile.config);
      return await owned.checkCollection({ plan, enginePath, rules: await owned.createRules(plan.profile), variantPath: ini, log });
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  }
  const root = path.resolve(options.out || options.resume || options.report);
  if (options.out) fs.mkdirSync(root, { recursive: true }); ordinary(root, true);
  const unlock = acquireLock(root, FORMAT, LOCK);
  try {
    let overlay;
    if (options.out) {
      if (fs.readdirSync(root).some(name => name !== LOCK)) throw new Error('Use a new empty directory for a puzzle collection.');
      overlay = ensure({ ...OVERLAY, root: sourceRoot, cacheDirectory: path.join(root, 'runtime') });
      atomic(path.join(root, OWNER), JSON.stringify({ schemaVersion: 1, format: FORMAT, directory: path.relative(root, overlay.directory).split(path.sep).join('/'), manifestSha256: overlay.manifestSha256 }, null, 2) + '\n');
    } else ({ overlay } = ownedOverlay(root));
    if (!options.report) assertCompatibleEngineHash(sha(fs.readFileSync(enginePath)));
    const owned = require(path.join(overlay.directory, 'scripts/puzzles/collection-run'));
    const plan = options.out ? require(path.join(overlay.directory, 'scripts/puzzles/collection-plan')).buildPlan(options.piece) : undefined;
    return await (run === runCollection ? owned.runCollection : run)({ root, plan, jobs: options.jobs, resume: Boolean(options.resume), reportOnly: Boolean(options.report), enginePath, overlaySha256: overlay.manifestSha256, log });
  } finally { unlock(); }
}
module.exports = { ROOT, FORMAT, OWNER, MANIFEST, LOCK, OVERLAY, atomic, ordinary, validateOutput, latestRecords, readJournal, readManifest,
  replayRecords, summarize, renderReport, writeReport, controls, checkCollection, playGame, runCollection, ownedOverlay, execute,
  createRules: profile => createGatedRules({ profile }) };
