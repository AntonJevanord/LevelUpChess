'use strict';

// Strict reader for immutable probe metadata and its embedded result journal.
// This performs rule replay only; it does not repeat native engine searches.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const probe = require('./multipv-probe');
const { selectCoherentDepth, exactCentipawnGap } = require('./multipv-uci');
const { getPlayableProfile } = require('../../src/design-options');
const { createGatedRules } = require('../balance/grant-gating');
const ROOT = path.resolve(__dirname, '../..');
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const lf = value => value.toString('utf8').replace(/\r\n/g, '\n');

function validateSaved(owner, report) {
  const { hash, ...body } = owner;
  assert.equal(owner.format, probe.FORMAT, 'Unsupported probe format.');
  assert.equal(owner.schemaVersion, 1); assert.equal(sha(body), hash, 'Probe owner checksum mismatch.');
  assert.deepEqual(owner.identity.declaration, owner.declaration, 'Probe declaration disagrees with identity.');
  assert.equal(owner.identity.engineSha256, sha(fs.readFileSync(path.join(ROOT, 'stockfish/fairy-stockfish-levelup_x86-64.exe'))), 'Declared engine differs from the trusted bundled engine.');
  assert.deepEqual(owner.identity.implementations.map(r => r.file), probe.FILES, 'Probe implementation list changed.');
  for (const r of owner.identity.implementations) assert.equal(sha(lf(fs.readFileSync(path.join(ROOT, r.file)))), r.sha256LF, `Probe implementation receipt changed: ${r.file}.`);
  probe.validateSettings(owner.declaration.settings);
  assert.equal(report.ownerHash, hash); assert.equal(report.runId, owner.runId);
  const positions = owner.declaration.positions, seen = new Set(), rows = [];
  assert(positions.length > 0 && positions.length <= owner.declaration.settings.maxPositions);
  assert.equal(report.positions.length, positions.length);
  assert.equal(new Set(positions.map(p => p.id)).size, positions.length, 'Duplicate declared position.');
  for (const position of report.positions) {
    const declared = positions.find(p => p.id === position.id); assert(declared, 'Undeclared report position.');
    for (const row of position.results) {
      const { hash: rowHash, ...rowBody } = row, key = row.positionId + ':' + row.multipv;
      assert(!seen.has(key), 'Duplicate result arm.'); seen.add(key);
      assert.equal(rowHash, sha(rowBody), 'Embedded result checksum mismatch.'); assert.equal(row.ownerHash, hash);
      assert.equal(row.positionId, position.id); assert.equal(row.positionHash, sha(declared));
      assert([1, 3].includes(row.multipv)); assert.equal(row.search.requestedMultiPV, row.multipv);
      assert.equal(row.search.nodeBudget, owner.declaration.settings.nodes);
      assert(Number.isFinite(row.search.elapsedMs) && row.search.elapsedMs >= 0);
      const parsed = selectCoherentDepth(row.search.rawLines, Math.min(row.multipv, declared.annotation.legalMoves), row.search.bestmove);
      for (const key of ['complete', 'depth', 'maximumDepth', 'lines', 'finalStats', 'bestmoveConsistent', 'newerDepthIncomplete']) assert.deepEqual(parsed[key], row.search[key], `Saved transcript disagrees with ${key}.`);
      assert.deepEqual(exactCentipawnGap(parsed), row.search.gap, 'Saved gap disagrees with raw transcript.'); rows.push(row);
    }
  }
  const rendered = probe.report(owner, rows, report.stopped);
  assert.deepEqual(rendered.value, report, 'Report does not reproduce from embedded rows.');
  return { rows, markdown: rendered.markdown };
}

