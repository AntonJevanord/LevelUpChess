#!/usr/bin/env node
'use strict';

// Versioned, variant-aware bridge from mate-hanger nominations to the v3
// practical mate screen. It never rewrites the owned Pegasus collection or
// older screening runs.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { loadPuzzleSources } = require('./puzzles/sources');
const { MultiPVEngine } = require('./puzzles/multipv-uci');
const { assertCompatibleEngineHash } = require('./puzzles/native-parity');
const { renameWithRetrySync } = require('./balance/files');
const { acquireLock } = require('./balance/storage');
const screen = require('./puzzles/practical/hanger-screen-v1');

const ROOT = path.resolve(__dirname, '..');
const FORMAT = 'levelup-mate-hanger-screen-run-001';
const OWNER = 'hanger-screen.json', INPUT = 'candidates.jsonl', JOURNAL = 'results.jsonl';
const DEFAULTS = Object.freeze({ nodes: 250000, depth: 14 });
const IMPLEMENTATION_FILES = [
  'scripts/screen-hanger-mates.js', 'scripts/puzzles/practical/hanger-screen-v1.js',
  'scripts/puzzles/practical/mate-screen-v3.js', 'scripts/puzzles/practical/mate-screen-v2.js',
  'scripts/puzzles/practical/mate-screen.js', 'scripts/puzzles/practical/tactical-scan.js',
  'scripts/puzzles/practical/engine.js', 'scripts/puzzles/multipv-uci.js',
  'scripts/puzzles/mining-sources.js', 'scripts/puzzles/mate-proof.js',
  'scripts/puzzles/native-parity.js', 'scripts/puzzles/sources.js',
  'scripts/puzzles/collection-sources.js', 'scripts/puzzles/collection-run.js',
  'scripts/balance/uci.js', 'scripts/balance/files.js', 'scripts/balance/storage.js',
  'src/gated-fen.js', 'src/profile-fen.js',
];
const HELP = `Screen mate-hanger nominations with captured variant rules

  npm.cmd run puzzles:screen:hanger -- --source puzzle-results/pegasus-source --input puzzle-results/mate-hanger-pegasus/hanger-test-expansive.jsonl --out puzzle-results/pegasus-hanger-screen
  npm.cmd run puzzles:screen:hanger -- --resume puzzle-results/pegasus-hanger-screen

Options: --engine PATH, --nodes N (default 250000), --depth N (default 14),
--limit N (pause after N new positions), --check (validate input and replay,
without an engine or output). Ctrl+C preserves completed journal rows.

The source folder must be inactive and the output must be separate from it.
Screens are practical mate candidates, not verified puzzle-pack entries.
`;
const sha = screen.sha;

