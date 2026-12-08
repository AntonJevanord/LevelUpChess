#!/usr/bin/env node
'use strict';

// Read-only review of supplied pack/practice/progress snapshots. This does
// not resume the miner or search for mates, uniqueness or variant relevance.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/pegasus-expanded-progress-001');
const sha = raw => crypto.createHash('sha256').update(raw).digest('hex');
const normalized = raw => Buffer.from(raw.toString('utf8').replace(/\r\n/g, '\n'));
const count = (items, key) => items.reduce((out, item) => { const k = String(key(item)); out[k] = (out[k] || 0) + 1; return out; }, {});

function loadSources(prefix) {
  const file = prefix + '.sources.json', bytes = fs.readFileSync(file), manifest = JSON.parse(bytes);
  assert.equal(manifest.format, 'levelup-pegasus-expanded-progress-sources-001');
  const sources = {};
  for (const receipt of manifest.sources) {
    assert.equal(path.basename(receipt.file), receipt.file, 'Archive sources must be local basenames.');
    const sourceFile = path.join(path.dirname(file), receipt.file);
    assert(!fs.lstatSync(sourceFile).isSymbolicLink());
    const stored = fs.readFileSync(sourceFile);
    assert.equal(stored.length, receipt.archiveBytes); assert.equal(sha(stored), receipt.archiveSha256);
    assert(['gzip', 'none'].includes(receipt.compression));
    const raw = receipt.compression === 'gzip' ? zlib.gunzipSync(stored) : stored;
    assert.equal(raw.length, receipt.rawBytes); assert.equal(sha(raw), receipt.rawSha256);
    assert(!Object.hasOwn(sources, receipt.role)); sources[receipt.role] = raw;
  }
  assert(sources['mining-report.md'] && sources['puzzles.json']);
  assert(Object.keys(sources).every(role => ['mining-report.md', 'practice.json', 'puzzles.json', 'previous-puzzles.json'].includes(role)));
  return { sources, manifest, manifestSha256LF: sha(normalized(bytes)) };
}

function timeSummary(values) {
  if (!values.length) return { count: 0 };
  const sorted = [...values].sort((a, b) => a - b), totalMs = values.reduce((a, b) => a + b, 0);
  function quantile(p) { const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }
  return { count: values.length, totalMs, meanMs: totalMs / values.length, medianMs: quantile(.5),
    minMs: sorted[0], p25Ms: quantile(.25), p75Ms: quantile(.75), maxMs: sorted.at(-1) };
}
function clean(attempt) { return attempt.outcome === 'solved' && !attempt.hints && !attempt.wrongMoves && !attempt.seenInRecordedRuns; }
function attemptSummary(attempts) {
  return { attempts: attempts.length, solved: attempts.filter(a => a.outcome === 'solved').length,
    cleanSolved: attempts.filter(clean).length, hints: attempts.reduce((s, a) => s + a.hints, 0),
    hintedPuzzles: attempts.filter(a => a.hints > 0).length, wrongMoves: attempts.reduce((s, a) => s + a.wrongMoves, 0),
    puzzlesWithWrongMoves: attempts.filter(a => a.wrongMoves > 0).length,
    skipped: attempts.filter(a => a.outcome === 'skipped').length, revealed: attempts.filter(a => a.outcome === 'revealed').length,
    movesAttempted: attempts.reduce((s, a) => s + a.moveAttempts, 0), time: timeSummary(attempts.map(a => a.elapsedMs)) };
}

