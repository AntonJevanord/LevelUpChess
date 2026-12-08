'use strict';

// A bounded source-position screening experiment, not a puzzle generator.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { planMiningGames, candidatesForMiningGame } = require('./mining-sources');
const { sourceReceipt } = require('./generate');
const { acquireLock } = require('../balance/storage');
const { renameWithRetrySync } = require('../balance/files');
const { nativeParity, assertCompatibleEngineHash } = require('./native-parity');
const { MultiPVEngine, selectCoherentDepth, exactCentipawnGap } = require('./multipv-uci');
const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-puzzle-multipv-probe-001';
const DEFAULTS = Object.freeze({ maxGames: 24, maxPositions: 24, nodes: 80000 });
const FILES = ['scripts/puzzle-multipv-probe.js', 'scripts/puzzles/multipv-probe.js', 'scripts/puzzles/multipv-uci.js',
  'scripts/puzzles/sources.js', 'scripts/puzzles/mining-sources.js', 'scripts/puzzles/native-parity.js',
  'scripts/balance/uci.js', 'scripts/balance/storage.js', 'scripts/balance/files.js', 'scripts/puzzles/generate.js'];
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const outputJSON = value => JSON.stringify(value, null, 2) + '\n';
const cohortFor = game => game.record.cohortId || game.context.identity.cohort || 'unspecified';

function atomicWrite(directory, name, content) {
  const target = path.join(directory, name), temporary = path.join(directory, `.${name}.${randomUUID()}.tmp`);
  if (fs.existsSync(target) && (!fs.lstatSync(target).isFile() || fs.lstatSync(target).isSymbolicLink())) throw new Error('Refusing a linked probe output.');
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx'); fs.writeFileSync(fd, content); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    renameWithRetrySync(temporary, target);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function validateSettings(settings) {
  if (Object.keys(settings).sort().join(',') !== 'maxGames,maxPositions,nodes'
    || !Number.isSafeInteger(settings.maxGames) || settings.maxGames < 1 || settings.maxGames > 128
    || !Number.isSafeInteger(settings.maxPositions) || settings.maxPositions < 1 || settings.maxPositions > settings.maxGames
    || !Number.isSafeInteger(settings.nodes) || settings.nodes < 1000 || settings.nodes > 1000000) {
    throw new Error('Use 1–128 games, 1–maxGames positions and 1,000–1,000,000 native nodes.');
  }
}

function cohortOrder(games) {
  const groups = new Map();
  for (const game of [...games].sort((a, b) => a.id.localeCompare(b.id))) {
    const cohort = cohortFor(game); if (!groups.has(cohort)) groups.set(cohort, []); groups.get(cohort).push(game);
  }
  const keys = [...groups.keys()].sort(), result = [];
  for (let index = 0; ; index++) {
    let added = false;
    for (const key of keys) if (groups.get(key)[index]) { result.push(groups.get(key)[index]); added = true; }
    if (!added) return result;
  }
}

