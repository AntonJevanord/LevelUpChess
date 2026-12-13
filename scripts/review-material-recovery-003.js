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
const earlier = require('./review-material-recovery-002');
const { Chess } = require('chess.js');
const { pieceMap } = require('../src/profile-fen');
const { buildOrdinaryCounterfactual } = require('./puzzles/variant-relevance');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/material-recovery-003');
const plain = value => JSON.parse(JSON.stringify(value));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');
const CASES = ['archived-positive', 'authored-03', 'authored-04', 'authored-05', 'authored-06'];

function inputs() {
  const bytes = fs.readFileSync(PREFIX + '.sources.json'), manifest = JSON.parse(bytes), raw = {};
  assert.equal(manifest.schemaVersion, 1); assert.equal(manifest.format, 'levelup-material-recovery-upload-003');
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file); assert.equal(source.compression, 'gzip'); assert(!raw[source.role]);
    const file = path.join(path.dirname(PREFIX), source.file), stat = fs.lstatSync(file); assert(stat.isFile() && !stat.isSymbolicLink());
    const archive = fs.readFileSync(file); assert.equal(archive.length, source.archiveBytes); assert.equal(runner.sha(archive), source.archiveSha256);
    const unpacked = zlib.gunzipSync(archive); assert.equal(unpacked.length, source.rawBytes); assert.equal(runner.sha(unpacked), source.rawSha256); raw[source.role] = unpacked;
  }
  assert.deepEqual(Object.keys(raw).sort(), ['inputs.json', 'proofs.jsonl', 'recovery.json', 'report.json']);
  const text = raw['proofs.jsonl'].toString('utf8'); assert(text.endsWith('\n'));
  return { owner: JSON.parse(raw['recovery.json']), bundle: JSON.parse(raw['inputs.json']), report: JSON.parse(raw['report.json']),
    proofs: text.trim().split('\n').map(JSON.parse), manifestSha256LF: runner.sha(lf(bytes)) };
}

// A fixture-specific independent rules adapter. The counterfactual has one
// custom Pegasus letter f, now moving as N, no ordinary knights, no reserve,
// no gate/castling rights and no promotion within any replayed local position.
// chess.js supplies the movement/check/terminal rules, while FEN keeps f for
// the original declared material accounting and exact certificate comparison.
function ordinaryGameFactory(variant) {
  return async (fen, requestedVariant) => {
    assert.equal(requestedVariant, variant);
    const fields = fen.split(' '); assert.equal(fields.length, 6);
    assert(fields[0].endsWith('[]')); assert.equal(fields[2], '-');
    const placement = fields[0].slice(0, -2);
    assert(/^[1-8pPrRbBqQkKfF/]+$/.test(placement));
    fields[0] = placement.replace(/f/g, 'n').replace(/F/g, 'N');
    const game = new Chess(fields.join(' ')), epHistory = []; let recordedEp = fields[3];
    return { variant, turn: () => game.turn(), isCheck: () => game.isCheck(), isGameOver: () => game.isGameOver(),
      // Chess discards an uncapturable double-step target on move creation.
      // Native FEN retains it, so preserve that report-only metadata from the
      // actual pawn move while Chess still decides legal en-passant captures.
      fen() { const parts = game.fen({ forceEnpassantSquare: true }).split(' '); parts[0] = parts[0].replace(/n/g, 'f').replace(/N/g, 'F') + '[]'; parts[3] = recordedEp; return parts.join(' '); },
      moves(options) { assert.equal(options?.verbose, true); const records = game.moves({ verbose: true });
        assert(records.every(record => !record.promotion), 'The independent fixture adapter does not alias promoted knights.'); return records; },
      move(record) { assert(!record.promotion && !record.gate && !record.drop); const made = game.move(record);
        epHistory.push(recordedEp); recordedEp = made.piece === 'p' && Math.abs(Number(made.from[1]) - Number(made.to[1])) === 2
          ? made.from[0] + (Number(made.from[1]) + Number(made.to[1])) / 2 : '-'; return made; },
      undo() { const made = game.undo(); if (made) recordedEp = epHistory.pop(); return made; }, dispose() {} };
  };
}