function reviewPractice(practice, pack) {
  assert.equal(practice.format, 'levelup-puzzle-practice-v1'); assert.equal(practice.endingReason, 'completed');
  const puzzles = new Map(pack.puzzles.map(p => [p.id, p]));
  assert.equal(puzzles.size, pack.puzzles.length); assert.equal(puzzles.size, 33);
  assert.deepEqual(practice.pack.puzzleIds, pack.puzzles.map(p => p.id));
  const sequence = practice.sequence, attempts = practice.attempts;
  assert.equal(sequence.length, 33); assert.equal(attempts.length, 33);
  assert.deepEqual(sequence.map(p => p.puzzleId), attempts.map(p => p.puzzleId));
  assert.deepEqual([...new Set(sequence.map(p => p.puzzleId))].sort(), [...puzzles.keys()].sort());
  assert.deepEqual(Object.fromEntries(practice.pack.profiles.map(p => [p.variant, p.hash])),
    Object.fromEntries(Object.entries(pack.profiles).map(([variant, p]) => [variant, p.hash])));
  const seenGames = new Set(), seenIds = new Set(), details = [], reasons = [], eventKinds = [];
  const commonFields = ['puzzleId', 'label', 'packNumber', 'gameKey', 'relatedIds', 'source', 'goal', 'fen', 'variant', 'verification'];
  let acceptedMoves = 0;
  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i], s = sequence[i], p = puzzles.get(a.puzzleId);
    for (const field of commonFields) assert.deepEqual(s[field], a[field], `Sequence/attempt ${field}`);
    for (const field of ['goal', 'fen', 'variant']) assert.deepEqual(a[field], p[field], `Pack/attempt ${field}`);
    assert.equal(a.packNumber, practice.pack.puzzleIds.indexOf(a.puzzleId) + 1);
    assert.deepEqual(a.verification.displayLine, p.provenance.proof.displayLine);
    assert.equal(a.verification.method, p.provenance.proof.method);
    assert.equal(a.verification.uniquenessPolicy, p.provenance.proof.uniquenessPolicy);
    assert.equal(p.provenance.proof.allLegalDefenses, true);
    assert.deepEqual(a.source, Object.fromEntries(Object.keys(a.source).map(k => [k, p.provenance[k]])));
    assert.equal(a.source.sourceProfileHash, pack.profiles[a.variant].hash);
    const line = a.verification.displayLine;
    assert.equal(line.length, 2 * a.goal.moves - 1);
    let node = p.solution;
    for (let ply = 0; ply < line.length; ply++) {
      if (ply % 2 === 0) { assert.equal(node.move, line[ply]); if (ply === line.length - 1) assert.equal(node.replies.length, 0); }
      else { const choices = node.replies.filter(reply => reply.move === line[ply]); assert.equal(choices.length, 1); node = choices[0].next; }
    }
    const moves = a.events.filter(e => e.kind === 'move'), correct = moves.filter(e => e.accepted), wrong = moves.filter(e => !e.accepted);
    assert.equal(moves.length, a.moveAttempts); assert.equal(wrong.length, a.wrongMoves);
    assert.equal(a.events.filter(e => e.kind === 'hint').length, a.hints);
    assert.deepEqual(correct.flatMap(e => e.played.map(move => move.uci)), line);
    assert.equal(correct.length, a.goal.moves); assert(wrong.every(e => e.played.length === 0));
    assert(a.events.every(e => e.atMs >= 0 && e.atMs <= a.elapsedMs));
    assert.equal(a.sameGameSeenInRecordedRuns, seenGames.has(a.gameKey)); assert.equal(a.seenInRecordedRuns, false);
    assert.deepEqual([...a.relatedSeenIds].sort(), a.relatedIds.filter(id => seenIds.has(id)).sort());
    eventKinds.push(...a.events.map(e => e.kind)); reasons.push(...wrong.map(e => e.reason)); acceptedMoves += correct.length;
    details.push({ order: i + 1, packNumber: a.packNumber, label: a.label, id: a.puzzleId, goal: a.goal,
      gameKey: a.gameKey, gameId: a.source.gameId, sourcePly: a.source.ply,
      origin: a.source.continuation ? 'pv' : 'recorded', relevance: p.relevance.classification,
      elapsedMs: a.elapsedMs, cleanSolved: clean(a), hints: a.hints, wrongMoves: a.wrongMoves,
      sameGameEarlier: a.sameGameSeenInRecordedRuns, relatedEarlier: a.relatedSeenIds.length });
    seenGames.add(a.gameKey); seenIds.add(a.puzzleId);
  }
  const summary = attemptSummary(attempts);
  for (const field of ['attempts', 'solved', 'cleanSolved', 'hints', 'wrongMoves', 'skipped', 'revealed']) assert.equal(summary[field], practice.summary[field]);
  assert.equal(summary.time.totalMs, practice.summary.elapsedMs);
  const groups = fn => Object.fromEntries([...new Set(attempts.map(fn))].sort().map(key => [key, attemptSummary(attempts.filter(a => fn(a) === key))]));
  const groupSizes = Object.values(count(attempts, a => a.gameKey));
  return { summary, byMoves: groups(a => a.goal.moves), byOrigin: groups(a => a.source.continuation ? 'pv' : 'recorded'),
    byRelevance: groups(a => puzzles.get(a.puzzleId).relevance.classification),
    byRecordedFamiliarity: groups(a => a.sameGameSeenInRecordedRuns ? 'same-game-later' : 'first-recorded-in-game'),
    sourceGames: seenGames.size, sourceGameGroupSizes: count(groupSizes, n => n),
    wallMs: Date.parse(practice.endedAt) - Date.parse(practice.startedAt), eventKinds: count(eventKinds, x => x),
    acceptedMoveEvents: acceptedMoves, rejectedMoveReasons: count(reasons, x => x), details,
    checks: { exactSequencePositions: 33, matchedProfileDigests: Object.keys(pack.profiles).length,
      displayedLinesFollowCertificates: 33, acceptedPlayMatchesDisplayedLines: 33, eventCountersReconciled: 33 },
    interpretation: ['Clean means no recorded wrong answers/hints/earlier same-ID attempt, not proven unfamiliar tactics.',
      'First recorded in a source game does not rule out earlier exposure outside this browser page.',
      'Same-game comparisons mix move lengths and tactical content; their time difference is not a causal learning estimate.',
      'No human difficulty rating is fitted from this single-solver practice snapshot.'] };
}

