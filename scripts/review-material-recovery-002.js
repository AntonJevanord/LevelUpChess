#!/usr/bin/env node
'use strict';

// Reconstruct the uploaded completed campaign without native or proof search.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const runner = require('./puzzles/material-recovery-run');
const { replayMaterialRecovery } = require('./puzzles/material-recovery-replay');
const earlier = require('./review-material-recovery-001');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/material-recovery-002');
const plain = value => JSON.parse(JSON.stringify(value));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');
const CASES = ['archived-positive', 'authored-03', 'authored-04', 'authored-05', 'authored-06'];

function inputs() {
  const bytes = fs.readFileSync(PREFIX + '.sources.json'), manifest = JSON.parse(bytes), raw = {};
  assert.equal(manifest.schemaVersion, 1); assert.equal(manifest.format, 'levelup-material-recovery-upload-002');
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file); assert.equal(source.compression, 'gzip'); assert(!raw[source.role]);
    const file = path.join(path.dirname(PREFIX), source.file), stat = fs.lstatSync(file); assert(stat.isFile() && !stat.isSymbolicLink());
    const archive = fs.readFileSync(file); assert.equal(archive.length, source.archiveBytes); assert.equal(runner.sha(archive), source.archiveSha256);
    const unpacked = zlib.gunzipSync(archive); assert.equal(unpacked.length, source.rawBytes); assert.equal(runner.sha(unpacked), source.rawSha256); raw[source.role] = unpacked;
  }
  assert.deepEqual(Object.keys(raw).sort(), ['inputs.json', 'proofs.jsonl', 'recovery.json', 'report.json', 'report.md']);
  const text = raw['proofs.jsonl'].toString('utf8'); assert(text.endsWith('\n'));
  return { owner: JSON.parse(raw['recovery.json']), bundle: JSON.parse(raw['inputs.json']), report: JSON.parse(raw['report.json']),
    reportMarkdown: lf(raw['report.md']), proofs: text.trim().split('\n').map(JSON.parse), manifestSha256LF: runner.sha(lf(bytes)) };
}

