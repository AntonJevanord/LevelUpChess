#!/usr/bin/env node
'use strict';

// Offline audit of the uploaded pilot, plus one explicitly bounded research
// goal. This is not a miner, engine search, or export in the puzzle-pack format.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const probe = require('./puzzles/multipv-probe');
const { parseMultiPVInfo, selectCoherentDepth, exactCentipawnGap } = require('./puzzles/multipv-uci');
const { getPlayableProfile } = require('../src/design-options');
const { createGatedRules } = require('./balance/grant-gating');
const { createOrdinaryRules } = require('./puzzles/variant-relevance');
const { pieceMap } = require('../src/profile-fen');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/multipv-pilot-001');
const sha = bytes => createHash('sha256').update(typeof bytes === 'string' || Buffer.isBuffer(bytes) ? bytes : JSON.stringify(bytes)).digest('hex');
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');

function inputs() {
  const manifestBytes = fs.readFileSync(PREFIX + '.full.sources.json'), manifest = JSON.parse(manifestBytes);
  assert.equal(manifest.format, 'levelup-multipv-full-upload-sources-001');
  const sources = {};
  for (const r of manifest.sources) {
    assert.equal(path.basename(r.file), r.file); assert(!sources[r.role]);
    const file = path.join(path.dirname(PREFIX), r.file);
    assert(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink());
    const stored = fs.readFileSync(file);
    assert.equal(stored.length, r.archiveBytes); assert.equal(sha(stored), r.archiveSha256);
    const raw = r.compression === 'gzip' ? zlib.gunzipSync(stored) : stored;
    assert.equal(raw.length, r.rawBytes); assert.equal(sha(raw), r.rawSha256);
    sources[r.role] = raw;
  }
  assert.deepEqual(Object.keys(sources).sort(), ['probe.json', 'report.json', 'report.md', 'source-games.jsonl']);
  return { owner: JSON.parse(sources['probe.json']), report: JSON.parse(sources['report.json']),
    markdown: sources['report.md'], sourceGameBytes: sources['source-games.jsonl'],
    manifest, manifestSha256LF: sha(lf(manifestBytes)) };
}

function validateSaved(owner, report, markdown) {
  const { hash, ...body } = owner;
  assert.equal(owner.format, probe.FORMAT); assert.equal(owner.schemaVersion, 1);
  assert.equal(sha(body), hash); assert.deepEqual(owner.identity.declaration, owner.declaration);
  assert.equal(owner.identity.engineSha256, sha(fs.readFileSync(path.join(ROOT, 'stockfish/fairy-stockfish-levelup_x86-64.exe'))));
  assert.deepEqual(owner.identity.implementations.map(r => r.file), probe.FILES);
  for (const r of owner.identity.implementations) assert.equal(sha(lf(fs.readFileSync(path.join(ROOT, r.file)))), r.sha256LF);
  probe.validateSettings(owner.declaration.settings);
  assert.equal(report.ownerHash, hash); assert.equal(report.runId, owner.runId);
  const positions = owner.declaration.positions, seen = new Set(), rows = [];
  assert.equal(positions.length, 24); assert.equal(report.positions.length, positions.length);
  for (const p of report.positions) {
    const declared = positions.find(x => x.id === p.id); assert(declared);
    for (const row of p.results) {
      const { hash: rowHash, ...rowBody } = row;
      const key = row.positionId + ':' + row.multipv;
      assert(!seen.has(key)); seen.add(key);
      assert.equal(rowHash, sha(rowBody)); assert.equal(row.ownerHash, hash);
      assert.equal(row.positionId, p.id); assert.equal(row.positionHash, sha(declared));
      assert([1, 3].includes(row.multipv)); assert.equal(row.search.requestedMultiPV, row.multipv);
      assert.equal(row.search.nodeBudget, owner.declaration.settings.nodes);
      const parsed = selectCoherentDepth(row.search.rawLines, Math.min(row.multipv, declared.annotation.legalMoves), row.search.bestmove);
      for (const k of ['complete', 'depth', 'maximumDepth', 'lines', 'finalStats', 'bestmoveConsistent', 'newerDepthIncomplete']) assert.deepEqual(parsed[k], row.search[k]);
      assert.deepEqual(exactCentipawnGap(parsed), row.search.gap);
      rows.push(row);
    }
  }
  assert.equal(rows.length, positions.length * 2);
  const rendered = probe.report(owner, rows, report.stopped);
  assert.deepEqual(rendered.value, report); assert(Buffer.from(rendered.markdown).equals(markdown));
  return rows;
}