async function replayPack(pack) {
  const model = require('../src/puzzle-data'), playedLine = require('../src/puzzle-played-line');
  const rules = require('../dist/rules-node.cjs'), options = require('../src/design-options');
  model.validatePuzzlePack(pack);
  const profiles = [];
  for (const [variant, snapshot] of Object.entries(pack.profiles)) {
    assert(isDeepStrictEqual(snapshot, options.getProfileSnapshot(variant)), 'Trusted profile differs.');
    await rules.initVariantRules(variant);
    profiles.push({ variant, hash: snapshot.hash, registeredDesigns: snapshot.registry.definitions.length });
  }
  const createGame = (fen, variant) => new rules.VariantGame(fen, variant), puzzles = [];
  for (const p of pack.puzzles) {
    const certificateReplay = await model.replayPuzzle(p, { createGame });
    const displayLine = playedLine.validatePlayedLine(p); assert(displayLine);
    assert.deepEqual(p.provenance.proof.solution, p.solution);
    const profile = pack.profiles[p.variant];
    const pegasus = profile.registry.definitions.find(body => body.id === 'knight.level3-nad@1');
    const letter = profile.registry.allocations.find(body => body.id === pegasus?.id)?.letter;
    if (pegasus) assert.equal(pegasus.movement, 'NAD');
    // Observed use of NAD's added A/D jumps, not a side-specific causal proof.
    const movementUse = move => {
      if (!letter || (move.piece || move.type)?.toLowerCase() !== letter) return null;
      const dx = Math.abs(move.from.charCodeAt(0) - move.to.charCodeAt(0));
      const dy = Math.abs(Number(move.from[1]) - Number(move.to[1]));
      return { side: move.color === p.solverColor ? 'solver' : 'defender',
        uci: move.uci || move.from + move.to,
        extra: dx === 2 && dy === 2 || dx === 2 && dy === 0 || dx === 0 && dy === 2 };
    };
    const root = require('../src/profile-fen').pieceMap(p.fen);
    const pegasusSquares = side => [...root].filter(([, piece]) => piece.toLowerCase() === letter
      && ((piece === piece.toUpperCase() ? 'w' : 'b') === p.solverColor) === (side === 'solver')).map(([square]) => square);
    const pegasusUse = { solverSquares: pegasusSquares('solver'), defenderSquares: pegasusSquares('defender'),
      certificateMoves: [], displayMoves: [] };
    const game = await model.createPuzzleGame(p, createGame);
    try { for (const move of displayLine) {
      const made = model.playUci(game, move); assert(made);
      const use = movementUse(made); if (use) pegasusUse.displayMoves.push(use);
    } assert(game.isCheckmate()); }
    finally { game.dispose(); }
    const treeGame = await model.createPuzzleGame(p, createGame), observed = new Map();
    try { model.inspectTree(treeGame, p.solution, p.solverColor, { onMove(move) {
      const use = movementUse(move); if (use) observed.set(JSON.stringify(use), use);
    } }); } finally { treeGame.dispose(); }
    pegasusUse.certificateMoves = [...observed.values()];
    assert.deepEqual(await model.derivePuzzlePieces(p, { createGame }), p.pieces, 'Derived participation tags differ.');
    const rootDesigns = [...new Set([...require('../src/profile-fen').pieceMap(p.fen).values()]
      .map(c => c.toLowerCase()).filter(c => !'pnbrqk'.includes(c)))]
      .map(c => profile.registry.allocations.find(a => a.letter === c)?.id);
    assert(rootDesigns.every(Boolean));
    puzzles.push({ id: p.id, goal: p.goal, gameId: p.provenance.gameId, ply: p.provenance.ply,
      origin: p.provenance.continuation ? 'pv' : 'recorded', continuation: p.provenance.continuation || null,
      relevance: p.relevance.classification, rootDesigns,
      variantMoved: p.pieces.moved.filter(id => id.includes('@')),
      variantInvolved: p.pieces.involved.filter(id => id.includes('@')),
      variantStationary: p.pieces.stationary.filter(id => id.includes('@')), certificateReplay,
      displayLine, pegasusUse, proofNodes: p.provenance.proof.nodes, proofMs: p.provenance.proof.elapsedMs });
  }
  const summary = { puzzles: puzzles.length, goals: count(puzzles, p => `${p.goal.type}/${p.goal.moves}`),
    origins: count(puzzles, p => p.origin), relevance: count(puzzles, p => p.relevance),
    sourceGames: new Set(puzzles.map(p => p.gameId)).size, rootDesigns: [...new Set(puzzles.flatMap(p => p.rootDesigns))],
    variantMoved: puzzles.filter(p => p.variantMoved.length).length, variantInvolved: puzzles.filter(p => p.variantInvolved.length).length,
    variantStationary: puzzles.filter(p => p.variantStationary.length).length,
    certificateSolverPositions: puzzles.reduce((s, p) => s + p.certificateReplay.nodes, 0),
    certificateMatingLeaves: puzzles.reduce((s, p) => s + p.certificateReplay.leaves, 0),
    pegasusUse: {
      defenderPresent: count(puzzles.filter(p => p.pegasusUse.defenderSquares.length), p => p.relevance),
      defenderOnlyPresent: count(puzzles.filter(p => p.pegasusUse.defenderSquares.length && !p.pegasusUse.solverSquares.length), p => p.relevance),
      defenderExtraMoveInCertificate: count(puzzles.filter(p => p.pegasusUse.certificateMoves.some(m => m.side === 'defender' && m.extra)), p => p.relevance),
      defenderExtraMoveDisplayed: count(puzzles.filter(p => p.pegasusUse.displayMoves.some(m => m.side === 'defender' && m.extra)), p => p.relevance),
      scope: 'Observed NAD move geometry in legal certificates; not a proof of which side caused exclusivity. Stationary defensive controls are not measured.' } };
  return { scope: 'Offline full-history/certificate/displayed-line/participation-tag replay. No fresh uniqueness or relevance searches.', profiles, summary, puzzles };
}

