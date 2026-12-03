'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { UciEngine } = require('./uci');
const { createGatedRules } = require('./grant-gating');
const { ensureGatedOverlay } = require('./gated-grants-overlay');
const { openResearchOverlay } = require('./research-overlay');
const { acquireLock } = require('./storage');
const { renameWithRetrySync } = require('./files');
const plans = require('./v20-army-plan');
const gameApi = require('./v20-army-game');
const statsApi = require('./v20-army-stats');
const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-v20-army-panel-001', OWNER = 'army-runtime.json', MANIFEST = 'army-panel.json', LOCK = '.army-panel.lock';
const OVERLAY = { name: 'army-panel-v20-001', entryFile: 'scripts/v20-armies.js', definitionFile: 'src/balance-designs-v20-armies.js' };
const sha = x => createHash('sha256').update(typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function ordinary(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Use ordinary army-panel files and directories.');
}
function atomic(file, value) {
  if (fs.existsSync(file)) ordinary(file);
  const temporary = `${file}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx');
    fs.writeFileSync(fd, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
    fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    renameWithRetrySync(temporary, file);
  } finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function controls(signals, input) {
  const controller = new AbortController(); let mode = null;
  const stop = () => { mode = 'now'; controller.abort(); };
  const keys = value => { for (const key of String(value).toLowerCase()) {
    if (['q', '\u0003'].includes(key)) stop();
    else if (key === 'g' && mode !== 'now') mode = 'game';
    else if (key === 'p' && !mode) mode = 'pair';
  } };
  signals.on('SIGINT', stop); signals.on('SIGTERM', stop);
  const active = Boolean(input?.isTTY), previous = input?.isRaw;
  if (active) { input.setRawMode?.(true); input.resume(); input.on('data', keys); }
  return { signal: controller.signal, stop, mode: () => mode, close() {
    signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop);
    if (active) { input.removeListener('data', keys); input.setRawMode?.(Boolean(previous)); input.pause(); }
  } };
}
function validateOutput(root, repair = false) {
  ordinary(root, true);
  const names = new Set([OWNER, MANIFEST, LOCK, 'runtime', 'profiles', 'preflight.json', 'games.jsonl', 'progress.json', 'report.json', 'report.md', 'matrix.csv', 'cells.csv']);
  for (const name of fs.readdirSync(root)) {
    if (/^(?:army-runtime\.json|army-panel\.json|preflight\.json|progress\.json|report\.(?:json|md)|matrix\.csv|cells\.csv)\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.tmp$/.test(name)) {
      ordinary(path.join(root, name));
      if (repair) fs.unlinkSync(path.join(root, name));
      continue;
    }
    if (!names.has(name) && !/^recovered-tail-[a-f0-9]{64}\.bin$/.test(name)) throw new Error('Foreign army-panel output file.');
    ordinary(path.join(root, name), ['runtime', 'profiles'].includes(name));
  }
}
function materializeProfiles(root, plan, create) {
  const folder = path.join(root, 'profiles'); if (create) fs.mkdirSync(folder);
  ordinary(folder, true);
  const names = plan.groups.map(group => group.id + '.ini').sort();
  if (!create && !isDeepStrictEqual(fs.readdirSync(folder).sort(), names)) throw new Error('Army profile inventory changed.');
  for (const group of plan.groups) {
    const file = path.join(folder, group.id + '.ini');
    if (create) fs.writeFileSync(file, group.profile.config, { flag: 'wx' });
    ordinary(file); if (fs.readFileSync(file, 'utf8') !== group.profile.config) throw new Error('Army profile changed.');
  }
}
function recoverTail(file, repair) {
  if (!fs.existsSync(file)) return 0;
  ordinary(file); const length = fs.statSync(file).size; if (!length) return 0;
  const fd = fs.openSync(file, repair ? 'r+' : 'r');
  try {
    const last = Buffer.alloc(1); fs.readSync(fd, last, 0, 1, length - 1); if (last[0] === 10) return 0;
    let offset = length, boundary = -1;
    while (offset > 0 && length - offset < 4 * 1024 * 1024) {
      const start = Math.max(0, offset - 65536), chunk = Buffer.alloc(offset - start);
      fs.readSync(fd, chunk, 0, chunk.length, start); const newline = chunk.lastIndexOf(10);
      if (newline >= 0) { boundary = start + newline + 1; break; } offset = start;
    }
    if (boundary < 0) { if (offset) throw new Error('Army journal has an oversized incomplete record.'); boundary = 0; }
    if (!repair) throw new Error('Army journal has an incomplete tail; resume the owner first.');
    const tail = Buffer.alloc(length - boundary); fs.readSync(fd, tail, 0, tail.length, boundary);
    const backup = path.join(path.dirname(file), `recovered-tail-${sha(tail)}.bin`);
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, tail, { flag: 'wx' });
    else { ordinary(backup); if (!fs.readFileSync(backup).equals(tail)) throw new Error('Army tail backup changed.'); }
    fs.ftruncateSync(fd, boundary); fs.fsyncSync(fd); return tail.length;
  } finally { fs.closeSync(fd); }
}
function ruleCache(plan, makeRules) {
  const cache = new Map();
  return async id => {
    if (!cache.has(id)) {
      const group = plan.groups.find(row => row.id === id); if (!group) throw new Error('Unknown army profile.');
      cache.set(id, Promise.resolve(makeRules({ profile: group.profile })));
      while (cache.size > 4) cache.delete(cache.keys().next().value);
    }
    const pending = cache.get(id); cache.delete(id); cache.set(id, pending);
    try { return await pending; } catch (error) { if (cache.get(id) === pending) cache.delete(id); throw error; }
  };
}
async function readJournal(root, manifest, statistics, rulesFor, { repairTail = false, validate = gameApi.validateRecord } = {}) {
  const file = path.join(root, 'games.jsonl'), tailBytes = recoverTail(file, repairTail);
  let records = 0, timedGames = 0, totalFinalizedMs = 0;
  if (!fs.existsSync(file)) return { records, timedGames, totalFinalizedMs, tailBytes };
  const stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 65536 });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!line || Buffer.byteLength(line) > 4 * 1024 * 1024) throw new Error('Invalid army journal line.');
      const row = JSON.parse(line), game = plans.getGame(manifest.plan, row.id);
      if (game.caseIndex >= manifest.targetOpenings) throw new Error('Army journal exceeds its declared case coverage.');
      if (row.attempt !== statistics.attempt(game.pairIndex, game.caseIndex, game.aColor) + 1) throw new Error('Army journal repeats, skips or reorders an attempt.');
      await validate(row, { manifest, game, rules: await rulesFor(game.groupId) }); statistics.apply(row); records++;
      if (['completed', 'truncated'].includes(row.status) && Number.isFinite(row.durationMs)) { timedGames++; totalFinalizedMs += row.durationMs; }
    }
  } finally { lines.close(); stream.destroy(); }
  return { records, timedGames, totalFinalizedMs, tailBytes };
}
function progress(manifest, statistics, timing) {
  const value = statistics.progress(), meanGameMs = timing.timedGames ? timing.totalFinalizedMs / timing.timedGames : null;
  return { ...value, records: timing.records, meanGameMs,
    roughRemainingMs: meanGameMs === null ? null : (value.scheduledGames - value.finalizedGames) * meanGameMs / manifest.jobs,
    timingScope: 'Mean finalized-game wall duration; rough remaining time excludes preflight, pauses and report work.' };
}
function writeReport(root, manifest, statistics, timing) {
  const report = { ...statistics.report(), runId: manifest.runId, planHash: manifest.planHash, engineSha256: manifest.engineSha256,
    ...progress(manifest, statistics, timing) };
  atomic(path.join(root, 'progress.json'), progress(manifest, statistics, timing));
  atomic(path.join(root, 'report.json'), report); atomic(path.join(root, 'report.md'), statsApi.renderMarkdown(report));
  atomic(path.join(root, 'matrix.csv'), statsApi.renderCSV(report)); atomic(path.join(root, 'cells.csv'), statsApi.renderCellsCSV(report)); return report;
}
async function preflight({ root, manifest, rulesFor, enginePath, Engine, signal, log }) {
  const expected = { planHash: manifest.planHash, engineSha256: manifest.engineSha256,
    profiles: manifest.plan.groups.map(group => ({ id: group.id, hash: group.profile.hash })) };
  const file = path.join(root, 'preflight.json');
  if (fs.existsSync(file)) { ordinary(file); const receipt = read(file);
    if (receipt.complete && isDeepStrictEqual(receipt.identity, expected)) { log('Reusing the matching native profile preflight receipt.'); return; } }
  for (const group of manifest.plan.groups) {
    if (signal?.aborted) throw Object.assign(new Error('Army preflight cancelled.'), { name: 'AbortError' });
    const engine = new Engine({ path: enginePath, variantPath: path.join(root, 'profiles', group.id + '.ini'),
      variant: group.profile.variant, options: { skill: 20, threads: 1, hash: 32 } });
    try { await engine.start({ signal }); await gameApi.preflightProfile({ group, rules: await rulesFor(group.id), engine, signal, log }); }
    finally { await engine.close(); }
  }
  atomic(file, { identity: expected, complete: true,
    scope: 'Native movement/value probes for every shared profile. Actual army prefixes are checked before each game; no exhaustive all-pair opening preflight is claimed.' });
}
async function runStudy(options, dependencies = {}) {
  const { enginePath, overlaySha256, log = console.log, signals = process, input = process.stdin,
    buildPlan = plans.buildPlan, Engine = UciEngine, makeRules = createGatedRules, check = preflight, play = gameApi.playGame } = dependencies;
  const plan = buildPlan(), root = path.resolve(options.out || options.resume || options.report);
  validateOutput(root, !options.report); let manifest;
  if (options.out) {
    manifest = { schemaVersion: 1, format: FORMAT, runId: randomUUID(), createdAt: new Date().toISOString(), jobs: options.jobs || 3,
      engineSha256: sha(fs.readFileSync(enginePath)), overlaySha256, planHash: sha(plan), targetOpenings: options.openings || 1, plan };
    if (!plans.TARGETS.includes(manifest.targetOpenings)) throw new Error('Choose a declared total case target.');
    atomic(path.join(root, MANIFEST), manifest); materializeProfiles(root, plan, true);
  } else {
    ordinary(path.join(root, MANIFEST)); manifest = read(path.join(root, MANIFEST));
    if (manifest.schemaVersion !== 1 || manifest.format !== FORMAT || manifest.planHash !== sha(plan)
      || !isDeepStrictEqual(manifest.plan, plan) || manifest.overlaySha256 !== overlaySha256
      || !plans.TARGETS.includes(manifest.targetOpenings) || !Number.isInteger(manifest.jobs) || manifest.jobs < 1 || manifest.jobs > 16) throw new Error('Army runtime or declaration changed.');
    materializeProfiles(root, plan, false);
  }
  if (!options.report && sha(fs.readFileSync(enginePath)) !== manifest.engineSha256) throw new Error('Resume requires the original engine executable.');
  const target = options.openings || manifest.targetOpenings;
  if (!plans.TARGETS.includes(target) || target < manifest.targetOpenings) throw new Error('Only extend to a declared total case target.');
  if (options.report && target !== manifest.targetOpenings) throw new Error('Extend coverage with --resume, not --report.');
  const statistics = statsApi.createStatistics(plan, target), rulesFor = ruleCache(plan, makeRules);
  log('Replaying durable army histories before reporting or resuming.');
  const timing = await readJournal(root, manifest, statistics, rulesFor, { repairTail: !options.report, validate: dependencies.validate || gameApi.validateRecord });
  if (manifest.targetOpenings !== target) { manifest = { ...manifest, targetOpenings: target }; atomic(path.join(root, MANIFEST), manifest); }
  if (options.report) return { report: writeReport(root, manifest, statistics, timing), out: root };
  const control = controls(signals, input); let failure, cursor = 0, claimed = 0, sinceReport = 0;
  const pairs = [...plan.pairs].sort((a, b) => a.groupId.localeCompare(b.groupId) || a.index - b.index);
  function next() {
    if (control.mode() || options.stopAfterPairs && claimed >= options.stopAfterPairs) return null;
    while (cursor < target * pairs.length) {
      const ordinal = cursor++, pair = pairs[ordinal % pairs.length], caseIndex = Math.floor(ordinal / pairs.length);
      const games = ['w', 'b'].map(color => plans.describeGame(plan, pair.index, caseIndex, color))
        .filter(game => !statistics.isFinal(pair.index, caseIndex, game.aColor));
      if (games.length) { claimed++; return { pair, games }; }
    }
    return null;
  }
  try {
    writeReport(root, manifest, statistics, timing);
    if (!control.signal.aborted) await check({ root, manifest, rulesFor, enginePath, Engine, signal: control.signal, log });
    async function worker(number) {
      let engine, groupId;
      try {
        while (true) {
          const item = next(); if (!item) break;
          if (groupId !== item.pair.groupId) {
            await engine?.close(); groupId = item.pair.groupId;
            const group = plan.groups.find(row => row.id === groupId);
            engine = new Engine({ path: enginePath, variantPath: path.join(root, 'profiles', groupId + '.ini'),
              variant: group.profile.variant, options: { skill: 20, threads: 1, hash: 32 } }); await engine.start({ signal: control.signal });
          }
          for (const game of item.games) {
            if (control.mode() === 'now' || control.mode() === 'game') break;
            const attempt = statistics.attempt(game.pairIndex, game.caseIndex, game.aColor) + 1;
            log(`[worker ${number + 1}] Starting ${game.id}: ${plan.armies[item.pair.a].label} versus ${plan.armies[item.pair.b].label}; A is ${game.aColor === 'w' ? 'White' : 'Black'}.`);
            const row = await play({ manifest, game, rules: await rulesFor(groupId), engine, attempt, signal: control.signal });
            const fd = fs.openSync(path.join(root, 'games.jsonl'), 'a');
            try { fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
            statistics.apply(row); timing.records++;
            if (['completed', 'truncated'].includes(row.status) && Number.isFinite(row.durationMs)) { timing.timedGames++; timing.totalFinalizedMs += row.durationMs; }
            sinceReport++;
            if (sinceReport % 10 === 0) atomic(path.join(root, 'progress.json'), progress(manifest, statistics, timing));
            if (sinceReport >= 1000) { writeReport(root, manifest, statistics, timing); sinceReport = 0; }
            const state = statistics.progress();
            const winner = row.result === '1/2-1/2' ? 'draw' : row.result === '*' ? 'unscored'
              : plan.armies[row.result === (game.aColor === 'w' ? '1-0' : '0-1') ? item.pair.a : item.pair.b].label + ' won';
            log(`[worker ${number + 1}] Finished ${game.id}: ${row.result} (${row.reason}); ${winner}; ${state.finalizedGames}/${state.scheduledGames} finalized.`);
            if (row.status === 'error') { failure = new Error('Army panel paused after an engine/rules error; resume retries unscored attempts.'); control.stop(); break; }
          }
        }
      } catch (error) { if (!control.signal.aborted) { failure ||= error; control.stop(); } }
      finally { await engine?.close(); }
    }
    await Promise.all(Array.from({ length: manifest.jobs }, (_, number) => worker(number)));
    const report = writeReport(root, manifest, statistics, timing); if (failure) throw failure;
    return { out: root, report, stopped: Boolean(control.mode()) || Boolean(options.stopAfterPairs) };
  } catch (error) {
    if (error.name !== 'AbortError' || !control.signal.aborted) throw error;
    return { out: root, report: writeReport(root, manifest, statistics, timing), stopped: true };
  } finally { control.close(); writeReport(root, manifest, statistics, timing); }
}
function owned(root) {
  ordinary(root, true); ordinary(path.join(root, OWNER)); const owner = read(path.join(root, OWNER));
  if (owner.schemaVersion !== 1 || owner.format !== FORMAT || !/^runtime\/[a-z0-9-]+$/.test(owner.directory || '')) throw new Error('Keep the complete owned army-panel directory.');
  ordinary(path.join(root, 'runtime'), true);
  if (!isDeepStrictEqual(fs.readdirSync(path.join(root, 'runtime')), [path.basename(owner.directory)])) throw new Error('Army panel contains a foreign owned runtime.');
  const overlay = openResearchOverlay({ directory: path.join(root, owner.directory), manifestSha256: owner.manifestSha256 });
  if (overlay.manifest.name !== OVERLAY.name || overlay.manifest.entryFile !== OVERLAY.entryFile || overlay.manifest.definitionFile !== OVERLAY.definitionFile) throw new Error('This output belongs to another experiment.');
  return overlay;
}
async function execute(options, dependencies = {}) {
  const { sourceRoot = ROOT, enginePath, log = console.log } = dependencies;
  if (options.check) {
    const overlay = ensureGatedOverlay({ root: sourceRoot, ...OVERLAY });
    const api = require(path.join(overlay.directory, 'scripts/balance/v20-army-run'));
    const plan = require(path.join(overlay.directory, 'scripts/balance/v20-army-plan')).buildPlan();
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-army-check-'));
    try { materializeProfiles(temp, plan, true); await api.preflight({ root: temp,
      manifest: { plan, planHash: sha(plan), engineSha256: sha(fs.readFileSync(enginePath)) },
      rulesFor: api.ruleCache(plan, require(path.join(overlay.directory, 'scripts/balance/grant-gating')).createGatedRules),
      Engine: UciEngine, enginePath, log }); return { checked: true, armies: plan.armies.length, gamesPerCase: plan.gamesPerCase }; }
    finally { fs.rmSync(temp, { recursive: true, force: true }); }
  }
  const root = path.resolve(options.out || options.resume || options.report);
  if (options.out) fs.mkdirSync(root, { recursive: true }); ordinary(root, true);
  const unlock = acquireLock(root, FORMAT, LOCK);
  try {
    let overlay;
    if (options.out) {
      if (fs.readdirSync(root).some(name => name !== LOCK)) throw new Error('Use a new empty army-panel directory.');
      overlay = ensureGatedOverlay({ root: sourceRoot, ...OVERLAY, cacheDirectory: path.join(root, 'runtime') });
      atomic(path.join(root, OWNER), { schemaVersion: 1, format: FORMAT,
        directory: path.relative(root, overlay.directory).split(path.sep).join('/'), manifestSha256: overlay.manifestSha256 });
    } else overlay = owned(root);
    const api = require(path.join(overlay.directory, 'scripts/balance/v20-army-run'));
    return await api.runStudy(options, { ...dependencies, overlaySha256: overlay.manifestSha256 });
  } finally { unlock(); }
}
module.exports = { FORMAT, ROOT, OWNER, MANIFEST, LOCK, OVERLAY, atomic, controls, materializeProfiles, validateOutput, recoverTail,
  readJournal, ruleCache, progress, writeReport, preflight, runStudy, owned, execute };