// Goal: after the solver's one move, the opponent has no legal move capturing
// this tracked rook immediately. This does not prove its long-term survival.
function immediateRescue(rules, fen, square = 'g8') {
  const root = rules.createBoard(fen), branches = [];
  const rook = pieceMap(fen).get(square); assert.equal(rook, 'R'); assert.equal(root.turn(), 'w');
  try {
    for (const move of root.moves()) {
      const tracked = move.slice(0, 2) === square ? move.slice(2, 4) : square;
      const board = rules.createBoard(fen);
      try {
        assert(board.push(move)); assert.equal(pieceMap(board.fen()).get(tracked), rook);
        const captures = board.moves().filter(reply => reply.slice(2, 4) === tracked && board.san(reply).includes('x'))
          .map(reply => ({ move: reply, san: board.san(reply) }));
        branches.push({ move, san: root.san(move), trackedSquare: tracked, captures,
          safeFromImmediateCapture: captures.length === 0, outcomeAfterSolverMove: board.outcome() });
      } finally { board.dispose(); }
    }
  } finally { root.dispose(); }
  return { goal: 'avoid-immediate-capture-of-tracked-rook', fen, square,
    legalSolverMoves: branches.length, safeMoves: branches.filter(b => b.safeFromImmediateCapture).map(b => b.move),
    branches, scope: 'All legal solver moves and immediate legal capture replies enumerated. No deeper survival, optimal evaluation or material-gain theorem.' };
}

