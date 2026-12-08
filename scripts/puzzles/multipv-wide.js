'use strict';

// A separate experiment: never changes the frozen matched 1/3 probe runtime.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { validateEvidence } = require('./multipv-evidence');
const oldProbe = require('./multipv-probe');
const { MultiPVEngine, selectCoherentDepth, exactCentipawnGap } = require('./multipv-uci');
const { nativeParity, assertCompatibleEngineHash } = require('./native-parity');
const { acquireLock } = require('../balance/storage');
const { renameWithRetrySync } = require('../balance/files');
const { pieceMap, pocketLetters } = require('../../src/profile-fen');
const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-puzzle-multipv-wide-001';
const DEFAULTS = Object.freeze({ nodes: 160000, lines: 5 });
const FILES = ['scripts/puzzle-multipv-wide.js', 'scripts/puzzles/multipv-wide.js',
  'scripts/puzzles/multipv-evidence.js', ...oldProbe.FILES];
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';

function validateSettings(settings) {
  if (!settings || Object.keys(settings).sort().join(',') !== 'lines,nodes'
    || settings.lines !== 5 || !Number.isSafeInteger(settings.nodes) || settings.nodes < 1000 || settings.nodes > 1000000) {
    throw new Error('Use five variations and 1,000–1,000,000 total native nodes.');
  }
}
function rankGap(snapshot, rank) {
  if (!snapshot.complete) return { status: 'no-complete-depth', cp: null };
  if (!snapshot.bestmoveConsistent) return { status: 'bestmove-differs-from-complete-depth', cp: null };
  if (!Number.isInteger(rank) || rank < 2 || rank > snapshot.lines.length) return { status: 'rank-unavailable', cp: null };
  const scores = snapshot.lines.slice(0, rank).map(line => line.score);
  if (scores.some(score => score.bound)) return { status: 'bounded-score', cp: null };
  if (scores.some(score => score.type !== 'cp')) return { status: 'mate-score-not-centipawns', cp: null };
  if (scores.some((score, i) => i > 0 && scores[i - 1].value < score.value)) return { status: 'unordered-scores', cp: null };
  return { status: 'exact-cp', cp: scores[0].value - scores.at(-1).value };
}
function nominations(search, entry) {
  const result = [], p = entry.position;
  const custom = new Set(entry.profile.registry.allocations.map(row => row.letter));
  for (let rank = 2; rank <= search.lines.length; rank++) {
    const gap = rankGap(search, rank); if (gap.status !== 'exact-cp' || gap.cp < 100) continue;
    const move = search.lines[rank - 1].pv[0], board = entry.rules.createBoard(p.fen);
    try {
      if (!board.push(move) || board.outcome()) continue;
      if (![...pieceMap(board.fen()).values(), ...pocketLetters(board.fen())].some(letter => custom.has(letter.toLowerCase()))) continue;
      result.push({ status: 'unverified-screening-nomination', rank, move, fenAfterMove: board.fen(),
        scoreLossCp: gap.cp, opponentToMove: board.turn(),
        possibleMissedRecapture: p.annotation.legalRecaptures.length > 0 && p.annotation.previousCaptureSquare !== move.slice(2, 4),
        explanation: 'Ranked engine alternative at one coherent completed depth. This is not the worst legal move and no tactic, uniqueness, material gain or relevance has been proved.' });
    } finally { board.dispose(); }
  }
  return result;
}
function ordinary(file) {
  const stat = fs.lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Use ordinary unlinked evidence files.');
  return fs.readFileSync(file);
}
async function loadSource(directory, validate = validateEvidence) {
  directory = fs.realpathSync(directory);
  const files = ['probe.json', 'report.json'].map(file => ({ file, bytes: ordinary(path.join(directory, file)) }));
  const assertUnchanged = () => {
    if (fs.existsSync(path.join(directory, '.multipv-probe.lock')) || fs.existsSync(path.join(directory, '.multipv-probe.lock.reclaim'))) throw new Error('Stop the original probe before the wider experiment.');
    for (const row of files) if (!ordinary(path.join(directory, row.file)).equals(row.bytes)) throw new Error('The original probe changed during the wider experiment.');
  };
  assertUnchanged();
  const owner = JSON.parse(files[0].bytes), report = JSON.parse(files[1].bytes), evidence = await validate(owner, report);
  // A retained original journal must agree with its report; an uploaded pair
  // can still be replayed without pretending that its missing journal exists.
  const journalFile = path.join(directory, 'positions.jsonl');
  if (fs.existsSync(journalFile)) {
    const bytes = ordinary(journalFile), rows = oldProbe.journal(directory, owner, false);
    const order = a => [...a].sort((x, y) => (x.positionId + ':' + x.multipv).localeCompare(y.positionId + ':' + y.multipv));
    if (!isDeepStrictEqual(order(rows), order(evidence.rows))) throw new Error('Original probe journal and report disagree.');
    files.push({ file: 'positions.jsonl', bytes });
  }
  assertUnchanged();
  return { directory, owner, report, evidence, assertUnchanged,
    receipts: files.map(row => ({ file: row.file, sha256: sha(row.bytes) })) };
}
function implementations() {
  return FILES.map(file => ({ file, sha256LF: sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) }));
}
function atomic(out, name, content) {
  const target = path.join(out, name), temp = path.join(out, `.${name}.${randomUUID()}.tmp`);
  if (fs.existsSync(target)) ordinary(target);
  let fd;
  try { fd = fs.openSync(temp, 'wx'); fs.writeFileSync(fd, content); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined; renameWithRetrySync(temp, target); }
  finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function assertOutput(source, selected, resume) {
  const out = path.resolve(selected); let ancestor = out;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const canonical = path.join(fs.realpathSync(ancestor), path.relative(ancestor, out));
  const inside = (a, b) => a === b || b.startsWith(a + path.sep);
  if (inside(source.directory, canonical) || inside(canonical, source.directory)) throw new Error('Keep wider output separate from the original probe.');
  if (!fs.existsSync(out)) { if (resume) throw new Error('Wider output does not exist.'); return out; }
  if (!fs.lstatSync(out).isDirectory() || fs.lstatSync(out).isSymbolicLink()) throw new Error('Choose an ordinary wider output directory.');
  const names = fs.readdirSync(out); if (!resume && names.length) throw new Error('Choose a new empty output or --resume.');
  for (const name of names) {
    if (!['wide.json', 'positions.jsonl', 'report.json', 'report.md', '.multipv-wide.lock', '.multipv-wide.lock.reclaim'].includes(name)
      && !/^\.(?:wide\.json|report\.json|report\.md)\.[a-f0-9-]+\.tmp$/.test(name)
      && !/^interrupted-tail\.[a-f0-9]{64}\.txt$/.test(name)) throw new Error('Foreign file in wider output.');
    ordinary(path.join(out, name));
  }
  return out;
}
function append(out, row) {
  const fd = fs.openSync(path.join(out, 'positions.jsonl'), 'a');
  try { fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function validateRow(owner, row, entry) {
  const { hash, ...body } = row, p = entry?.position;
  if (hash !== sha(body) || !p || row.format !== FORMAT || row.ownerHash !== owner.hash || row.positionHash !== sha(p)
    || row.multipv !== 5 || row.search.requestedMultiPV !== 5 || row.search.nodeBudget !== owner.settings.nodes
    || !Number.isFinite(row.search.elapsedMs) || row.search.elapsedMs < 0) throw new Error('Invalid wider result identity or checksum.');
  const snapshot = selectCoherentDepth(row.search.rawLines, Math.min(5, p.annotation.legalMoves), row.search.bestmove);
  for (const key of ['complete', 'depth', 'maximumDepth', 'lines', 'finalStats', 'bestmoveConsistent', 'newerDepthIncomplete']) {
    if (!isDeepStrictEqual(snapshot[key], row.search[key])) throw new Error('Wider transcript disagrees with its snapshot.');
  }
  if (!isDeepStrictEqual(exactCentipawnGap(snapshot), row.search.gap)) throw new Error('Wider top-two gap differs from transcript.');
  oldProbe.validateLines(row.search, entry.candidate);
  if (!isDeepStrictEqual(nominations(row.search, entry), row.nominations)) throw new Error('Wider nominations disagree with legal variations.');
  return row;
}
function journal(out, owner, entries, repair = false) {
  const file = path.join(out, 'positions.jsonl'); if (!fs.existsSync(file)) return [];
  const raw = ordinary(file), split = raw.toString('utf8').split('\n'), tail = split.pop();
  if (tail) {
    let parsed; try { parsed = JSON.parse(tail); } catch {}
    if (parsed) {
      split.push(tail);
      if (repair) { const fd = fs.openSync(file, 'a'); try { fs.writeFileSync(fd, '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
    } else {
      if (!repair) throw new Error('Interrupted wider journal tail requires resume recovery.');
      const at = raw.lastIndexOf(10) + 1, bytes = raw.subarray(at), saved = path.join(out, `interrupted-tail.${sha(bytes)}.txt`);
      if (!fs.existsSync(saved)) fs.writeFileSync(saved, bytes, { flag: 'wx' });
      const fd = fs.openSync(file, 'r+'); try { fs.ftruncateSync(fd, at); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
  }
  const map = new Map(entries.map(entry => [entry.position.id, entry])), seen = new Set();
  return split.filter(Boolean).map(line => {
    const row = JSON.parse(line); if (seen.has(row.positionId)) throw new Error('Duplicate wider result.');
    seen.add(row.positionId); return validateRow(owner, row, map.get(row.positionId));
  });
}
function report(owner, rows, stopped) {
  const byId = new Map(rows.map(row => [row.positionId, row]));
  const positions = owner.source.owner.declaration.positions.map(p => ({ id: p.id, gameId: p.gameId, cohort: p.cohort, ply: p.ply,
    results: byId.has(p.id) ? [byId.get(p.id)] : [] }));
  const all = rows.flatMap(row => row.nominations);
  const value = { format: FORMAT, ownerHash: owner.hash, runId: owner.runId, settings: owner.settings,
    completed: rows.length, scheduled: positions.length, stopped, nativeSearchMs: rows.reduce((sum, row) => sum + row.search.elapsedMs, 0),
    unverifiedNominations: all.length, nominatedPositions: rows.filter(row => row.nominations.length).length,
    nominationsByRank: Object.fromEntries([2, 3, 4, 5].map(rank => [rank, all.filter(row => row.rank === rank).length])), positions,
    scope: 'Screening only. Five variations share one total native budget; raw scores/PVs are retained. Nominations are not verified puzzles. This reruns saved roots only, without new games or a repeated single-line arm.' };
  const markdown = ['# Five-line MultiPV screening', '', `${value.completed}/${value.scheduled} roots; ${value.unverifiedNominations} unverified alternatives from ${value.nominatedPositions} roots.`, '', value.scope,
    '', `${owner.settings.nodes.toLocaleString('en-US')} total nodes per root; ${(value.nativeSearchMs / 1000).toFixed(3)} native search seconds.`, '',
    '| Game / ply | Rank | Move | Score | Best–rank gap (engine cp) |', '| --- | ---: | --- | --- | ---: |'];
  for (const p of positions) for (const row of p.results) for (const line of row.search.lines) {
    const gap = line.multipv > 1 ? rankGap(row.search, line.multipv) : null;
    markdown.push(`| ${p.gameId} / ${p.ply} | ${line.multipv} | ${line.pv[0]} | ${line.score.type} ${line.score.value}${line.score.bound ? ' ' + line.score.bound : ''} | ${gap ? gap.cp ?? gap.status : '—'} |`);
  }
  markdown.push('', 'All scores use the root side-to-move perspective. Only exact centipawn scores at a coherent completed depth with a consistent final best move can nominate alternatives. Ranks 2–5 are considered equally; proof, not rank, decides whether a tactic is sound. Extra lines and twice the old total nodes do not guarantee greater search depth.', '');
  return { value, markdown: markdown.join('\n') };
}
async function validateWideEvidence(owner, savedReport) {
  const { hash, ...body } = owner;
  if (owner.format !== FORMAT || owner.schemaVersion !== 1 || hash !== sha(body)) throw new Error('Invalid wider owner.');
  validateSettings(owner.settings);
  if (!isDeepStrictEqual(owner.identity.implementations, implementations())) throw new Error('Wider implementation receipts changed.');
  const source = await validateEvidence(owner.source.owner, owner.source.report);
  const map = new Map(source.positions.map(entry => [entry.position.id, entry])), rows = [], seen = new Set();
  for (const p of savedReport.positions || []) for (const row of p.results || []) {
    if (p.id !== row.positionId || seen.has(row.positionId)) throw new Error('Duplicate or misplaced wider report result.');
    seen.add(row.positionId); rows.push(validateRow(owner, row, map.get(row.positionId)));
  }
  if (!isDeepStrictEqual(report(owner, rows, savedReport.stopped).value, savedReport)) throw new Error('Wider report does not reproduce.');
  return { ...source, rows, positions: source.positions.map(entry => ({ ...entry, results: rows.filter(row => row.positionId === entry.position.id) })) };
}
async function run({ probe: directory, out, resume = false, check = false, settings = DEFAULTS, enginePath, stopAfter, signal, log = console.log }, dependencies = {}) {
  validateSettings(settings);
  const source = await loadSource(directory, dependencies.validateEvidence || validateEvidence);
  if (check) {
    log(`Five-line declaration: ${source.evidence.positions.length} saved roots, ${settings.nodes} total nodes each, ranks 2–5 eligible. No output or engine started.`);
    return { positions: source.evidence.positions.length, settings, verification: source.evidence.verification };
  }
  const engineSha256 = sha(fs.readFileSync(enginePath)); assertCompatibleEngineHash(engineSha256);
  out = assertOutput(source, out, resume);
  const identity = { source: source.receipts, engineSha256, implementations: implementations() };
  let owner;
  if (resume) {
    owner = JSON.parse(ordinary(path.join(out, 'wide.json'))); const { hash, ...body } = owner;
    if (owner.format !== FORMAT || hash !== sha(body) || !isDeepStrictEqual(owner.identity, identity)
      || !isDeepStrictEqual(owner.source, { owner: source.owner, report: source.report })) throw new Error('Wider inputs, engine or code changed; keep the original and start new output.');
    settings = owner.settings; validateSettings(settings);
  } else {
    const body = { schemaVersion: 1, format: FORMAT, runId: randomUUID(), createdAt: new Date().toISOString(), settings: { ...settings }, identity,
      engineOptions: { skill: 20, threads: 1, hashMb: 32, timeoutMs: 60000 }, source: { owner: source.owner, report: source.report } };
    owner = { ...body, hash: sha(body) };
  }
  fs.mkdirSync(out, { recursive: true }); const unlock = acquireLock(out, owner.hash, '.multipv-wide.lock');
  let engine, temporary, activeHash, rows = [], stopped = false, completed = 0, loaded = false;
  try {
    if (!resume) atomic(out, 'wide.json', json(owner));
    rows = journal(out, owner, source.evidence.positions, true); loaded = true;
    const done = new Set(rows.map(row => row.positionId));
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-multipv-wide-'));
    for (const entry of source.evidence.positions) {
      const p = entry.position, profile = entry.profile;
      if (done.has(p.id)) continue;
      if (signal?.aborted || stopAfter && completed >= stopAfter) { stopped = true; break; }
      source.assertUnchanged();
      if (activeHash !== profile.hash) {
        await engine?.close(); engine = undefined;
        const ini = path.join(temporary, profile.variant + '.ini'); fs.writeFileSync(ini, profile.config);
        const Engine = dependencies.Engine || MultiPVEngine;
        engine = new Engine({ path: enginePath, variantPath: ini, variant: profile.variant, options: { skill: 20, threads: 1, hash: 32, timeoutMs: 60000 } });
        await engine.start({ signal });
        if (profile.evaluation?.pieceValues) {
          const values = await engine.pieceValues({ signal });
          for (const allocation of profile.registry.allocations) {
            const prior = profile.evaluation.pieceValues[allocation.id]; if (!prior) throw new Error('Source profile lacks a frozen native search prior.');
            for (const letter of [allocation.letter, allocation.letter.toUpperCase()]) for (const field of ['rawMg', 'captureMg', 'evalMg', 'rawEg', 'captureEg', 'evalEg']) {
              if (values.pieces[letter]?.[field] !== prior[field.endsWith('Mg') ? 'mg' : 'eg']) throw new Error('Native source search prior differs.');
            }
          }
        }
        activeHash = profile.hash;
      }
      const nativeMoves = await engine.perft({ fen: p.fen, signal }), board = entry.rules.createBoard(p.fen);
      try { if (!nativeParity({ nativeMoves, archivedMoves: board.moves(), fen: p.fen, profileHash: profile.hash }).equal) throw new Error('Native and archived wider moves disagree.'); }
      finally { board.dispose(); }
      await engine.newGame({ signal });
      log(`Wide probe ${rows.length + 1}/${source.evidence.positions.length}: ${p.cohort}, ${p.gameId}, ply ${p.ply}, MultiPV 5.`);
      const search = await engine.searchMultiPV({ fen: p.initialFen, moves: p.initialMoves, nodes: settings.nodes, multipv: 5, legalMoveCount: p.annotation.legalMoves, signal });
      const body = { format: FORMAT, ownerHash: owner.hash, positionId: p.id, positionHash: sha(p), multipv: 5, finishedAt: new Date().toISOString(), search, nominations: nominations(search, entry) };
      const row = { ...body, hash: sha(body) }; validateRow(owner, row, entry); append(out, row); rows.push(row); completed++;
    }
    source.assertUnchanged();
  } catch (error) {
    stopped = true;
    if (!signal?.aborted && error.name !== 'AbortError') throw error;
  } finally {
    try {
      await engine?.close();
      if (loaded) { source.assertUnchanged(); const rendered = report(owner, rows, stopped); atomic(out, 'report.json', json(rendered.value)); atomic(out, 'report.md', rendered.markdown); }
    } finally { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); unlock(); }
  }
  const result = report(owner, rows, stopped).value;
  log(`Five-line screen: ${result.completed}/${result.scheduled} roots; ${result.unverifiedNominations} unverified alternatives. ${path.join(out, 'report.md')}`);
  return result;
}
module.exports = { FORMAT, DEFAULTS, FILES, sha, validateSettings, rankGap, nominations, loadSource, assertOutput, validateRow, journal, report, validateWideEvidence, run };
