#!/usr/bin/env node
'use strict';

// Read-only evidence replay. A private temporary copy lets the unchanged laptop
// runner reconstruct its report without touching uploaded or archived inputs.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const runner = require('./puzzles/material-controls-run');
const controls = require('./verify-material-controls');
const model = require('../src/puzzle-data');
const previousAudit = require('./review-material-controls-laptop-001');
const { parseMultiPVInfo } = require('./puzzles/multipv-uci');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/material-controls-node-only-001');
const plain = value => JSON.parse(JSON.stringify(value));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');
let loadedPromise;
const load = () => loadedPromise ||= controls.load();
let previousPromise;
const previous = () => previousPromise ||= (async () => { const evidence = previousAudit.inputs(); await previousAudit.validate(evidence); return evidence; })();

function inputs() {
  const bytes = fs.readFileSync(PREFIX + '.sources.json'), manifest = JSON.parse(bytes), raw = {};
  assert.equal(manifest.schemaVersion, 1); assert.equal(manifest.format, 'levelup-material-controls-node-only-upload-001');
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file); assert.equal(source.compression, 'gzip'); assert(!raw[source.role]);
    const file = path.join(path.dirname(PREFIX), source.file), stat = fs.lstatSync(file);
    assert(stat.isFile() && !stat.isSymbolicLink());
    const archive = fs.readFileSync(file); assert.equal(archive.length, source.archiveBytes); assert.equal(runner.sha(archive), source.archiveSha256);
    const uncompressed = zlib.gunzipSync(archive); assert.equal(uncompressed.length, source.rawBytes); assert.equal(runner.sha(uncompressed), source.rawSha256);
    raw[source.role] = uncompressed;
  }
  assert.deepEqual(Object.keys(raw).sort(), ['controls.json', 'proofs.jsonl', 'report.json', 'screens.jsonl']);
  const journal = name => { const text = raw[name].toString('utf8'); assert(text.endsWith('\n')); return text.trim().split('\n').map(JSON.parse); };
  return { owner: JSON.parse(raw['controls.json']), report: JSON.parse(raw['report.json']), proofs: journal('proofs.jsonl'), screens: journal('screens.jsonl'), manifestSha256LF: runner.sha(lf(bytes)) };
}