async function review() {
  const evidence = inputs(), { owner, report } = evidence, rows = validateSaved(owner, report, evidence.markdown);
  const sourceReceipt = owner.declaration.sources[0].files.find(r => r.file === 'games.jsonl');
  assert.equal(sha(evidence.sourceGameBytes), sourceReceipt.sha256);
  const sourceGames = evidence.sourceGameBytes.toString('utf8').trim().split('\n').map(JSON.parse);
  const rulesByHash = new Map();
  for (const p of owner.declaration.profiles) {
    const trusted = getPlayableProfile(p.variant);
    assert(trusted); assert.equal(trusted.hash, p.hash); assert.equal(trusted.config, p.config);
    rulesByHash.set(p.hash, await createGatedRules({ profile: trusted }));
  }
  const positions = [], nominations = []; let historyPlies = 0, pvPlies = 0;
  for (const p of owner.declaration.positions) {
    const rules = rulesByHash.get(p.profileHash); assert(rules);
    const source = sourceGames.find(r => r.runId === p.source.runId && r.id === p.gameId && r.attempt === p.source.attempt);
    assert(source); assert.equal(source.status, 'completed'); assert.equal(source.startFen, p.initialFen);
    assert.equal(source.profileHash, p.profileHash); assert.equal(source.engineSha256, p.source.engineSha256);
    assert.deepEqual(source.moves.slice(0, p.ply), p.initialMoves); assert.equal(p.ply, p.initialMoves.length);
    const board = rules.createBoard(p.initialFen); let previousSan = null;
    try {
      for (const move of p.initialMoves) { previousSan = board.san(move); assert(board.push(move)); historyPlies++; }
      assert.equal(board.fen(), p.fen); assert.equal(board.turn(), p.solverColor); assert(!board.outcome());
      assert.equal(board.isCheck(), p.annotation.rootInCheck);
      assert.equal(board.moves().length, p.annotation.legalMoves);
      assert.equal(Boolean(previousSan?.includes('x')), p.annotation.afterRecordedCapture);
      const recaptures = p.annotation.afterRecordedCapture
        ? board.moves().filter(move => move.slice(2, 4) === p.annotation.previousCaptureSquare && board.san(move).includes('x')) : [];
      assert.deepEqual(recaptures, p.annotation.legalRecaptures);
    } finally { board.dispose(); }
    const candidate = { rules, fen: p.fen, ply: p.ply, signals: p.signals, game: { record: { moves: p.initialMoves } } };
    const results = rows.filter(row => row.positionId === p.id);
    for (const row of results) {
      probe.validateLines(row.search, candidate);
      assert.deepEqual(probe.nomination(row.search, candidate), row.nomination);
      for (const line of row.search.lines) pvPlies += line.pv.length;
      if (!row.nomination) continue;
      const root = rules.createBoard(p.fen);
      try {
        const first = row.search.lines[0], second = row.search.lines[1];
        nominations.push({ positionId: p.id, gameId: p.gameId, ply: p.ply, solverColor: p.solverColor,
          bestMove: first.pv[0], bestSAN: root.san(first.pv[0]), bestScore: first.score,
          secondMove: second.pv[0], secondSAN: root.san(second.pv[0]), secondScore: second.score,
          completedDepthGap: row.search.gap, bestmove: row.search.bestmove,
          sourceContext: p.annotation, fenAfterSecondMove: row.nomination.fenAfterMove,
          actualRecordedMove: source.moves[p.ply], actualRecordedSAN: root.san(source.moves[p.ply]),
          newerIncompleteDepth: row.search.newerDepthIncomplete,
          latestDepthLines: row.search.rawLines.map(parseMultiPVInfo).filter(info => info?.depth === row.search.maximumDepth && info.score && info.pv?.length),
          interpretation: first.score.value < -100 ? 'already-worse-root; inspect defensive resources rather than automatically discarding'
            : second.score.value > 0 ? 'missed-improvement; not a demonstrated opponent advantage' : 'possible advantage swing; not verified' });
      } finally { root.dispose(); }
    }
    positions.push({ id: p.id, gameId: p.gameId, ply: p.ply, rootReplayed: true, nativeVariationsLegal: true });
  }
  const rescuePosition = owner.declaration.positions.find(p => p.gameId === 'equal-12_e-d_w' && p.ply === 77);
  const rescue = nominations.find(p => p.positionId === rescuePosition.id);
  const rules = rulesByHash.get(rescuePosition.profileHash), profile = getPlayableProfile(rescuePosition.variant);
  const original = immediateRescue(rules, rescue.fenAfterSecondMove);
  const ordinaryRules = await createOrdinaryRules(profile), ordinary = immediateRescue(ordinaryRules, rescue.fenAfterSecondMove);
  assert.deepEqual(original.safeMoves, ['g8f8']);
  assert.deepEqual(ordinary.safeMoves, ['g8a8', 'g8c8', 'g8e8', 'g8f8']);
  const native = require('../dist/rules-node.cjs'); await native.initVariantRules(rescuePosition.variant);
  const game = new native.VariantGame(rescue.fenAfterSecondMove, rescuePosition.variant);
  let pgn;
  try {
    game.setHeader('Event', 'Research position: save the white rook');
    game.setHeader('ResearchGoal', 'Avoid immediate capture of the rook; not a published puzzle goal');
    game.setHeader('SourceGame', rescuePosition.gameId); game.setHeader('SourcePly', String(rescuePosition.ply + 1));
    pgn = game.pgn() + '\n';
    const copy = new native.VariantGame(undefined, rescuePosition.variant);
    try { copy.loadPgn(pgn); assert.equal(copy.fen(), rescue.fenAfterSecondMove); assert.equal(copy.history().length, 0); }
    finally { copy.dispose(); }
  } finally { game.dispose(); }
  return { pgn, result: { schemaVersion: 1, format: 'levelup-multipv-full-review-001',
    reviewedOn: '2026-12-08', manifestSha256LF: evidence.manifestSha256LF,
    implementationSha256LF: sha(lf(fs.readFileSync(__filename))), ownerHash: owner.hash,
    runId: owner.runId, settings: owner.declaration.settings, engineOptions: owner.declaration.engineOptions,
    declaredEngineMatchesBundledExecutable: true, implementationReceiptsMatch: true,
    sourceProfileMatchesTrustedPlayableProfile: true, positions, historyPlies, legalNativePVPlies: pvPlies,
    retainedSourceJournalMatchesDeclaredReceipt: true,
    embeddedRecordsValidated: rows.length, markdownAndJsonReproduced: true, nominations,
    defensiveResearch: { sourcePositionId: rescuePosition.id, playedMove: rescue.secondMove, original, ordinary,
      conclusion: 'Enemy Pegasus controls make the defensive answer unique (one versus four saving moves). The goal itself survives demotion, so goal dependency differs from uniqueness dependency.',
      integration: 'Research only. The puzzle viewer/miner currently exports mate/material goals; this PGN is an ordinary analysis position, not an accepted puzzle pack.' },
    scope: 'Owned metadata/embedded result hashes and native transcripts validated; trusted source prefixes/PVs legally replayed. No source collector/runtime revalidation, new native searches, or deeper mate/material proofs.' } };
}

async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check', 'Use --check or omit it to write derived artifacts.');
  const { result, pgn } = await review();
  for (const [suffix, text] of [['.full.review.json', JSON.stringify(result, null, 2) + '\n'], ['.rook-rescue.pgn', pgn]]) {
    const file = PREFIX + suffix;
    if (args[0] === '--check') assert.equal(lf(fs.readFileSync(file)), text, 'Derived audit changed.');
    else fs.writeFileSync(file, text);
  }
  console.log(`${args[0] === '--check' ? 'Checked' : 'Wrote'} 48 embedded results, 24 histories, native PVs and a 28-move defensive-goal audit. No searches.`);
  return result;
}
if (require.main === module) main().catch(error => { console.error('MultiPV full review:', error.message); process.exitCode = 1; });
module.exports = { inputs, validateSaved, immediateRescue, review, main };