async function prepare(sources, settings = DEFAULTS, signal) {
  validateSettings(settings); sources.forEach(source => source.verify());
  const ordered = cohortOrder(planMiningGames(sources, Number.MAX_SAFE_INTEGER)).slice(0, settings.maxGames);
  const candidates = [], profiles = new Map(), runtime = new Map();
  for (const game of ordered) {
    if (candidates.length >= settings.maxPositions) break;
    const found = await candidatesForMiningGame(game, { maxMoves: 3, positionsPerGame: 1, requireVariant: true }, signal);
    if (!found.length) continue;
    const c = found[0], { context, record } = game;
    const board = c.rules.createBoard(c.fen);
    let annotation;
    try {
      const moves = board.moves(), previous = record.moves[c.ply - 1], afterCapture = c.signals.includes('after-capture');
      const recaptures = afterCapture ? moves.filter(move => move.slice(2, 4) === previous.slice(2, 4) && board.san(move).includes('x')) : [];
      annotation = { rootInCheck: Boolean(board.isCheck?.()), afterRecordedCapture: afterCapture,
        previousMove: previous, previousCaptureSquare: afterCapture ? previous.slice(2, 4) : null,
        legalRecaptures: recaptures, legalMoves: moves.length,
        contextOnly: 'Check, capture and recapture annotations are not evidence of a tactic or grounds for automatic rejection.' };
    } finally { board.dispose(); }
    const position = { id: c.id, gameId: record.id, miningGameId: game.id, cohort: cohortFor(game),
      profileHash: context.profile.hash, variant: context.profile.variant, initialFen: record.startFen,
      initialMoves: record.moves.slice(0, c.ply), fen: c.fen, ply: c.ply, solverColor: c.solverColor,
      signals: c.signals, annotation, source: { ...context.identity, attempt: record.attempt },
      armOrder: candidates.length % 2 ? [3, 1] : [1, 3] };
    profiles.set(context.profile.hash, { hash: context.profile.hash, variant: context.profile.variant, config: context.profile.config });
    candidates.push(position); runtime.set(c.id, c);
  }
  if (!candidates.length) throw new Error('No nonterminal variant-present source positions were available.');
  const declaration = { format: FORMAT, settings: { ...settings },
    engineOptions: { skill: 20, threads: 1, hashMb: 32, timeoutMs: 60000 }, arms: [1, 3],
    sampling: 'One broadly sampled variant-present recorded position per selected game, with hash-ranked games round-robin across available cohorts. No outcome or engine score filtering.',
    nodePolicy: 'Each arm receives the same total native node budget. MultiPV 3 divides its search effort across lines; it is not three equally strong single-line searches.',
    sources: sourceReceipt(sources), profiles: [...profiles.values()].sort((a, b) => a.hash.localeCompare(b.hash)), positions: candidates };
  sources.forEach(source => source.verify());
  // Persist the exact JSON representation: optional source fields must not
  // become an undefined-versus-absent mismatch on a later resume.
  return { declaration: JSON.parse(JSON.stringify(declaration)), runtime };
}