async function validate(evidence) {
  assert.deepEqual(evidence.owner.selection, CASES);
  assert.deepEqual(evidence.owner.settings, { proofNodes: 320000, proofMs: 0, minimumGain: 200, settlePlies: 4 });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-recovery320-review-')), out = path.join(root, 'run');
  const certificates = []; let newProofCalls = 0;
  const forbidden = () => { newProofCalls++; throw new Error('The recovery archive review must not start a new proof.'); };
  fs.mkdirSync(out);
  try {
    fs.writeFileSync(path.join(out, 'recovery.json'), JSON.stringify(evidence.owner) + '\n');
    fs.writeFileSync(path.join(out, 'inputs.json'), JSON.stringify(evidence.bundle) + '\n');
    fs.writeFileSync(path.join(out, 'proofs.jsonl'), evidence.proofs.map(JSON.stringify).join('\n') + '\n');
    const input = await runner.loadInputs({ bundle: evidence.bundle });
    const result = await runner.run({ resume: out, log() {} }, { loadInputs: async () => input, prove: forbidden, classify: forbidden,
      replay: async (puzzle, options) => {
        const replay = await replayMaterialRecovery(puzzle, options);
        certificates.push({ fen: puzzle.fen, firstMove: puzzle.solution.move, replay }); return replay;
      } });
    assert.deepEqual(plain(result), evidence.report);
    const reconstructedMarkdown = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
    assert.equal(result.state, 'complete'); assert.equal(result.completedStages, 14); assert.equal(result.scheduledStages, 14);
    assert.equal(result.reusedNativeQueries, 5); assert.equal(result.newNativeQueries, 0); assert.equal(newProofCalls, 0); assert.equal(certificates.length, 2);
    const old = earlier.inputs();
    assert.deepEqual(evidence.bundle, old.bundle);
    assert.deepEqual(evidence.owner.identity, old.owner.identity);
    assert.deepEqual(evidence.owner.settings, { ...old.owner.settings, proofNodes: 320000 });
    const full = evidence.proofs.filter(row => row.mode === 'full'), restricted = evidence.proofs.filter(row => row.mode === 'restricted');
    assert.equal(full.filter(row => row.result.status === 'proved').length, 2);
    assert.equal(full.filter(row => row.result.reason === 'proof-node-limit').length, 3);
    assert.equal(restricted.filter(row => row.result.status === 'proved').length, 0);
    assert.equal(restricted.filter(row => row.result.reason === 'full-cap-before-first-strategy-completed').length, 3);
    assert.equal(restricted.find(row => row.caseId === 'authored-04').result.reason, 'full-root-already-proved');
    const acceptedIds = full.filter(row => row.result.status === 'proved').map(row => row.caseId);
    assert.deepEqual(acceptedIds, ['archived-positive', 'authored-04']);
    for (const row of full.filter(row => row.result.status === 'proved')) assert.equal(row.fullRootUniquenessAudited, true);
    const knownRelevance = evidence.proofs.find(row => row.caseId === 'archived-positive' && row.mode === 'relevance');
    assert.equal(knownRelevance.result.classification, 'exclusive');
    const ordinary = evidence.proofs.find(row => row.caseId === 'authored-04' && row.mode === 'relevance');
    assert.equal(ordinary.result.classification, 'ordinary'); assert.equal(ordinary.result.proof.status, 'proved');
    const c = input.loaded.cases.find(row => row.id === 'authored-04'), profile = input.loaded.profile;
    const descriptor = buildOrdinaryCounterfactual(profile);
    assert.equal(ordinary.result.baselineProfileHash, descriptor.hash);
    assert.deepEqual(ordinary.result.changes, descriptor.changes.filter(row => [...pieceMap(c.fen).values()].some(p => p.toLowerCase() === row.letter)));
    assert.deepEqual(ordinary.result.changes.map(({ letter, from, to }) => ({ letter, from, to })), [{ letter: 'f', from: 'NAD', to: 'N' }]);
    const proof = ordinary.result.proof;
    assert.deepEqual(proof.goal, runner.expectedGoal(c, evidence.owner.settings));
    const ordinaryReplay = await replayMaterialRecovery({ variant: descriptor.variant, initialFen: c.fen, initialMoves: [], fen: c.fen,
      solverColor: c.solverColor, goal: proof.goal, solution: proof.solution },
    { createGame: ordinaryGameFactory(descriptor.variant), profile, expectedGoal: runner.expectedGoal(c, evidence.owner.settings) });
    return { result, certificates, ordinaryReplay, ordinaryProfileHash: descriptor.hash, reconstructedMarkdown, newProofCalls,
      earlier: old, matchedInputsAndImplementation: true };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

async function review({ writeReconstructed = false } = {}) {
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
  const reconstructed = PREFIX + '.reconstructed-report.md';
  if (writeReconstructed) fs.writeFileSync(reconstructed, checked.reconstructedMarkdown);
  else assert.equal(lf(fs.readFileSync(reconstructed)), checked.reconstructedMarkdown);
  return plain({ schemaVersion: 1, format: 'levelup-material-recovery-review-003', reviewedOn: '2026-12-10',
    manifestSha256LF: evidence.manifestSha256LF, implementationSha256LF: runner.sha(lf(fs.readFileSync(__filename))), ownerHash: evidence.owner.hash,
    method: checked.result.method, settlingPolicy: checked.result.settlingPolicy, settings: evidence.owner.settings,
    stageDecisions: evidence.proofs.length, fullRootProved: 2, fullRootVisitLimited: 3, restrictedStrategiesProved: 0,
    independentlyReplayedMainCertificates: checked.certificates.length, newProofCalls: checked.newProofCalls,
    reusedNativeQueries: checked.result.reusedNativeQueries, newNativeQueries: checked.result.newNativeQueries,
    sourceHistoryAndGoalBindingsValidated: true, reportReconstructed: true, originalMarkdownSupplied: false,
    reconstructedMarkdownSha256LF: runner.sha(checked.reconstructedMarkdown), matchedEarlierInputsAndImplementation: checked.matchedInputsAndImplementation,
    totals, cases: checked.result.results.map(c => ({ caseId: c.caseId,
      earlier80k: checked.earlier.report.results.find(old => old.caseId === c.caseId)?.full, baseline: c.baseline, full: c.full,
      restricted: c.stages.find(stage => stage.mode === 'restricted'), relevance: c.stages.find(stage => stage.mode === 'relevance')?.status })),
    certificates: checked.certificates, ordinaryCertificateReplay: checked.ordinaryReplay, ordinaryCounterfactualProfileHash: checked.ordinaryProfileHash,
    recommendation: 'Qf7+ now passes full-root bounded proof and ordinary-movement comparison; retain its certificate as a positive control. Three two-move questions still cap within their first strategy. Profile settlement and branch refutation before another blanket budget increase.' });
}
function render(result) {
  const rows = result.cases.map(c => `| ${c.caseId} | ${c.earlier80k.status} | ${c.full.status}${c.full.reason ? ' / ' + c.full.reason : ''} | ${c.full.nodes} | ${(c.full.elapsedMs / 1000).toFixed(3)} | ${c.relevance} |`).join('\n');
  const recovery = result.certificates.find(c => c.firstMove === 'b7f7').replay;
  return `# Material recovery overnight 320k review\n\nThe five-position run completed fourteen stage decisions at 320,000 visits per question, no proof clock and the same four-ply settling horizon. Copied inputs, rules, implementation and selection match the 80k experiment; only the visit budget changed. All owner, source, stage checksums and accepted strategies validate. The uploaded JSON report reconstructs exactly on a private copy with proof and native searches forbidden. No Markdown report was uploaded; the separate reconstructed report is generated evidence.\n\n| Case | Earlier 80k full-root | Recovery 320k full-root | Visits | Reported proof seconds | Movement comparison |\n| --- | --- | --- | ---: | ---: | --- |\n${rows}\n\nThere is one new full-root two-move positive: Qf7+. Its search examined all 25 legal first moves and concluded uniqueness under the declared bounded material policy. Independent strategy replay covers ${recovery.leaves} core leaves, ${recovery.recoveries} quiet recovery nodes and ${recovery.checkingDefenses} checking defenses. Minimal length is not audited. The separate ordinary-movement search also proves the goal, and its strategy independently replays using chess.js after demoting the only custom piece from Pegasus NAD to ordinary N. Thus this goal is ordinary-compatible, not upgrade-exclusive; the original material accounting is retained. These are certificate replays, not repeated exhaustive uniqueness searches.\n\nThe archived one-move positive remains proved and upgrade-exclusive. The other three authored questions each exhaust 320,000 visits while still inside their first candidate strategy. Their restricted probes are skipped to avoid duplicate capped work. These remain unresolved, not refuted.\n\nMain proof work reports ${(result.totals.mainProofMs / 60000).toFixed(2)} minutes / ${result.totals.mainProofVisits.toLocaleString('en-US')} visits. Movement comparisons add ${(result.totals.movementProofMs / 60000).toFixed(2)} minutes / ${result.totals.movementProofVisits.toLocaleString('en-US')} visits. Total reported proof work is ${((result.totals.mainProofMs + result.totals.movementProofMs) / 60000).toFixed(2)} minutes; recorded stage wall time totals ${(result.totals.stageWallMs / 60000).toFixed(2)} minutes, including ${(result.totals.certificateReplayMs / 1000).toFixed(3)} seconds of original independent replay. Review replay time is not added to those historical costs.\n\nThe larger budget resolved one question but leaves three expensive settling searches capped, with zero cache hits. Preserve this run as a benchmark, trace the unresolved branches and profile board/API work before another blanket budget increase. The frozen miner, verifier and viewer are unchanged; this review exports no browser puzzle pack.\n`;
}
async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check'); const result = await review({ writeReconstructed: args[0] !== '--check' });
  for (const [suffix, text] of [['.review.json', JSON.stringify(result, null, 2) + '\n'], ['.review.md', render(result)]]) {
    const file = PREFIX + suffix; if (args[0] === '--check') assert.equal(lf(fs.readFileSync(file)), text); else fs.writeFileSync(file, text);
  }
  console.log('Replayed the uploaded 320k campaign, both main strategies and the ordinary Qf7+ strategy; no new proof or native search.'); return result;
}
if (require.main === module) main().catch(error => { console.error('Material recovery 320k review:', error.message); process.exitCode = 1; });
module.exports = { PREFIX, inputs, ordinaryGameFactory, validate, review, render, main };
