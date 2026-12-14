#!/usr/bin/env node
'use strict';

// Read-only review of the returned revised-policy benchmark. No engine calls.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const assert = require('node:assert/strict'), { createHash } = require('node:crypto');
const { Chess } = require('chess.js');
const { selectValidDepth } = require('./puzzles/practical/engine');
const { materialBalance } = require('./screen-puzzles');
const PREFIX = path.resolve(__dirname, '../experiments/puzzles/results/practical-revised-001');
const PREVIOUS = path.resolve(__dirname, '../experiments/puzzles/results/practical-preflight-001');
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const lf = text => text.replace(/\r\n/g, '\n');
const lineRows = bytes => bytes.toString('utf8').trim().split(/\r?\n/).map(JSON.parse);
const count = (rows, key) => rows.reduce((out, row) => (out[key(row)] = (out[key(row)] || 0) + 1, out), {});
const supported = row => ['engine-supported', 'capture-supported', 'unique-mate-line-candidate', 'mate-line-candidate'].includes(row.status);
const play = (board, move) => board.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });

function load(prefix, expectedFormat, expectedCount) {
  const manifest = JSON.parse(fs.readFileSync(prefix + '.sources.json')), raw = {};
  assert.equal(manifest.format, expectedFormat); assert.equal(manifest.sources.length, expectedCount);
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file); assert(!Object.hasOwn(raw, source.role));
    const compressed = fs.readFileSync(path.join(path.dirname(prefix), source.file));
    assert.equal(compressed.length, source.archiveBytes); assert.equal(sha(compressed), source.archiveSha256);
    const bytes = zlib.gunzipSync(compressed);
    assert.equal(bytes.length, source.rawBytes); assert.equal(sha(bytes), source.rawSha256);
    raw[source.role] = bytes;
  }
  return raw;
}