async function validate(evidence) {
  assert.deepEqual(evidence.owner.selection, CASES);
  assert.deepEqual(evidence.owner.settings, { proofNodes: 80000, proofMs: 0, minimumGain: 200, settlePlies: 4 });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-recovery80-review-')), out = path.join(root, 'run');
  const certificates = []; let newProofCalls = 0;
  const forbidden = () => { newProofCalls++; throw new Error('The recovery archive review must not start a new proof.'); };
  fs.mkdirSync(out);
  try {
    fs.writeFileSync(path.join(out, 'recovery.json'), JSON.stringify(evidence.owner) + '\n');
    fs.writeFileSync(path.join(out, 'inputs.json'), JSON.stringify(evidence.bundle) + '\n');
    fs.writeFileSync(path.join(out, 'proofs.jsonl'), evidence.proofs.map(JSON.stringify).join('\n') + '\n');
    const result = await runner.run({ resume: out, log() {} }, { prove: forbidden, classify: forbidden,
      replay: async (puzzle, options) => {
        const replay = await replayMaterialRecovery(puzzle, options);
        certificates.push({ fen: puzzle.fen, firstMove: puzzle.solution.move, replay }); return replay;
      } });
    assert.deepEqual(plain(result), evidence.report); assert.equal(fs.readFileSync(path.join(out, 'report.md'), 'utf8'), evidence.reportMarkdown);
    assert.equal(result.state, 'complete'); assert.equal(result.completedStages, 14); assert.equal(result.scheduledStages, 14);
    assert.equal(result.reusedNativeQueries, 5); assert.equal(result.newNativeQueries, 0); assert.equal(newProofCalls, 0); assert.equal(certificates.length, 2);
    const old = earlier.inputs(), withoutCases = ({ cases, ...rest }) => rest;
    assert.deepEqual(evidence.bundle, old.bundle);
    assert.deepEqual(withoutCases(evidence.owner.identity), withoutCases(old.owner.identity));
    assert.deepEqual(evidence.owner.settings, { ...old.owner.settings, proofNodes: 80000 });
    const full = evidence.proofs.filter(row => row.mode === 'full'), restricted = evidence.proofs.filter(row => row.mode === 'restricted');
    assert.equal(full.filter(row => row.result.status === 'proved').length, 1);
    assert.equal(full.filter(row => row.result.reason === 'proof-node-limit').length, 4);
    assert.equal(restricted.filter(row => row.result.status === 'proved').length, 1);
    assert.equal(restricted.filter(row => row.result.reason === 'full-cap-before-first-strategy-completed').length, 3);
    const strategy = restricted.find(row => row.result.status === 'proved'); assert.equal(strategy.caseId, 'authored-04');
    assert.equal(strategy.rootMove, 'b7f7'); assert.equal(strategy.fullRootUniquenessAudited, false); assert.equal(strategy.result.rootUniquenessAudited, false);
    const accepted = full.find(row => row.result.status === 'proved'); assert.equal(accepted.caseId, 'archived-positive'); assert.equal(accepted.fullRootUniquenessAudited, true);
    const relevance = evidence.proofs.find(row => row.caseId === accepted.caseId && row.mode === 'relevance'); assert.equal(relevance.result.classification, 'exclusive');
    return { result, certificates, newProofCalls, earlier: old, matchedInputsAndImplementation: true };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

async function review() {
  const evidence = inputs(), checked = await validate(evidence);
  const proofRows = evidence.proofs.filter(row => row.result.status !== 'skipped');
  const totals = {
    mainProofMs: proofRows.filter(row => row.mode !== 'relevance').reduce((sum, row) => sum + row.result.elapsedMs, 0),
    movementProofMs: proofRows.filter(row => row.mode === 'relevance').reduce((sum, row) => sum + (row.result.proof?.elapsedMs || 0), 0),
    mainProofVisits: proofRows.filter(row => row.mode !== 'relevance').reduce((sum, row) => sum + row.result.nodes, 0),
    movementProofVisits: proofRows.filter(row => row.mode === 'relevance').reduce((sum, row) => sum + (row.result.proof?.nodes || 0), 0),
    stageWallMs: evidence.proofs.reduce((sum, row) => sum + row.wallElapsedMs, 0),
    certificateReplayMs: evidence.proofs.reduce((sum, row) => sum + row.certificateReplayMs, 0)
  };
  return plain({ schemaVersion: 1, format: 'levelup-material-recovery-review-002', reviewedOn: '2026-12-10',
    manifestSha256LF: evidence.manifestSha256LF, implementationSha256LF: runner.sha(lf(fs.readFileSync(__filename))), ownerHash: evidence.owner.hash,
    method: checked.result.method, settlingPolicy: checked.result.settlingPolicy, settings: evidence.owner.settings,
    stageDecisions: evidence.proofs.length, fullRootProved: 1, fullRootVisitLimited: 4, restrictedStrategiesProved: 1,
    independentlyReplayedMainCertificates: checked.certificates.length, newProofCalls: checked.newProofCalls,
    reusedNativeQueries: checked.result.reusedNativeQueries, newNativeQueries: checked.result.newNativeQueries,
    sourceHistoryAndGoalBindingsValidated: true, reportReconstructed: true, matchedEarlierInputsAndImplementation: checked.matchedInputsAndImplementation,
    totals, cases: checked.result.results.map(c => ({ caseId: c.caseId,
      earlier2k: checked.earlier.report.results.find(old => old.caseId === c.caseId)?.full, baseline: c.baseline, full: c.full,
      restricted: c.stages.find(stage => stage.mode === 'restricted'), relevance: c.stages.find(stage => stage.mode === 'relevance')?.status })),
    certificates: checked.certificates,
    recommendation: 'Retain the known full-root positive and the owned Qf7+ recovery strategy; all four authored two-move full-root questions remain unknown. Diagnose proof work and alternate-root refutation before another blanket budget increase or broad material mining.' });
}
function render(result) {
  const rows = result.cases.map(c => `| ${c.caseId} | ${c.earlier2k.status} | ${c.full.status}${c.full.reason ? ' / ' + c.full.reason : ''} | ${c.full.nodes} | ${(c.full.elapsedMs / 1000).toFixed(3)} | ${c.restricted?.status || 'not scheduled'} | ${c.relevance} |`).join('\n');
  const recovery = result.certificates.find(c => c.firstMove === 'b7f7').replay;
  return `# Material recovery 80k review\n\nThe five-position follow-up completed all fourteen stage decisions using the same copied native analyses, rules, source histories and verifier code as the 2,000-visit integration run. Its only proof-setting change was 80,000 visits per question; there was no time watchdog and no new engine search or source game. Every uploaded owner, input, stage checksum and accepted strategy validates, and both reports were reproduced on a private copy without new proof work.\n\n| Case | Earlier 2k full-root | Recovery 80k full-root | Visits | Reported proof seconds | Restricted strategy | Movement comparison |\n| --- | --- | --- | ---: | ---: | --- | --- |\n${rows}\n\nThe archived one-move Pegasus capture is again a full-root positive under the stronger recovery policy, and its ordinary-movement counterfactual is exhaustively refuted. This retains a known exclusive puzzle rather than discovering a new one. The owned restricted Qf7+ strategy independently replayed with ${recovery.recoveries} non-capturing recovery nodes, ${recovery.checkingDefenses} checking defenses and ${recovery.leaves} core leaves. It does not establish uniqueness over the other legal first moves. Its full-root search considered ${result.cases.find(c => c.caseId === 'authored-04').full.metrics.rootMovesConsidered.length} first moves before capping.\n\nThe other three two-move full-root searches exhausted their budgets within their first hinted strategy. Their restricted probes were correctly skipped to avoid repeating that same capped work. All four authored two-move questions remain unresolved: the caps are not refutations and do not establish ambiguity or absence of a tactic.\n\nMain proof work reports ${(result.totals.mainProofMs / 60000).toFixed(2)} minutes / ${result.totals.mainProofVisits.toLocaleString('en-US')} visits. The movement counterfactual adds ${(result.totals.movementProofMs / 1000).toFixed(3)} seconds / ${result.totals.movementProofVisits} visits. Recorded stage wall time totals ${(result.totals.stageWallMs / 60000).toFixed(2)} minutes and includes ${(result.totals.certificateReplayMs / 1000).toFixed(3)} seconds of independent replay. This is reported stage cost, not a wall-clock speed comparison across machines or verifier policies.\n\nThe experiment establishes that quiet recovery works but does not yet establish efficient broad material mining. Profile branch refutation, static probes, settling horizons and board/API costs on these fixed controls before another blanket budget increase. The old miner/viewer remains unchanged, and no new puzzle pack is exported.\n`;
}
async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check'); const result = await review();
  for (const [suffix, text] of [['.review.json', JSON.stringify(result, null, 2) + '\n'], ['.review.md', render(result)]]) {
    const file = PREFIX + suffix; if (args[0] === '--check') assert.equal(lf(fs.readFileSync(file)), text); else fs.writeFileSync(file, text);
  }
  console.log('Replayed the uploaded 80k recovery campaign and both accepted strategies; no new proof or native search.'); return result;
}
if (require.main === module) main().catch(error => { console.error('Material recovery 80k review:', error.message); process.exitCode = 1; });
module.exports = { PREFIX, inputs, validate, review, render, main };