function parseArgs(args) {
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) return { help: true };
  const options = { ...DEFAULTS }, seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (!['--source', '--input', '--out', '--resume', '--engine', '--nodes', '--depth', '--limit', '--check'].includes(flag)
      || seen.has(flag)) throw new Error('Unknown or repeated hanger-screen option; see --help.');
    seen.add(flag);
    if (flag === '--check') { options.check = true; continue; }
    const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`);
    const key = flag.slice(2);
    if (['nodes', 'depth', 'limit'].includes(key)) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new Error(`Invalid ${flag}.`);
      options[key] = Number(value);
    } else options[key] = path.resolve(value);
  }
  if (options.nodes > 100000000 || options.depth > 64) throw new Error('Invalid hanger-screen search budget.');
  if (options.resume) {
    if ([...seen].some(flag => !['--resume', '--limit', '--engine'].includes(flag))) throw new Error('Resume retains source, input and search budgets.');
  } else if (!options.source || !options.input || Boolean(options.out) === Boolean(options.check)) {
    throw new Error('Choose --source and --input, plus exactly one of --out or --check.');
  }
  if (options.check && (options.limit || options.engine || seen.has('--nodes') || seen.has('--depth'))) {
    throw new Error('--check only validates the source and candidates; omit engine and budgets.');
  }
  return options;
}

function inside(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}
function assertOutput(out, sourceRoot, input, resume) {
  out = path.resolve(out);
  if (inside(sourceRoot, out) || inside(out, sourceRoot) || inside(out, input) || inside(input, out)) {
    throw new Error('Keep the hanger-screen output separate from the source and input.');
  }
  if (!resume && fs.existsSync(out) && fs.readdirSync(out).length) throw new Error('Choose a new empty hanger-screen output folder.');
  if (resume && !fs.existsSync(path.join(out, OWNER))) throw new Error('The hanger-screen output has no owner.');
  return out;
}
function implementation() {
  return IMPLEMENTATION_FILES.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) }));
}
function sourceIdentity(source) {
  return { root: source.root, files: source.files.map(file => ({ file: file.file,
    ...(file.absent ? { absent: true } : { sha256: file.sha256 }) })) };
}
function writeAtomic(directory, name, data) {
  const temp = path.join(directory, `.${name}.${randomUUID()}.tmp`), target = path.join(directory, name);
  try { fs.writeFileSync(temp, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    renameWithRetrySync(temp, target);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function appendRow(out, body, ownerHash) {
  const record = { ...body, ownerHash }, row = { ...record, hash: sha(record) };
  const fd = fs.openSync(path.join(out, JOURNAL), 'a');
  try { fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return row;
}
function readRows(out, owner, candidates) {
  const file = path.join(out, JOURNAL); if (!fs.existsSync(file)) return [];
  const bytes = fs.readFileSync(file), cut = bytes.lastIndexOf(10) + 1, tail = bytes.subarray(cut);
  const rows = bytes.subarray(0, cut).toString('utf8').split('\n').filter(Boolean).map(JSON.parse);
  const validate = (row, index) => {
    const { hash, ...body } = row;
    if (sha(body) !== hash || row.ownerHash !== owner.hash || row.index !== index
      || row.candidateId !== owner.selection[index]
      || !isDeepStrictEqual(row.nomination, candidates[index])) throw new Error('Changed hanger-screen journal row.');
  };
  if (rows.length > candidates.length) throw new Error('Hanger-screen journal has too many rows.');
  rows.forEach(validate);
  if (tail.length) {
    let whole;
    try { whole = JSON.parse(tail.toString('utf8')); } catch { /* incomplete append */ }
    if (whole) {
      validate(whole, rows.length);
      rows.push(whole);
      const fd = fs.openSync(file, 'a');
      try { fs.writeFileSync(fd, '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    } else {
      const name = `interrupted-tail-${sha(tail)}.bin`, backup = path.join(out, name);
      if (fs.existsSync(backup)) { if (!fs.readFileSync(backup).equals(tail)) throw new Error('Changed hanger-screen interrupted tail.'); }
      else fs.writeFileSync(backup, tail, { flag: 'wx' });
      fs.truncateSync(file, cut);
    }
  }
  return rows;
}

async function run(options, { loadSources = loadPuzzleSources, Engine = MultiPVEngine,
  resolveEngine = () => require('./generate-puzzles').resolveEngine(), log = console.log } = {}) {
  const resume = Boolean(options.resume), out = resume ? options.resume : options.out;
  let owner, bytes, source, candidates;
  if (resume) {
    owner = JSON.parse(fs.readFileSync(path.join(out, OWNER), 'utf8'));
    const { hash, ...body } = owner;
    if (owner.format !== FORMAT || sha(body) !== hash) throw new Error('Changed hanger-screen owner.');
    bytes = fs.readFileSync(path.join(out, INPUT));
    if (sha(bytes) !== owner.inputSha256) throw new Error('Changed hanger-screen copied input.');
    source = loadSources(owner.source.root); source.verify();
    if (!isDeepStrictEqual(sourceIdentity(source), owner.source) || !isDeepStrictEqual(implementation(), owner.implementation)) {
      throw new Error('Hanger-screen source or implementation changed; preserve this output.');
    }
  } else {
    bytes = fs.readFileSync(options.input);
    source = loadSources(options.source); source.verify();
  }
  candidates = screen.parseCandidates(bytes);
  const ids = candidates.map((row, index) => sha([index, row]));
  if (resume && !isDeepStrictEqual(ids, owner.selection)) throw new Error('Hanger-screen candidate selection changed.');
  const games = screen.indexSourceGames(source), rulesCache = new Map();
  if (options.check) {
    for (const row of candidates) await screen.bindCandidate(row, games, rulesCache);
    source.verify(); log(`Validated ${candidates.length} mate-hanger setup moves and source histories; no engine or output.`);
    return { checked: true, positions: candidates.length };
  }
  const root = assertOutput(out, source.root, resume ? owner.inputSourcePath : options.input, resume);
  const enginePath = options.engine || (resume ? owner.engine.path : resolveEngine());
  const engineSha256 = sha(fs.readFileSync(enginePath)); assertCompatibleEngineHash(engineSha256);
  if (resume) {
    if (engineSha256 !== owner.engine.sha256) throw new Error('Hanger-screen engine binary changed.');
  } else {
    const body = { schemaVersion: 1, format: FORMAT, createdAt: new Date().toISOString(),
      source: sourceIdentity(source), inputSourcePath: path.resolve(options.input), inputSha256: sha(bytes),
      selection: ids, settings: { nodes: options.nodes ?? DEFAULTS.nodes, depth: options.depth ?? DEFAULTS.depth },
      engine: { path: enginePath, sha256: engineSha256 }, implementation: implementation(),
      scope: 'Variant-aware practical mate screening of Lichess-style defender setup moves; not an all-defense puzzle proof.' };
    owner = { ...body, hash: sha(body) };
  }
  fs.mkdirSync(root, { recursive: true });
  const unlock = acquireLock(root, owner.hash, '.hanger-screen.lock');
  let rows = [], engine, activeProfile, state = 'running', error, failedIndex, temporary;
  function report() {
    const counts = {};
    for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
    const value = { format: FORMAT, ownerHash: owner.hash, state, total: candidates.length,
      completed: rows.length, remaining: candidates.length - rows.length, counts,
      supported: rows.filter(row => row.screen.policyEligible).length,
      ...(failedIndex !== undefined ? { failedIndex } : {}), ...(error ? { error } : {}), scope: owner.scope };
    writeAtomic(root, 'report.json', value); return value;
  }
  try {
    if (!resume) {
      fs.writeFileSync(path.join(root, INPUT), bytes, { flag: 'wx' });
      fs.writeFileSync(path.join(root, OWNER), JSON.stringify(owner, null, 2) + '\n', { flag: 'wx' });
    }
    rows = readRows(root, owner, candidates);
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-hanger-screen-'));
    let added = 0;
    for (let index = rows.length; index < candidates.length; index++) {
      if (options.signal?.aborted || options.limit !== undefined && added >= options.limit) { state = 'paused'; return report(); }
      failedIndex = index; const candidate = candidates[index];
      const binding = await screen.bindCandidate(candidate, games, rulesCache);
      if (activeProfile !== binding.profile.hash) {
        await engine?.close(); engine = undefined;
        const ini = path.join(temporary, binding.profile.hash + '.ini');
        fs.writeFileSync(ini, binding.profile.config);
        engine = new Engine({ path: enginePath, variantPath: ini, variant: binding.profile.variant,
          options: { skill: 20, threads: 1, hash: 32, timeoutMs: 180000 } });
        await engine.start({ signal: options.signal }); activeProfile = binding.profile.hash;
      }
      await engine.newGame({ signal: options.signal });
      log(`${index + 1}/${candidates.length}: ${candidate.gameId}, ply ${candidate.ply}, setup ${candidate.setupMove}.`);
      const screened = await screen.screenCandidate({ candidate, binding,
        analyze: query => engine.searchMultiPV(query), perft: query => engine.perft(query),
        nodes: owner.settings.nodes, depth: owner.settings.depth, signal: options.signal });
      if (options.signal?.aborted) { state = 'paused'; return report(); }
      const row = appendRow(root, { index, candidateId: ids[index], nomination: candidate,
        status: screened.status, screen: screened }, owner.hash);
      rows.push(row); added++; failedIndex = undefined; report();
      log(`  ${row.status}; ${row.engineSearches ?? row.screen.engineSearches} engine searches.`);
    }
    source.verify(); state = 'complete'; return report();
  } catch (cause) {
    state = cause.name === 'AbortError' || options.signal?.aborted ? 'paused' : 'error';
    error = state === 'error' ? cause.message : undefined;
    report(); if (state === 'paused') return { stopped: true, out: root }; throw cause;
  } finally {
    try { await engine?.close(); } finally {
      if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
      unlock();
    }
  }
}

async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), stop = () => controller.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try { return await run({ ...options, signal: controller.signal }, { ...dependencies, log }); }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
if (require.main === module) main().catch(error => { console.error('Mate-hanger screening:', error.message); process.exitCode = 1; });
module.exports = { FORMAT, OWNER, INPUT, JOURNAL, HELP, parseArgs, inside, assertOutput, implementation,
  sourceIdentity, appendRow, readRows, run, main };