function archivedOverlap(pack) {
  const canon = p => JSON.stringify([p.variant, p.initialFen, p.initialMoves, p.fen]);
  const overlap = [], allIds = new Set(), allRoots = new Set();
  for (const name of ['pegasus-mining-001', 'pegasus-node-only-001', 'pegasus-short-pv-001', 'pegasus-mate-three-node-only-001', 'pegasus-mate-three-001']) {
    const relative = `experiments/puzzles/results/${name}.puzzles.json`, raw = fs.readFileSync(path.join(ROOT, relative)), old = JSON.parse(raw);
    const ids = new Set(old.puzzles.map(p => p.id)), roots = new Set(old.puzzles.map(canon));
    for (const id of ids) allIds.add(id); for (const root of roots) allRoots.add(root);
    overlap.push({ archive: relative, sha256LF: sha(normalized(raw)), oldCount: old.puzzles.length,
      exactIds: pack.puzzles.filter(p => ids.has(p.id)).map(p => p.id),
      exactHistoryRoots: pack.puzzles.filter(p => roots.has(canon(p))).map(p => p.id) });
  }
  return { archives: overlap, unionExactIds: pack.puzzles.filter(p => allIds.has(p.id)).map(p => p.id),
    unionExactHistoryRoots: pack.puzzles.filter(p => allRoots.has(canon(p))).map(p => p.id),
    interpretation: 'An exported root may recur with a different ID after a verifier-policy change. Pack overlap does not prove the human personally attempted that root.' };
}