function implementations() {
  return FILES.map(file => ({ file, sha256LF: sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) }));
}
function assertOutput(sources, selected, resume) {
  const out = path.resolve(selected); let ancestor = out;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const canonical = path.join(fs.realpathSync(ancestor), path.relative(ancestor, out));
  const inside = (a, b) => a === b || b.startsWith(a + path.sep);
  for (const source of sources) {
    const sourceRoot = fs.realpathSync(source.root);
    if (inside(sourceRoot, canonical) || inside(canonical, sourceRoot)) throw new Error('Keep probe output separate from every owned source.');
  }
  if (!fs.existsSync(out)) { if (resume) throw new Error('Probe output does not exist.'); return out; }
  if (!fs.lstatSync(out).isDirectory() || fs.lstatSync(out).isSymbolicLink()) throw new Error('Use an ordinary probe directory.');
  const names = fs.readdirSync(out);
  if (!resume && names.length) throw new Error('Choose a new/empty probe directory, or resume its owned output.');
  for (const name of names) {
    if (!['probe.json', 'positions.jsonl', 'report.json', 'report.md', '.multipv-probe.lock', '.multipv-probe.lock.reclaim'].includes(name)
      && !/^interrupted-tail\.[a-f0-9]{64}\.txt$/.test(name)
      && !/^\.(?:probe\.json|report\.json|report\.md)\.[a-f0-9-]+\.tmp$/.test(name)) throw new Error('Foreign file in probe output.');
    const stat = fs.lstatSync(path.join(out, name)); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Linked or foreign probe output.');
  }
  return out;
}
function append(file, text) { const fd = fs.openSync(file, 'a'); try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
function journal(out, owner, repair = false) {
  const file = path.join(out, 'positions.jsonl'); if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file), text = raw.toString('utf8'), lines = text.split('\n');
  const tail = lines.pop();
  if (tail) {
    let valid = true; try { JSON.parse(tail); } catch { valid = false; }
    if (valid) { lines.push(tail); if (repair) append(file, '\n'); }
    else {
      if (!repair) throw new Error('An interrupted journal tail needs owned resume recovery.');
      const at = raw.lastIndexOf(10) + 1, bytes = raw.subarray(at), saved = path.join(out, `interrupted-tail.${sha(bytes)}.txt`);
      if (!fs.existsSync(saved)) fs.writeFileSync(saved, bytes, { flag: 'wx' });
      const fd = fs.openSync(file, 'r+'); try { fs.ftruncateSync(fd, at); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
  }
  const known = new Map(owner.declaration.positions.map(p => [p.id, p])), seen = new Set();
  return lines.filter(Boolean).map(line => {
    const row = JSON.parse(line), { hash, ...body } = row;
    const p = known.get(row.positionId), key = row.positionId + ':' + row.multipv;
    if (hash !== sha(body) || row.ownerHash !== owner.hash || !p || ![1, 3].includes(row.multipv) || seen.has(key)
      || row.positionHash !== sha(p) || row.search.requestedMultiPV !== row.multipv || row.search.nodeBudget !== owner.declaration.settings.nodes) throw new Error('Probe journal identity, duplicate or checksum mismatch.');
    const snapshot = selectCoherentDepth(row.search.rawLines, Math.min(row.multipv, p.annotation.legalMoves), row.search.bestmove);
    for (const key of ['complete', 'depth', 'maximumDepth', 'lines', 'finalStats', 'bestmoveConsistent', 'newerDepthIncomplete']) {
      if (!isDeepStrictEqual(snapshot[key], row.search[key])) throw new Error('Saved MultiPV transcript disagrees with its snapshot.');
    }
    if (!isDeepStrictEqual(exactCentipawnGap(snapshot), row.search.gap)) throw new Error('Saved MultiPV gap disagrees with its scores.');
    seen.add(key); return row;
  });
}

function validateLines(search, candidate) {
  const board = candidate.rules.createBoard(candidate.fen);
  try { if (!board.moves().includes(search.bestmove)) throw new Error('Native bestmove is not legal under archived source rules.'); }
  finally { board.dispose(); }
  for (const line of search.lines) {
    const game = candidate.rules.createBoard(candidate.fen);
    try { for (const move of line.pv) if (!game.push(move)) throw new Error('A native MultiPV line is illegal under archived source rules.'); }
    finally { game.dispose(); }
  }
}
function nomination(search, candidate) {
  if (search.gap.status !== 'exact-cp' || search.gap.cp < 100) return null;
  const move = search.lines[1].pv[0], board = candidate.rules.createBoard(candidate.fen);
  try {
    const previousSquare = candidate.game.record.moves[candidate.ply - 1]?.slice(2, 4);
    const recaptureAvailable = candidate.signals.includes('after-capture')
      && board.moves().some(reply => reply.slice(2, 4) === previousSquare && board.san(reply).includes('x'));
    if (!board.push(move) || board.outcome()) return null;
    return { status: 'unverified-screening-nomination', move, fenAfterMove: board.fen(),
      scoreLossCp: search.gap.cp, opponentToMove: board.turn(),
      possibleMissedRecapture: recaptureAvailable && previousSquare !== move.slice(2, 4),
      explanation: 'Second-ranked plausible engine move, not the worst legal move. No forced tactic, uniqueness, material gain or ordinary-movement relevance has been proved.' };
  } finally { board.dispose(); }
}
function report(owner, rows, stopped) {
  const byKey = new Map(rows.map(row => [row.positionId + ':' + row.multipv, row]));
  const positions = owner.declaration.positions.map(p => ({ id: p.id, gameId: p.gameId, cohort: p.cohort, ply: p.ply,
    annotation: p.annotation, results: [1, 3].map(k => byKey.get(p.id + ':' + k)).filter(Boolean) }));
  const arms = [1, 3].map(multipv => {
    const selected = rows.filter(row => row.multipv === multipv);
    return { multipv, completed: selected.length, nativeSearchMs: selected.reduce((sum, row) => sum + row.search.elapsedMs, 0),
      completeDepths: selected.filter(row => row.search.complete).length,
      unverifiedNominations: selected.filter(row => row.nomination).length };
  });
  const pairs = positions.filter(p => p.results.length === 2);
  const value = { format: FORMAT, runId: owner.runId, ownerHash: owner.hash, stopped,
    completed: rows.length, scheduled: owner.declaration.positions.length * 2, arms,
    completePositionPairs: pairs.length, bestmoveDisagreements: pairs.filter(p => p.results[0].search.bestmove !== p.results[1].search.bestmove).length,
    positions, scope: 'Screening diagnostics only. Equal total native nodes, cleared hash, counterbalanced order, Skill 20/one thread/32 MiB. No puzzle proof or human-quality claim.' };
  const md = ['# MultiPV screening probe', '', `${rows.length}/${value.scheduled} searches completed; ${pairs.length} matched positions.`, '', value.scope, '',
    owner.declaration.nodePolicy, '', '| Arm | Completed | Native search seconds | Coherent depths | Unverified nominations |', '| --- | ---: | ---: | ---: | ---: |',
    ...arms.map(a => `| MultiPV ${a.multipv} | ${a.completed} | ${(a.nativeSearchMs / 1000).toFixed(3)} | ${a.completeDepths} | ${a.unverifiedNominations} |`), '',
    '| Game / ply | Cohort | MultiPV | Complete depth | Native best move | Best–second gap (engine cp) | Context |', '| --- | --- | ---: | ---: | --- | --- | --- |'];
  for (const p of positions) for (const row of p.results) md.push(`| ${p.gameId} / ${p.ply} | ${p.cohort} | ${row.multipv} | ${row.search.depth ?? 'incomplete'} | ${row.search.bestmove} | ${row.search.gap.cp ?? row.search.gap.status} | ${[p.annotation.rootInCheck && 'in check', p.annotation.afterRecordedCapture && 'after capture', p.annotation.legalRecaptures.length && 'recapture available'].filter(Boolean).join(', ') || 'ordinary root'} |`);
  md.push('', 'Scores share the side-to-move perspective at this root. Mate scores, score bounds, mixed/incomplete depths and changed best moves are not converted into centipawn gaps. Context flags do not discard positions. Source history and all raw info lines are retained. A nomination still needs legal-history, forcedness, uniqueness, stable-goal and variant-relevance verification before it can be a puzzle.', '');
  return { value, markdown: md.join('\n') };
}

async function run({ sources, out, resume = false, settings = DEFAULTS, enginePath, signal, stopAfter }, dependencies = {}) {
  const log = dependencies.log || console.log, Engine = dependencies.Engine || MultiPVEngine;
  if (stopAfter !== undefined && (!Number.isSafeInteger(stopAfter) || stopAfter < 1 || stopAfter > 256)) throw new Error('Choose 1–256 new searches for --stop-after.');
  out = assertOutput(sources, out, resume);
  let owner;
  if (resume) { owner = JSON.parse(fs.readFileSync(path.join(out, 'probe.json'), 'utf8')); settings = owner.declaration?.settings; }
  const prepared = await prepare(sources, settings, signal);
  const engineSha256 = sha(fs.readFileSync(enginePath)); assertCompatibleEngineHash(engineSha256);
  const identity = { engineSha256, implementations: implementations(), declaration: prepared.declaration };
  if (owner) {
    const { hash, ...body } = owner;
    if (owner.format !== FORMAT || hash !== sha(body) || !isDeepStrictEqual(owner.identity, identity)
      || !isDeepStrictEqual(owner.declaration, prepared.declaration)) throw new Error('Probe source, executable, settings, code or selected positions changed. Preserve the original experiment.');
  } else {
    const body = { schemaVersion: 1, format: FORMAT, runId: randomUUID(), createdAt: new Date().toISOString(), identity, declaration: prepared.declaration };
    owner = { ...body, hash: sha(body) };
  }
  fs.mkdirSync(out, { recursive: true }); const unlock = acquireLock(out, owner.hash, '.multipv-probe.lock');
  let engine, activeHash, temporary, rows = [], stopped = false, completedThisCall = 0, journalValidated = false;
  try {
    if (!resume) atomicWrite(out, 'probe.json', outputJSON(owner));
    rows = journal(out, owner, true); journalValidated = true;
    const done = new Set(rows.map(row => row.positionId + ':' + row.multipv));
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-multipv-'));
    for (const p of prepared.declaration.positions) {
      const candidate = prepared.runtime.get(p.id), profile = candidate.game.context.profile;
      for (const multipv of p.armOrder) {
        if (done.has(p.id + ':' + multipv)) continue;
        if (signal?.aborted || stopAfter && completedThisCall >= stopAfter) { stopped = true; break; }
        if (activeHash !== profile.hash) {
          await engine?.close(); engine = undefined;
          if (!/^[a-z0-9][a-z0-9_-]*$/i.test(profile.variant)) throw new Error('Invalid probe variant name.');
          const ini = path.join(temporary, profile.variant + '.ini'); fs.writeFileSync(ini, profile.config);
          engine = new Engine({ path: enginePath, variantPath: ini, variant: profile.variant,
            options: { skill: 20, threads: 1, hash: 32, timeoutMs: 60000 } });
          await engine.start({ signal }); activeHash = profile.hash;
          if (profile.evaluation?.pieceValues) {
            const values = await engine.pieceValues({ signal });
            for (const allocation of profile.registry.allocations) {
              const prior = profile.evaluation.pieceValues[allocation.id];
              if (!prior) throw new Error('Source profile lacks a frozen native search prior.');
              for (const letter of [allocation.letter, allocation.letter.toUpperCase()]) for (const field of ['rawMg', 'captureMg', 'evalMg', 'rawEg', 'captureEg', 'evalEg']) {
                if (values.pieces[letter]?.[field] !== prior[field.endsWith('Mg') ? 'mg' : 'eg']) throw new Error('Native source search prior differs.');
              }
            }
          }
        }
        const nativeMoves = await engine.perft({ fen: p.fen, signal }), board = candidate.rules.createBoard(p.fen);
        try { if (!nativeParity({ nativeMoves, archivedMoves: board.moves(), fen: p.fen, profileHash: profile.hash }).equal) throw new Error('Native and archived probe moves disagree.'); }
        finally { board.dispose(); }
        await engine.newGame({ signal });
        log(`Probe ${rows.length + 1}/${prepared.declaration.positions.length * 2}: ${p.cohort}, ${p.gameId}, ply ${p.ply}, MultiPV ${multipv}.`);
        const search = await engine.searchMultiPV({ fen: p.initialFen, moves: p.initialMoves,
          nodes: settings.nodes, multipv, legalMoveCount: p.annotation.legalMoves, signal });
        validateLines(search, candidate);
        const body = { format: FORMAT, ownerHash: owner.hash, positionId: p.id, positionHash: sha(p), multipv,
          finishedAt: new Date().toISOString(), search, nomination: nomination(search, candidate) };
        const row = { ...body, hash: sha(body) }; append(path.join(out, 'positions.jsonl'), JSON.stringify(row) + '\n');
        rows.push(row); done.add(p.id + ':' + multipv); completedThisCall++;
      }
      if (stopped) break;
    }
    sources.forEach(source => source.verify());
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError') stopped = true;
    else throw error;
  } finally {
    await engine?.close();
    if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
    try {
      if (journalValidated) {
        const rendered = report(owner, rows, stopped);
        atomicWrite(out, 'report.json', outputJSON(rendered.value)); atomicWrite(out, 'report.md', rendered.markdown);
      }
    } finally { unlock(); }
  }
  const result = report(owner, rows, stopped).value;
  log(`MultiPV probe: ${result.completed}/${result.scheduled} searches saved; ${result.completePositionPairs} matched positions. No puzzle proofs run.`);
  return result;
}

module.exports = { FORMAT, DEFAULTS, FILES, sha, validateSettings, cohortOrder, prepare, assertOutput, journal,
  validateLines, nomination, report, run };
