#!/usr/bin/env node
'use strict';

// Archive replay only: no new native search or material proof is permitted.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const runner = require('./puzzles/material-recovery-run');
const { replayMaterialRecovery } = require('./puzzles/material-recovery-replay');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/material-recovery-001');
const plain = value => JSON.parse(JSON.stringify(value));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');

function inputs() {
  const bytes = fs.readFileSync(PREFIX + '.sources.json'), manifest = JSON.parse(bytes), raw = {};
  assert.equal(manifest.schemaVersion, 1); assert.equal(manifest.format, 'levelup-material-recovery-local-upload-001');
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file); assert.equal(source.compression, 'gzip'); assert(!raw[source.role]);
    const file = path.join(path.dirname(PREFIX), source.file), stat = fs.lstatSync(file); assert(stat.isFile() && !stat.isSymbolicLink());
    const archive = fs.readFileSync(file); assert.equal(archive.length, source.archiveBytes); assert.equal(runner.sha(archive), source.archiveSha256);
    const unpacked = zlib.gunzipSync(archive); assert.equal(unpacked.length, source.rawBytes); assert.equal(runner.sha(unpacked), source.rawSha256); raw[source.role] = unpacked;
  }
  assert.deepEqual(Object.keys(raw).sort(), ['inputs.json', 'proofs.jsonl', 'recovery.json', 'report.json', 'report.md', 'standalone.json']);
  const text = raw['proofs.jsonl'].toString('utf8'); assert(text.endsWith('\n'));
  return { owner: JSON.parse(raw['recovery.json']), bundle: JSON.parse(raw['inputs.json']), report: JSON.parse(raw['report.json']),
    reportMarkdown: lf(raw['report.md']), proofs: text.trim().split('\n').map(JSON.parse), standalone: JSON.parse(raw['standalone.json']), manifestSha256LF: runner.sha(lf(bytes)) };
}