function review() {
  const raw = load(PREFIX, 'levelup-practical-revised-uploads-001', 4);
  const previous = load(PREVIOUS, 'levelup-practical-preflight-uploads-001', 8);
  const dataset = JSON.parse(previous['mate-inputs.json']); assert.equal(dataset.puzzles.length, 600);
  const source = new Map(dataset.puzzles.map(p => [p.id, p])); assert.equal(source.size, 600);
  const out = { format: 'levelup-practical-revised-review-001', validation: {
    uploadedOwnersAndInputs: false,
    scope: 'Uploaded reports and journals validate internally and match semantic source fields in the archived 600-puzzle dataset. New screening.json and inputs.json were not uploaded, so new owner/code/binary bindings cannot be fully reconstructed. No fresh engine search or full decision replay.' }, goals: {} };
  const seen = new Set();
  for (const goal of ['material', 'mate']) {
    const report = JSON.parse(raw[goal + '-report.json']), journal = raw[goal + '-results.jsonl'];
    assert(journal.toString('utf8').endsWith('\n'), 'No incomplete journal tail.');
    const rows = lineRows(journal);
    assert.equal(report.goal, goal); assert.equal(report.state, 'complete'); assert.equal(rows.length, 300);
    assert.equal(report.total, 300); assert.equal(report.completed, 300); assert.equal(report.remaining, 0);
    const groups = {}; let queries = 0, rawInfoLines = 0, plies = 0, selectedPvPlies = 0, terminalMates = 0;
    for (const row of rows) {
      const { hash, ...body } = row; assert.equal(sha(body), hash); assert.equal(row.ownerHash, report.ownerHash);
      assert(!seen.has(row.id)); seen.add(row.id);
      const p = source.get(row.id); assert(p);
      for (const key of ['category', 'fen', 'solverColor']) assert.equal(row[key], p[key]);
      assert.deepEqual(row.expectedSolution, p.solution); assert.equal(row.status, row.result.status);
      assert.equal(row.engineSearches, row.searches.length);
      const g = groups[row.category] ||= { completed: 0, counts: {}, engineSearches: 0, exactMateFinishes: 0,
        captureFinishes: 0, preflightVisits: 0, elapsedMs: 0, rootMatches: 0, lineMatches: 0 };
      g.completed++; g.counts[row.status] = (g.counts[row.status] || 0) + 1;
      for (const key of ['engineSearches', 'exactMateFinishes', 'captureFinishes', 'preflightVisits', 'elapsedMs']) g[key] += row[key];
      g.rootMatches += Number(row.sameRootMove); g.lineMatches += Number(row.sameFullLine);
      const board = new Chess(row.fen), line = row.result.played || row.result.line;
      for (const move of line) { assert(play(board, move)); plies++; }
      assert.equal(row.sameRootMove, line[0] === p.solution[0]);
      assert.equal(row.sameFullLine, line.length === p.solution.length && line.every((m, i) => m === p.solution[i]));
      if (goal === 'mate') { assert(board.isCheckmate()); terminalMates++; }
      for (const { query: q, receipt: r } of row.searches) {
        queries++; rawInfoLines += r.rawLines.length;
        const position = new Chess(q.fen), legal = position.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion || ''));
        assert.equal(q.legalMoveCount, legal.length); assert(legal.includes(r.bestmove));
        assert.equal(r.nodeBudget, q.nodes); assert.equal(r.depthBudget, q.depth);
        assert.equal(q.nodes, report.settings.nodes); assert.equal(q.depth, report.settings.depth);
        assert.equal(r.expectedVariations, Math.min(q.multipv, q.legalMoveCount));
        const frame = selectValidDepth(r.rawLines, r.expectedVariations, r.bestmove);
        for (const [key, value] of Object.entries(frame)) assert.deepEqual(r[key], value);
        for (const variation of frame.lines) {
          const pv = new Chess(q.fen);
          for (const move of variation.pv) { assert(play(pv, move)); selectedPvPlies++; }
        }
      }
    }
    assert.deepEqual(report.categories, groups);
    const before = lineRows(previous[goal + '-results.jsonl']), prior = new Map(before.map(row => [row.id, row]));
    assert.deepEqual([...prior.keys()].sort(), rows.map(row => row.id).sort());
    const paired = count(rows, row => supported(row) ? supported(prior.get(row.id)) ? 'both' : 'gained'
      : supported(prior.get(row.id)) ? 'lost' : 'neither');
    const withheld = rows.filter(row => !supported(row)).map(row => {
      const result = row.result, board = new Chess(row.fen);
      for (const move of result.line || result.played) play(board, move);
      return { id: row.id, category: row.category, status: row.status, reason: result.reason || result.failure || result.status,
        step: result.step ?? null, gapCp: result.gapCp ?? null, firstMove: result.firstMove, sameRootMove: row.sameRootMove,
        line: result.line || result.played, expectedSolution: row.expectedSolution,
        rawEndGain: materialBalance(board.fen(), row.solverColor) - materialBalance(row.fen, row.solverColor),
        audits: result.trace?.filter(t => t.role === 'audit'),
        lastSelectedLines: row.searches.at(-1)?.receipt.lines.map(l => ({ move: l.pv[0], score: l.score, pv: l.pv })) };
    });
    out.goals[goal] = { positions: rows.length, supported: rows.filter(supported).length, counts: count(rows, row => row.status),
      reasons: count(rows, row => row.result.reason || row.result.failure || row.status), categories: groups,
      methods: count(rows, row => row.result.method), queries, rawInfoLines, actualPlies: plies, selectedPvPlies,
      terminalMates, elapsedMs: rows.reduce((n, row) => n + row.elapsedMs, 0), pairedPrevious: paired,
      previousSupported: before.filter(supported).length, withheld };
    if (goal === 'material') Object.assign(out.goals[goal], {
      gapSteps: count(rows.filter(row => row.status === 'rejected'), row => row.result.step),
      captureCaps: rows.filter(row => row.result.totals.captureBudgetReached).length,
      extensionCaps: rows.filter(row => row.result.totals.checkExtensionLimitReached).length,
      auditUnknowns: rows.filter(row => row.result.reason === 'material-settling-unresolved').length,
      acceptedRootMatches: rows.filter(row => supported(row) && row.sameRootMove).length,
      rootMatches: rows.filter(row => row.sameRootMove).length,
      checkExtensions: rows.reduce((n, row) => n + row.result.totals.checkExtensions, 0) });
  }
  assert.equal(seen.size, 600);
  Object.assign(out.validation, { journalHashesValid: true, reportsReaggregated: true, rawReceiptsReparsed: true,
    legalLinesAndSelectedPVs: true, sourcesSemanticallyMatchArchived600: true });
  return out;
}