async function validateEvidence(owner, report, { sourceGameBytes } = {}) {
  const { rows, markdown } = validateSaved(owner, report), rulesByHash = new Map(), profilesByHash = new Map();
  let sourceGames = null;
  if (sourceGameBytes !== undefined) {
    assert.equal(owner.declaration.sources.length, 1, 'A single source journal can only verify a single-source probe.');
    const receipt = owner.declaration.sources[0].files.find(r => r.file === 'games.jsonl'); assert(receipt);
    assert.equal(sha(sourceGameBytes), receipt.sha256, 'Source journal differs from the declared receipt.');
    sourceGames = sourceGameBytes.toString('utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  }
  for (const p of owner.declaration.profiles) {
    assert(!profilesByHash.has(p.hash), 'Duplicate declared profile.');
    const trusted = getPlayableProfile(p.variant);
    assert(trusted, 'Unknown trusted playable profile.'); assert.equal(trusted.hash, p.hash); assert.equal(trusted.config, p.config);
    profilesByHash.set(p.hash, trusted); rulesByHash.set(p.hash, await createGatedRules({ profile: trusted }));
  }
  const positions = []; let historyPlies = 0, pvPlies = 0;
  for (const p of owner.declaration.positions) {
    const rules = rulesByHash.get(p.profileHash), profile = profilesByHash.get(p.profileHash);
    assert(rules, 'Unknown position profile.'); assert.equal(p.variant, profile.variant);
    let source = null;
    if (sourceGames) {
      const matches = sourceGames.filter(r => r.runId === p.source.runId && r.id === p.gameId && r.attempt === p.source.attempt);
      assert.equal(matches.length, 1, 'Source game identity is absent or ambiguous.'); source = matches[0];
      assert.equal(source.status, 'completed'); assert.equal(source.startFen, p.initialFen);
      assert.equal(source.profileHash, p.profileHash); assert.equal(source.engineSha256, p.source.engineSha256);
      assert.deepEqual(source.moves.slice(0, p.ply), p.initialMoves);
    }
    assert.equal(p.ply, p.initialMoves.length); assert(p.ply > 0);
    const board = rules.createBoard(p.initialFen); let previousSan = null;
    try {
      for (const move of p.initialMoves) { previousSan = board.san(move); assert(board.push(move), 'Illegal saved source prefix.'); historyPlies++; }
      assert.equal(board.fen(), p.fen); assert.equal(board.turn(), p.solverColor); assert(!board.outcome());
      assert.equal(board.isCheck(), p.annotation.rootInCheck); assert.equal(board.moves().length, p.annotation.legalMoves);
      assert.equal(Boolean(previousSan?.includes('x')), p.annotation.afterRecordedCapture);
      assert.equal(p.annotation.previousMove, p.initialMoves.at(-1));
      assert.equal(p.annotation.previousCaptureSquare, p.annotation.afterRecordedCapture ? p.initialMoves.at(-1).slice(2, 4) : null);
      assert.equal(p.signals.includes('after-capture'), p.annotation.afterRecordedCapture);
      const recaptures = p.annotation.afterRecordedCapture
        ? board.moves().filter(move => move.slice(2, 4) === p.annotation.previousCaptureSquare && board.san(move).includes('x')) : [];
      assert.deepEqual(recaptures, p.annotation.legalRecaptures);
    } finally { board.dispose(); }
    const candidate = { rules, fen: p.fen, ply: p.ply, signals: p.signals, game: { record: { moves: p.initialMoves } } };
    const results = rows.filter(row => row.positionId === p.id);
    for (const row of results) {
      probe.validateLines(row.search, candidate); assert.deepEqual(probe.nomination(row.search, candidate), row.nomination, 'Saved nomination disagrees with rules and transcript.');
      for (const line of row.search.lines) pvPlies += line.pv.length;
    }
    positions.push({ position: p, rules, profile, candidate, source, results });
  }
  return { rows, positions, rulesByHash, profilesByHash, markdown,
    verification: { embeddedResults: rows.length, replayedHistories: positions.length, historyPlies, legalNativePVPlies: pvPlies,
      declaredEngineAndCodeReceiptsMatch: true, trustedProfileMatches: true, reportJsonReproduced: true,
      retainedSourceJournalMatches: sourceGames !== null,
      scope: 'Uploaded metadata checksums, raw transcript snapshots and trusted-rule histories/PVs replayed. A supplied source journal is checked against its original digest. Collector runtime and native searches are not repeated.' } };
}

module.exports = { validateSaved, validateEvidence };