async function validate(evidence) {
  const loaded = await load(), root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-laptop-review-')), out = path.join(root, 'run');
  let certificates = 0, calls = 0;
  const forbidden = () => { calls++; throw new Error('The archive review must not start a new search or proof.'); };
  fs.mkdirSync(out);
  try {
    fs.writeFileSync(path.join(out, 'controls.json'), JSON.stringify(evidence.owner) + '\n');
    for (const [name, rows] of [['screens.jsonl', evidence.screens], ['proofs.jsonl', evidence.proofs]]) fs.writeFileSync(path.join(out, name), rows.map(JSON.stringify).join('\n') + '\n');
    const report = await runner.run({ out, resume: true, enginePath: path.join(ROOT, 'stockfish/fairy-stockfish-levelup_x86-64.exe'), log() {} }, {
      loadCases: async () => loaded,
      Engine: class { constructor() { forbidden(); } },
      boundProof: forbidden, legacyProof: forbidden, classifyRelevance: forbidden,
      replay: async (puzzle, options) => { const result = await model.replayPuzzle(puzzle, options); certificates++; return result; },
    });
    assert.deepEqual(plain(report), evidence.report); assert.equal(calls, 0);
    assert.equal(report.state, 'complete'); assert.equal(report.nativeQueries, 7); assert.equal(report.completedStages, 19);
    assert.equal(certificates, 3);
    return { loaded, report, certificates, newSearchOrProofCalls: calls };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

function proofSummary(row) {
  if (!row) return null;
  const p = row.result;
  return { mode: row.mode, status: p.status, reason: p.reason, visits: p.nodes, elapsedMs: p.elapsedMs,
    requestedBound: p.metrics?.requestedBound, boundsEntered: p.metrics?.boundsEntered,
    coreQueries: p.metrics?.coreQueries, settlingQueries: p.metrics?.settleQueries,
    stoppedPhase: p.metrics?.stoppedPhase, remainingInPhase: p.metrics?.remainingInPhase,
    cacheHits: p.metrics?.cacheHits, cacheEntries: p.metrics?.cacheEntries,
    certificateReplayed: row.strategyCertificateReplayed, fullRootUniquenessAudited: row.fullRootUniquenessAudited };
}
async function review() {
  const evidence = inputs(), checked = await validate(evidence), { proofs, screens, owner } = evidence;
  const exact = proofs.filter(row => ['full', 'restricted'].includes(row.mode)), unknown = exact.filter(row => row.result.status === 'unproven');
  const prior = await previous(), comparison = compareRuns(evidence, prior);
  const cases = checked.loaded.cases.map(c => {
    const screen = screens.find(row => row.caseId === c.id), rows = proofs.filter(row => row.caseId === c.id), board = checked.loaded.rules.createBoard(c.fen);
    let san; try { san = board.san(screen.receipt.search.bestmove); } finally { board.dispose(); }
    return { id: c.id, requestedMoves: c.expectedMoves, nativeFirstMove: screen.receipt.search.bestmove, san,
      full: proofSummary(rows.find(row => row.mode === 'full')), restricted: proofSummary(rows.find(row => row.mode === 'restricted')),
      relevance: rows.find(row => row.mode === 'relevance')?.result.classification || null };
  });
  return plain({ schemaVersion: 1, format: 'levelup-material-controls-node-only-review-001', reviewedOn: '2026-12-10',
    manifestSha256LF: evidence.manifestSha256LF, implementationSha256LF: runner.sha(lf(fs.readFileSync(__filename))),
    ownerHash: owner.hash, engineSha256: owner.identity.engineSha256, settings: owner.settings,
    nativeQueries: screens.length, completedStageDecisions: proofs.length, nativeSearchMs: evidence.report.nativeSearchMs,
    reportedProofAndRelevanceMs: proofs.reduce((sum, row) => sum + (row.result.elapsedMs ?? row.result.proof?.elapsedMs ?? 0), 0),
    reportedProofAndRelevanceVisits: proofs.reduce((sum, row) => sum + (row.result.nodes ?? row.result.proof?.nodes ?? 0), 0),
    unknowns: { exact: unknown.length, timeLimited: unknown.filter(row => row.result.reason === 'proof-time-limit').length,
      nodeLimited: unknown.filter(row => row.result.reason === 'proof-node-limit').length,
      modelOrHorizonLimited: unknown.filter(row => row.result.reason === 'unresolved-settling-or-core-branch').length },
    replay: { ownerSourceCodeRulesAndEngineReceipts: true, journalChecksums: screens.length + proofs.length,
      nativeRawLines: screens.reduce((sum, row) => sum + row.receipt.search.rawLines.length, 0),
      sourceHistoryPlies: screens.reduce((sum, row) => sum + row.receipt.position.initialMoves.length, 0),
      selectedPvPlies: screens.reduce((sum, row) => sum + row.receipt.search.lines.reduce((n, line) => n + line.pv.length, 0), 0),
      mainStrategyCertificates: checked.certificates, reportReconstructed: true, newSearchOrProofCalls: checked.newSearchOrProofCalls,
      scope: 'Three original-rule full strategy certificates replayed; the legacy stage was explicitly skipped. Ordinary-comparison scope and result bindings validated; no fresh negative search or ordinary-certificate replay.' },
    cases, comparison, recommendation: 'Do not launch another blanket budget increase yet. Trace fixed-model unknowns and measure settling cost on the retained controls; preserve both runs and the frozen verifier.' });
}
function compareRuns(current, prior) {
  assert.deepEqual(current.owner.identity, prior.owner.identity);
  const expectedSettings = { ...prior.owner.settings, proofMs: 0 };
  assert.deepEqual(current.owner.settings, expectedSettings);
  const positionPairs = current.screens.map(screen => {
    const old = prior.screens.find(row => row.caseId === screen.caseId); assert(old);
    for (const key of ['position', 'settings', 'nativeParity']) assert.deepEqual(screen.receipt[key], old.receipt[key]);
    const search = screen.receipt.search, before = old.receipt.search;
    assert.equal(search.bestmove, before.bestmove); assert.equal(search.depth, before.depth);
    assert.deepEqual(search.lines.map(({ score, pv }) => ({ score, pv })), before.lines.map(({ score, pv }) => ({ score, pv })));
    const withoutPerformance = raw => { const parsed = parseMultiPVInfo(raw); if (!parsed) return raw; const { raw: original, nps, time, ...fields } = parsed; return fields; };
    assert.deepEqual(search.rawLines.map(withoutPerformance), before.rawLines.map(withoutPerformance));
    return { caseId: screen.caseId, selectedScorePvsIdentical: true, rootAndMoveParityIdentical: true,
      nativeDepth: search.depth, nativeRawLinesIdentical: isEqual(search.rawLines, before.rawLines), nativeRawPayloadsIdenticalExceptPerformance: true };
  });
  const exact = rows => rows.filter(row => ['full', 'restricted'].includes(row.mode));
  const cost = rows => ({ reportedMs: rows.reduce((sum, row) => sum + row.result.elapsedMs, 0), visits: rows.reduce((sum, row) => sum + row.result.nodes, 0) });
  const before = exact(prior.proofs), after = exact(current.proofs);
  assert.equal(before.length, after.length);
  const questions = after.map(row => {
    const old = before.find(p => p.caseId === row.caseId && p.mode === row.mode); assert(old);
    assert.equal(row.requestedMoves, old.requestedMoves); assert.equal(row.rootMove, old.rootMove);
    return { caseId: row.caseId, mode: row.mode, before: proofSummary(old), after: proofSummary(row) };
  });
  return { priorOwnerHash: prior.owner.hash, sameEngineSourceCodeRules: true, changedSetting: 'proofMs: 60000 -> 0',
    positions: positionPairs, matchedExactQuestions: questions.length, before: cost(before), after: cost(after), questions,
    scope: 'All selected native scores/PVs and proof hints match. Raw native lines include differing timing/NPS fields. Costs are reported wall times, not a controlled CPU speed comparison; legacy is excluded from matched exact costs.' };
}
function isEqual(a, b) { try { assert.deepEqual(a, b); return true; } catch { return false; } }
function render(result) {
  const label = p => !p ? 'not scheduled' : `${p.reason === 'proof-node-limit' ? 'visit cap' : p.reason === 'unresolved-settling-or-core-branch' ? 'model/horizon unknown' : p.status}; ${(p.elapsedMs / 1000).toFixed(3)}s / ${p.visits} visits`;
  const rows = result.cases.filter(c => c.requestedMoves === 2).map(c => `| ${c.id}: ${c.san} | ${label(c.full)} | ${label(c.restricted)} |`).join('\n');
  return `# Node-only material controls review\n\nThe three one-move full-root positives passed again. All four two-move roots remain unresolved: five questions now reach the visit cap and three return the same fixed-model unknowns. No new puzzle was verified. The legacy cross-check was explicitly skipped, as declared for node-only mode.\n\n| Two-move position | Full-root question | Restricted-first-move strategy |\n| --- | --- | --- |\n${rows}\n\nAll five former time caps reached 10,001 visits, the counter value at which the 10,000-visit ceiling interrupts the next operation. Removing the clock allowed more work but no new conclusion. Qf7+ full/restricted and Be7+ restricted stopped with the same model/core unknown at exactly the same visit counts as before. No exact query recorded a cache hit.\n\nThe seven 1M-node MultiPV 3 searches reported ${(result.nativeSearchMs / 1000).toFixed(3)} seconds. All main/relevance proof work reported ${(result.reportedProofAndRelevanceMs / 1000).toFixed(3)} seconds and ${result.reportedProofAndRelevanceVisits} visits. Matched exact questions used ${(result.comparison.before.reportedMs / 1000).toFixed(3)} seconds / ${result.comparison.before.visits} visits before, versus ${(result.comparison.after.reportedMs / 1000).toFixed(3)} seconds / ${result.comparison.after.visits} visits now. These are reported wall-time costs, not CPU profiling or interchangeable native/proof node counts.\n\nThe engine, source, code and rules identities match the timed run. Only proofMs changed from 60000 to 0. All seven selected native scores/PVs and ordering hints are identical; raw native lines differ in performance fields. The three unchanged deterministic unknowns demonstrate a model limit rather than insufficient elapsed time.\n\nAll owner/source/code/rules/engine receipts and ${result.replay.journalChecksums} journal checksums match. Replayed ${result.replay.sourceHistoryPlies} history plies, ${result.replay.selectedPvPlies} selected PV plies, ${result.replay.nativeRawLines} raw native lines and three original-rule positive certificates. The unchanged runner reconstructed the entire uploaded report on a temporary copy. Ordinary-comparison metadata was validated; its negative searches and ordinary-rule certificate were not independently rerun. No new engine or proof query ran, and original archives remain unchanged.\n\nKeep both runs. Investigate the fixed settling/core unknowns and measure settling work before another blanket budget increase. This is not a refutation of any intended tactic.\n`;
}
async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check');
  const result = await review();
  for (const [suffix, text] of [['.review.json', JSON.stringify(result, null, 2) + '\n'], ['.review.md', render(result)]]) {
    const file = PREFIX + suffix;
    if (args[0] === '--check') assert.equal(lf(fs.readFileSync(file)), text); else fs.writeFileSync(file, text);
  }
  console.log('Checked seven node-only screens, nineteen stages, three positive certificates and the timed comparison; no new searches.');
  return result;
}
if (require.main === module) main().catch(error => { console.error('Node-only material review:', error.message); process.exitCode = 1; });
module.exports = { PREFIX, inputs, validate, compareRuns, review, render, main };