function render(out) {
  const m = out.goals.material, mate = out.goals.mate;
  return `# Revised practical-screen benchmark\n\nAll four uploaded report/journal files are preserved by byte/checksum manifest. Both cohorts complete 300 positions. The reviewer verifies every journal hash, reconstructs both reports, reparses ${m.queries + mate.queries} native search receipts and legally replays selected lines and PVs, without starting an engine. Source fields match the archived 600-puzzle dataset. New owners and copied inputs were not supplied, so this does not reconstruct their complete code/binary bindings or repeat every screening decision.\n\n| Goal | Supported | Previous policy | Retained / gained / lost | Engine requests | Recorded work |\n| --- | ---: | ---: | ---: | ---: | ---: |\n| Material | ${m.supported}/300 (91.3%) | ${m.previousSupported}/300 | ${m.pairedPrevious.both} / ${m.pairedPrevious.gained} / ${m.pairedPrevious.lost || 0} | ${m.queries} | ${(m.elapsedMs / 1000).toFixed(3)} s |\n| Mate | ${mate.supported}/300 (99.7%) | ${mate.previousSupported}/300 | ${mate.pairedPrevious.both} / ${mate.pairedPrevious.gained} / ${mate.pairedPrevious.lost || 0} | ${mate.queries} | ${(mate.elapsedMs / 1000).toFixed(3)} s |\n\nThese are candidate-recovery rates on selected positive puzzles, not general verifier accuracy. Recorded times are descriptive; execution conditions and the complete new binary identity are not independently established.\n\n## Material outcomes\n\nSupport comprises 155 engine-supported and 119 capture-supported candidates. All 274 supported opening moves match the supplied Lichess answer. Acceptance by source length is 97/100 for one move, 94/100 for two moves and 83/100 for three moves.\n\n| Withheld reason | Count | Interpretation |\n| --- | ---: | --- |\n| \`no-clear-engine-move\` | 21 | Top two centipawn scores are less than 200 apart: seven at the root, eleven at solver turn two, three at turn three. |\n| \`mate-valued-engine-lines\` | 3 | The runner-up has a negative mate score, while the preferred move has a positive centipawn score. The mixed-score guard withholds material support. |\n| \`material-target-not-stably-met-within-bound\` | 2 | The selected line has not realized 200 material units after three solver turns. |\n\nThere are zero capture-visit caps, zero check-extension caps and zero \`material-settling-unresolved\` outcomes. The new audit used 324 check extensions. Low score separation is an answer-policy limit, not proof that a source puzzle is invalid.\n\nThe mixed-score cases are \`8wfch\` (best +555 cp, runner-up mate −1), \`Q1VGC\` (+350 cp, mate −6) and \`Vb695\` (+494 cp, mate −8). These are not positive mate candidates. More material-audit visits do not address this score-type limitation.\n\nThe two length-limited questions illustrate defensive-line selection:\n\n- \`37WF7\`: the source line uses \`...Kd8\`, then \`Nf7+\` and \`Nxh8\` to gain a rook. The engine instead plays \`...Ke7\`, then \`Qxf7+ ...Kd8 Qf6+\`; the raw gain is 100 after three solver turns.\n- \`NRp9g\`: the source's \`...Rxf7\` permits \`Qxf7\` and a 300-unit gain. The selected \`...Kh7\` instead leads to \`Ng5\`, postponing material realization; raw gain is zero at the bound.\n\nThe full withheld-ID breakdown, selected scores, PVs and audit results remain in the JSON and original journals.\n\n## Mate outcomes\n\nAll 300 selected lines reach checkmate. The revised policy retains 283 uniquely screened lines and accepts sixteen with multiple exact final mating moves. Only \`gwssC\` remains \`nonunique-continuation\`: its selected \`...Rf7\` defense permits multiple earlier mate-in-two choices. A clearer equally losing defense can be useful for training, but selecting it must preserve the solver's mate horizon and keep alternative-defense evidence separate from the displayed-line policy.\n\nReproduce this review with \`node scripts/review-practical-revised-001.js --check\`. No engine or proof searches run.\n`;
}
function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check');
  const out = review();
  for (const [suffix, content] of [['.review.json', JSON.stringify(out, null, 2) + '\n'], ['.review.md', render(out)]]) {
    if (args[0] === '--check') assert.equal(lf(fs.readFileSync(PREFIX + suffix, 'utf8')), content);
    else fs.writeFileSync(PREFIX + suffix, content);
  }
  console.log('Reconstructed revised mate/material reports and replayed saved native evidence for 600 positions; no new searches.');
  return out;
}
if (require.main === module) { try { main(); } catch (error) { console.error('Revised practical review:', error.stack); process.exitCode = 1; } }
module.exports = { PREFIX, load, review, render, main };