async function validate(evidence) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-recovery-review-')), out = path.join(root, 'run'); let replays = 0, newProofCalls = 0;
  const forbidden = () => { newProofCalls++; throw new Error('The recovery archive review must not start a new proof.'); };
  fs.mkdirSync(out);
  try {
    fs.writeFileSync(path.join(out, 'recovery.json'), JSON.stringify(evidence.owner) + '\n');
    fs.writeFileSync(path.join(out, 'inputs.json'), JSON.stringify(evidence.bundle) + '\n');
    fs.writeFileSync(path.join(out, 'proofs.jsonl'), evidence.proofs.map(JSON.stringify).join('\n') + '\n');
    const result = await runner.run({ resume: out, log() {} }, { prove: forbidden, classify: forbidden,
      replay: async (...args) => { const value = await replayMaterialRecovery(...args); replays++; return value; } });
    assert.deepEqual(plain(result), evidence.report); assert.equal(fs.readFileSync(path.join(out, 'report.md'), 'utf8'), evidence.reportMarkdown);
    assert.equal(result.state, 'complete'); assert.equal(result.completedStages, 18); assert.equal(result.reusedNativeQueries, 7); assert.equal(result.newNativeQueries, 0);
    assert.equal(newProofCalls, 0); assert.equal(replays, 2);
    const input = await runner.loadInputs({ bundle: evidence.bundle }), { loaded } = input, sources = new Map(loaded.cases.map(c => [c.id, c]));
    const witnesses = [];
    for (const row of evidence.standalone) {
      const c = sources.get(row.id); assert(c); assert.deepEqual(row.case, plain(c));
      assert.deepEqual(row.pv, evidence.bundle.baseline.screens.find(s => s.caseId === row.id).receipt.search.lines[0].pv);
      runner.validateResult(row.proof, c, row.restricted ? 'restricted' : 'full', row.pv[0]);
      let replay;
      if (row.proof.status === 'proved') {
        assert.equal(row.restricted, true); assert.equal(row.proof.rootUniquenessAudited, false);
        assert.deepEqual(row.proof.goal, runner.expectedGoal(c, evidence.owner.settings));
        replay = await replayMaterialRecovery({ variant: loaded.profile.variant, initialFen: c.initialFen, initialMoves: c.initialMoves,
          fen: c.fen, solverColor: c.solverColor, goal: row.proof.goal, solution: row.proof.solution },
        { createGame: loaded.createGame, profile: loaded.profile, expectedGoal: runner.expectedGoal(c, evidence.owner.settings) });
      }
      witnesses.push({ caseId: row.id, restricted: row.restricted, status: row.proof.status, reason: row.proof.reason, visits: row.proof.nodes,
        reportedMs: row.proof.elapsedMs, certificateReplayed: Boolean(replay), fullRootUniquenessAudited: row.proof.rootUniquenessAudited, replay,
        scope: 'Separate local search receipt without its own execution-code owner. Its supplied source/goal and any successful strategy are independently replayed here; its timing is not a matched campaign benchmark.' });
    }
    assert.equal(witnesses.filter(w => w.certificateReplayed).length, 1);
    return { result, replays, newProofCalls, witnesses };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

async function review() {
  const evidence = inputs(), checked = await validate(evidence);
  const full = evidence.proofs.filter(r => r.mode === 'full');
  return plain({ schemaVersion: 1, format: 'levelup-material-recovery-review-001', reviewedOn: '2026-12-10',
    manifestSha256LF: evidence.manifestSha256LF, implementationSha256LF: runner.sha(lf(fs.readFileSync(__filename))), ownerHash: evidence.owner.hash,
    method: checked.result.method, settlingPolicy: checked.result.settlingPolicy, settings: evidence.owner.settings,
    stageDecisions: evidence.proofs.length, fullRootProved: full.filter(r => r.result.status === 'proved').length,
    fullRootVisitLimited: full.filter(r => r.result.reason === 'proof-node-limit').length,
    independentlyReplayedMainCertificates: checked.replays, newProofCalls: checked.newProofCalls,
    reusedNativeQueries: checked.result.reusedNativeQueries, newNativeQueries: checked.result.newNativeQueries,
    sourceHistoryAndGoalBindingsValidated: true, reportReconstructed: true,
    cases: checked.result.results.map(c => ({ caseId: c.caseId, baseline: c.baseline, full: c.full,
      restricted: c.stages.find(s => s.mode === 'restricted'), relevance: c.stages.find(s => s.mode === 'relevance')?.status })),
    separateWitnesses: checked.witnesses,
    recommendation: 'The non-capturing recovery policy supports a replayed Qf7+ restricted strategy, but full-root uniqueness is still unresolved. Review controls and costs before a larger run; do not export through the old browser validator.' });
}
function render(result) {
  const rows = result.cases.map(c => `| ${c.caseId} | ${c.baseline.status} | ${c.full.status}${c.full.reason ? ' / ' + c.full.reason : ''} | ${c.full.nodes} | ${(c.full.elapsedMs / 1000).toFixed(3)} | ${c.relevance} |`).join('\n');
  const witness = result.separateWitnesses.find(w => w.certificateReplayed);
  return `# Material recovery local review\n\nThe bounded 2,000-visit campaign completed all eighteen stage decisions with no native search. Two one-move full-root certificates passed and independently replayed; five full-root questions remained visit-limited. Four restricted probes were explicitly skipped because the full query was still inside that same first strategy when capped. The archived positive remains a capped unknown under the stronger policy, not a disproved puzzle.\n\n| Case | Old full-root | Recovery full-root | Visits | Reported proof seconds | Movement comparison |\n| --- | --- | --- | ---: | ---: | --- |\n${rows}\n\nA separate local restricted-first-move diagnostic for Qf7+ returned a strategy in ${witness.visits} visits and ${(witness.reportedMs / 1000).toFixed(3)} reported seconds. Its complete strategy certificate independently replayed, including ${witness.replay.recoveries} non-capturing recovery nodes and ${witness.replay.checkingDefenses} checking defenses. This does not establish uniqueness over other first moves. The corresponding full-root diagnostic remained unresolved at 10,001 visits. These standalone receipts did not retain a separate execution-code owner; their supplied positions, native hints, goal, scope and successful strategy were checked, while their timing is not a matched campaign benchmark.\n\nAll campaign owner/source/code/rules fingerprints, copied native baseline, stage checksums and positive certificates validate. The unchanged runner reconstructed the saved JSON and Markdown reports on a private temporary copy. No new proof or native search ran for this review. The raw files and local witness receipts are retained byte-for-byte under the source manifest.\n\nThe recovery policy permits all legal solver recoveries and requires defensive captures, promotions, checks, check evasions and immediate terminal defenses within its declared bound. This differs from the old policy, so cost comparisons do not isolate an algorithm speedup. Existing owned runs and browser validation are unchanged; no new puzzle pack is exported.\n`;
}
async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check'); const result = await review();
  for (const [suffix, text] of [['.review.json', JSON.stringify(result, null, 2) + '\n'], ['.review.md', render(result)]]) {
    const file = PREFIX + suffix; if (args[0] === '--check') assert.equal(lf(fs.readFileSync(file)), text); else fs.writeFileSync(file, text);
  }
  console.log('Replayed the bounded recovery campaign and one restricted Qf7+ strategy; no new proof or native search.'); return result;
}
if (require.main === module) main().catch(error => { console.error('Material recovery review:', error.message); process.exitCode = 1; });
module.exports = { PREFIX, inputs, validate, review, render, main };