function reportedProgress(bytes, pack) {
  const text = bytes.toString('utf8');
  const examined = text.match(/(\d+)\/(\d+) frozen recorded roots examined; (\d+)\/(\d+) PV nominations examined/);
  const bank = text.match(/Verified bank: (\d+) recorded-root puzzles and (\d+) continuation puzzles\. Exported pack: (\d+)\/(\d+)/);
  const work = text.match(/Main-proof work: (\d+) visited nodes and ([\d.]+) seconds/);
  assert(examined && bank && work);
  const decisions = {}, goals = {};
  let section = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('| Verified goal')) { section = 'goals'; continue; }
    if (line.startsWith('| Decision / proof limit')) { section = 'decisions'; continue; }
    const match = line.match(/^\| ([a-z][a-z\d /-]+) \| (\d+) \|$/);
    if (match && section) (section === 'goals' ? goals : decisions)[match[1]] = Number(match[2]);
  }
  const progress = { recordedExamined: Number(examined[1]), recordedQuota: Number(examined[2]),
    pvExamined: Number(examined[3]), pvNominations: Number(examined[4]), bankRecorded: Number(bank[1]),
    bankContinuation: Number(bank[2]), exported: Number(bank[3]), target: Number(bank[4]),
    mainProofVisits: Number(work[1]), mainProofSeconds: Number(work[2]), goals, decisions };
  assert.equal(progress.exported, pack.puzzles.length); assert.equal(progress.target, pack.mining.target);
  assert.equal(Object.values(decisions).reduce((a, b) => a + b, 0), progress.recordedExamined + progress.pvExamined);
  assert.equal(Object.values(goals).reduce((a, b) => a + b, 0), progress.bankRecorded + progress.bankContinuation);
  assert.equal(decisions.verified, progress.bankRecorded + progress.bankContinuation);
  return { ...progress, statusLineAtExport: text.split('\n').find(line => /^(Paused;|Completed or in progress;)/.test(line)) || null,
    scope: 'Counters transcribed and internally cross-checked from the supplied Markdown snapshot. Full bank/rejection histories, current running state and elapsed wall time are not independently reproduced.' };
}

async function review(prefix = PREFIX) {
  const { sources, manifest, manifestSha256LF } = loadSources(prefix), pack = JSON.parse(sources['puzzles.json']);
  const result = { schemaVersion: 1, format: 'levelup-pegasus-expanded-progress-review-001',
    sourceManifestSha256LF: manifestSha256LF, sourceReceipts: manifest.sources,
    implementationSha256LF: sha(normalized(fs.readFileSync(__filename))),
    scope: 'Point-in-time exported pack, with practice log when supplied; active miner/source journals remain untouched.',
    practice: sources['practice.json'] ? reviewPractice(JSON.parse(sources['practice.json']), pack) : null,
    replay: await replayPack(pack), overlap: archivedOverlap(pack),
    reportedProgress: reportedProgress(sources['mining-report.md'], pack), packSelection: pack.mining };
  if (sources['previous-puzzles.json']) {
    const previous = JSON.parse(sources['previous-puzzles.json']);
    const ids = new Set(pack.puzzles.map(p => p.id)), oldIds = new Set(previous.puzzles.map(p => p.id));
    const retainedIds = previous.puzzles.filter(p => ids.has(p.id)).map(p => p.id);
    result.previousSnapshot = { puzzles: previous.puzzles.length, retainedIds,
      newIds: pack.puzzles.filter(p => !oldIds.has(p.id)).map(p => p.id),
      absentIds: previous.puzzles.filter(p => !ids.has(p.id)).map(p => p.id),
      scope: 'Export overlap only; an absent export may still remain in the verified bank.' };
    for (const puzzle of previous.puzzles.filter(p => ids.has(p.id))) {
      assert.deepEqual(pack.puzzles.find(p => p.id === puzzle.id), puzzle, 'Retained puzzle ID changed content.');
    }
  }
  return result;
}
async function main(args = process.argv.slice(2)) {
  let prefix = PREFIX, check = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check' && !check) check = true;
    else if (args[i] === '--prefix' && args[i + 1]) prefix = path.resolve(args[++i]);
    else throw new Error('Use --check and/or --prefix PATH.');
  }
  const result = await review(prefix), output = Buffer.from(JSON.stringify(result, null, 2) + '\n'), file = prefix + '.review.json';
  if (check) { assert(!fs.lstatSync(file).isSymbolicLink()); assert(normalized(fs.readFileSync(file)).equals(output), 'Derived review changed.'); }
  else fs.writeFileSync(file, output);
  const practice = result.practice ? `; ${result.practice.summary.cleanSolved} clean solves in ${result.practice.summary.attempts} logged attempts` : '';
  console.log(`${check ? 'Checked' : 'Wrote'} ${result.replay.summary.puzzles} puzzle histories/certificates${practice}; ${result.replay.summary.certificateSolverPositions} certificate solver positions, ${result.replay.summary.certificateMatingLeaves} mating leaves. No engine searches.`);
  return result;
}
if (require.main === module) main().catch(error => { console.error('Pegasus progress review:', error.message); process.exitCode = 1; });
module.exports = { loadSources, timeSummary, attemptSummary, reviewPractice, replayPack, archivedOverlap, reportedProgress, review, main };
