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
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/material-controls-laptop-001');
const plain = value => JSON.parse(JSON.stringify(value));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');
let loadedPromise;
const load = () => loadedPromise ||= controls.load();

function inputs() {
  const bytes = fs.readFileSync(PREFIX + '.sources.json'), manifest = JSON.parse(bytes), raw = {};
  assert.equal(manifest.schemaVersion, 1); assert.equal(manifest.format, 'levelup-material-controls-laptop-upload-001');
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
    assert.equal(certificates, 4);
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
  const cases = checked.loaded.cases.map(c => {
    const screen = screens.find(row => row.caseId === c.id), rows = proofs.filter(row => row.caseId === c.id), board = checked.loaded.rules.createBoard(c.fen);
    let san; try { san = board.san(screen.receipt.search.bestmove); } finally { board.dispose(); }
    return { id: c.id, requestedMoves: c.expectedMoves, nativeFirstMove: screen.receipt.search.bestmove, san,
      full: proofSummary(rows.find(row => row.mode === 'full')), restricted: proofSummary(rows.find(row => row.mode === 'restricted')),
      relevance: rows.find(row => row.mode === 'relevance')?.result.classification || null };
  });
  return plain({ schemaVersion: 1, format: 'levelup-material-controls-laptop-review-001', reviewedOn: '2026-12-10',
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
      scope: 'Four original-rule full/legacy strategy certificates replayed. Ordinary-comparison scope and result bindings validated; no fresh negative search or ordinary-certificate replay.' },
    cases, recommendation: 'Use a fresh node-only output with the same 10,000-visit limit first. Removing the watchdog may help capped questions, but does not resolve a deterministic settling/core unknown. Preserve the original run and frozen verifier.' });
}
function render(result) {
  const label = p => !p ? 'not scheduled' : `${p.reason === 'proof-time-limit' ? 'time cap' : p.reason === 'unresolved-settling-or-core-branch' ? 'model/horizon unknown' : p.status}; ${(p.elapsedMs / 1000).toFixed(3)}s / ${p.visits} visits`;
  const rows = result.cases.filter(c => c.requestedMoves === 2).map(c => `| ${c.id}: ${c.san} | ${label(c.full)} | ${label(c.restricted)} |`).join('\n');
  return `# Laptop material controls review\n\nAll seven native screens and nineteen stage decisions completed. The three one-move full-root controls passed again, and the archived positive also passed the legacy cross-check. Relevance remains two exclusive and one ordinary.\n\n| Two-move position | Full-root question | Restricted-first-move strategy |\n| --- | --- | --- |\n${rows}\n\nFive exact questions reached the 60-second watchdog; none reached the 10,000-visit limit. Three other questions returned a deterministic unresolved settling/core result before the watchdog. More time alone cannot resolve those fixed-model unknowns. Every exact query entered its requested one- or two-solver-move bound. No cache hits occurred.\n\nThe seven 1M-node MultiPV 3 screens reported ${(result.nativeSearchMs / 1000).toFixed(3)} seconds. Main/relevance proof stages reported ${(result.reportedProofAndRelevanceMs / 1000).toFixed(3)} seconds and ${result.reportedProofAndRelevanceVisits} visits. These are reported wall-time costs, not CPU profiling or comparable native/proof node units.\n\nThe retained owner/source/code/rules/engine receipts and all ${result.replay.journalChecksums} journal checksums match. Replayed ${result.replay.sourceHistoryPlies} source-history plies, ${result.replay.selectedPvPlies} selected PV plies, ${result.replay.nativeRawLines} raw native lines and four original-rule positive strategy certificates. The unchanged runner reconstructed every uploaded report field from a private temporary copy. No engine or proof search ran for this review, and original archives were not modified. Ordinary-comparison metadata was validated; its negative searches and ordinary-rule certificate were not independently rerun.\n\nUse the existing command in a fresh output directory, changing only the watchdog first:\n\n\`\`\`powershell\nnpm.cmd run puzzles:material:controls -- --out puzzle-results/material-controls-node-only --proof-ms 0\n\`\`\`\n\nThe default 10,000-visit ceiling remains, while the legacy cross-check is explicitly skipped because its unchanged verifier requires a positive watchdog. Resume retains original settings; it does not retry completed caps. Keep the previous folder. Node-only may expose a later visit limit or the same deterministic unknown; neither is a refutation of the intended tactic.\n`;
}
async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check');
  const result = await review();
  for (const [suffix, text] of [['.review.json', JSON.stringify(result, null, 2) + '\n'], ['.review.md', render(result)]]) {
    const file = PREFIX + suffix;
    if (args[0] === '--check') assert.equal(lf(fs.readFileSync(file)), text); else fs.writeFileSync(file, text);
  }
  console.log('Checked seven laptop screens, nineteen stages and four positive main certificates; no new searches.');
  return result;
}
if (require.main === module) main().catch(error => { console.error('Laptop material review:', error.message); process.exitCode = 1; });
module.exports = { PREFIX, inputs, validate, review, render, main };
