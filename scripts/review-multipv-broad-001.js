#!/usr/bin/env node
'use strict';

// Reproduce the uploaded 104-root screening experiment without new searches.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { validateSaved, validateEvidence } = require('./puzzles/multipv-evidence');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/multipv-broad-001');
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const lf = value => value.toString('utf8').replace(/\r\n/g, '\n');

function inputs() {
  const bytes = fs.readFileSync(PREFIX + '.sources.json'), manifest = JSON.parse(bytes), sources = {};
  assert.equal(manifest.format, 'levelup-multipv-broad-upload-sources-001');
  for (const record of manifest.sources) {
    assert.equal(path.basename(record.file), record.file); assert(!sources[record.role]);
    const file = path.join(path.dirname(PREFIX), record.file);
    assert(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink());
    const stored = fs.readFileSync(file);
    assert.equal(stored.length, record.archiveBytes); assert.equal(sha(stored), record.archiveSha256);
    const raw = record.compression === 'gzip' ? zlib.gunzipSync(stored) : stored;
    assert.equal(raw.length, record.rawBytes); assert.equal(sha(raw), record.rawSha256);
    sources[record.role] = raw;
  }
  assert.deepEqual(Object.keys(sources).sort(), ['probe.json', 'report.json', 'source-games.jsonl']);
  return { owner: JSON.parse(sources['probe.json']), report: JSON.parse(sources['report.json']),
    sourceGameBytes: sources['source-games.jsonl'], manifestSha256LF: sha(lf(bytes)) };
}

function summary(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b), n = sorted.length;
  return { n, minimum: sorted[0] ?? null, median: n ? (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2 : null,
    mean: n ? sorted.reduce((a, b) => a + b, 0) / n : null, maximum: sorted[n - 1] ?? null };
}

async function review() {
  const evidence = inputs(), { owner, report } = evidence;
  const checked = await validateEvidence(owner, report, { sourceGameBytes: evidence.sourceGameBytes });
  const { rows, markdown } = checked;
  const nominations = [], cohorts = new Map();
  for (const { position: p, rules, source, results } of checked.positions) {
    if (!cohorts.has(p.cohort)) cohorts.set(p.cohort, { cohort: p.cohort, positions: 0, nominations: 0, nativeSearchMs: 0 });
    const cohort = cohorts.get(p.cohort); cohort.positions++;
    for (const row of results) {
      cohort.nativeSearchMs += row.search.elapsedMs;
      if (!row.nomination) continue;
      cohort.nominations++;
      const root = rules.createBoard(p.fen);
      try {
        const first = row.search.lines[0], second = row.search.lines[1];
        nominations.push({ positionId: p.id, gameId: p.gameId, cohort: p.cohort, ply: p.ply, moverColor: p.solverColor,
          variant: p.variant, profileHash: p.profileHash, initialFen: p.initialFen, initialMoves: p.initialMoves,
          rootFen: p.fen, bestMove: first.pv[0], bestSAN: root.san(first.pv[0]), bestScore: first.score,
          secondMove: second.pv[0], secondSAN: root.san(second.pv[0]), secondScore: second.score,
          scoreLossCp: row.search.gap.cp, fenAfterSecondMove: row.nomination.fenAfterMove,
          possibleMissedRecapture: row.nomination.possibleMissedRecapture, sourceContext: p.annotation,
          actualRecordedMove: source.moves[p.ply], actualRecordedSAN: root.san(source.moves[p.ply]),
          coherentDepth: row.search.depth, newerIncompleteDepth: row.search.newerDepthIncomplete,
          interpretation: first.score.value < -100 ? 'already-worse-root; defensive resource may be relevant'
            : second.score.value > 0 ? 'missed-improvement; no demonstrated opponent advantage'
              : 'possible advantage swing; unverified' });
      } finally { root.dispose(); }
    }
  }
  const pv1 = rows.filter(r => r.multipv === 1), pv3 = rows.filter(r => r.multipv === 3);
  const depthDifferences = owner.declaration.positions.map(p => {
    const first = pv1.find(r => r.positionId === p.id), third = pv3.find(r => r.positionId === p.id);
    return first.search.depth - third.search.depth;
  });
  const interpretations = {};
  for (const n of nominations) interpretations[n.interpretation] = (interpretations[n.interpretation] || 0) + 1;
  return { markdown, result: { schemaVersion: 1, format: 'levelup-multipv-broad-review-001', reviewedOn: '2026-12-08',
    manifestSha256LF: evidence.manifestSha256LF, implementationSha256LF: sha(lf(fs.readFileSync(__filename))),
    ownerHash: owner.hash, runId: owner.runId, settings: owner.declaration.settings,
    validatedEmbeddedResults: rows.length, replayedHistories: owner.declaration.positions.length,
    historyPlies: checked.verification.historyPlies, legalNativePVPlies: checked.verification.legalNativePVPlies,
    sourceJournalMatches: checked.verification.retainedSourceJournalMatches, trustedProfileMatches: true,
    declaredEngineAndCodeReceiptsMatch: true, reportJsonReproduced: true, arms: report.arms,
    bestmoveDisagreements: report.bestmoveDisagreements,
    depths: { multipv1: summary(pv1.map(r => r.search.depth)), multipv3: summary(pv3.map(r => r.search.depth)),
      firstMinusThird: summary(depthDifferences), thirdShallower: depthDifferences.filter(n => n > 0).length,
      equal: depthDifferences.filter(n => n === 0).length, thirdDeeper: depthDifferences.filter(n => n < 0).length },
    gaps: { exact: summary(pv3.filter(r => r.search.gap.status === 'exact-cp').map(r => r.search.gap.cp)),
      withheld: pv3.filter(r => r.search.gap.status !== 'exact-cp').length },
    nominations: { total: nominations.length, possibleMissedRecapture: nominations.filter(n => n.possibleMissedRecapture).length,
      interpretationCounts: interpretations, rows: nominations }, cohorts: [...cohorts.values()],
    scope: 'Uploaded checksums, source prefixes, native PV legality and exact transcript snapshots validated. Original positions.jsonl and collector runtime are absent. Screening only; no new native searches, forcedness proofs, puzzle yields or human difficulty estimates.' } };
}

function reviewMarkdown(r) {
  return ['# Broader MultiPV screening audit', '',
    `${r.validatedEmbeddedResults} searches across ${r.replayedHistories} positions; ${r.nominations.total} unverified nominations.`, '',
    `Both arms used ${r.settings.nodes.toLocaleString('en-US')} total native nodes per root. MultiPV 1 took ${(r.arms[0].nativeSearchMs / 1000).toFixed(3)} seconds and MultiPV 3 ${(r.arms[1].nativeSearchMs / 1000).toFixed(3)} seconds. Timing differences are too small to establish a speed advantage.`, '',
    `The arms chose different best moves in ${r.bestmoveDisagreements}/${r.replayedHistories} positions. Mean coherent depth was ${r.depths.multipv1.mean.toFixed(2)} versus ${r.depths.multipv3.mean.toFixed(2)}. MultiPV 3 was shallower in ${r.depths.thirdShallower} positions, tied in ${r.depths.equal}, and deeper in ${r.depths.thirdDeeper}.`, '',
    `${r.gaps.exact.n} exact top-two cp gaps; ${r.gaps.withheld} withheld as unreliable. Of the nominations, ${r.nominations.possibleMissedRecapture} followed a capture with a legal recapture available. These are context flags, not automatic rejections.`, '',
    '| Source cohort | Positions | Nominations | Native seconds |', '| --- | ---: | ---: | ---: |',
    ...r.cohorts.map(c => `| ${c.cohort} | ${c.positions} | ${c.nominations} | ${(c.nativeSearchMs / 1000).toFixed(3)} |`), '',
    'A lower second-best score can represent a missed improvement or an already-lost position. A 100 cp gap is not itself evidence that the opponent can win material or force mate. Verification must start after the inferior move, with separate defensive-goal handling where appropriate.', '',
    `All ${r.historyPlies} source-history plies and ${r.legalNativePVPlies} saved coherent PV plies replayed. The source-journal digest, current trusted profile, bundled Windows engine digest and captured implementation receipts match.`, '', r.scope, ''].join('\n');
}

async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check', 'Use --check or omit it.');
  const { result, markdown } = await review();
  for (const [suffix, content] of [['.review.json', JSON.stringify(result, null, 2) + '\n'], ['.review.md', reviewMarkdown(result)], ['.reproduced-report.md', markdown]]) {
    if (args[0] === '--check') assert.equal(lf(fs.readFileSync(PREFIX + suffix)), content);
    else fs.writeFileSync(PREFIX + suffix, content);
  }
  console.log(`${args[0] === '--check' ? 'Checked' : 'Wrote'} ${result.validatedEmbeddedResults} results, ${result.replayedHistories} histories and ${result.nominations.total} unverified nominations. No searches.`);
  return result;
}
if (require.main === module) main().catch(error => { console.error('Broader MultiPV review:', error.message); process.exitCode = 1; });
module.exports = { inputs, validateSaved, review, main };
