#!/usr/bin/env node
'use strict';

// Read-only reconstruction of uploaded pilot data. No engine or proof searches.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { Chess } = require('chess.js');
const PREFIX = path.resolve(__dirname, '../experiments/puzzles/results/practical-screens-001');
const sha = data => createHash('sha256').update(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)).digest('hex');
const lf = text => text.replace(/\r\n/g, '\n');
const WIN = new Set(['engine-supported', 'capture-supported']);
const count = list => list.reduce((a, key) => (a[key] = (a[key] || 0) + 1, a), {});
const ids = rows => rows.map(row => row.id || row.candidateId || row.positionId).sort();
const sum = (rows, getter) => rows.reduce((total, row) => total + (getter(row) || 0), 0);
const RUNS = ['material-follow', 'material-deep', 'mate-follow', 'mate-all', 'practical', 'practical-null', 'null-deep'];

function inputs() {
  const bytes = fs.readFileSync(PREFIX + '.sources.json'), manifest = JSON.parse(bytes), raw = {};
  assert.equal(manifest.format, 'levelup-practical-screens-uploads-001'); assert.equal(manifest.sources.length, 18);
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file); assert(!Object.hasOwn(raw, source.role));
    const zipped = fs.readFileSync(path.join(path.dirname(PREFIX), source.file));
    assert.equal(zipped.length, source.archiveBytes); assert.equal(sha(zipped), source.archiveSha256);
    const unpacked = zlib.gunzipSync(zipped);
    assert.equal(unpacked.length, source.rawBytes); assert.equal(sha(unpacked), source.rawSha256); raw[source.role] = unpacked;
  }
  return { raw, manifestSha256LF: sha(lf(bytes.toString('utf8'))) };
}
function lineRows(bytes) {
  const text = bytes.toString('utf8'); assert(text.endsWith('\n'));
  const rows = text.trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(new Set(ids(rows)).size, rows.length, 'duplicate journal IDs'); return rows;
}
function materialSummary(rows) {
  const groups = {};
  for (const row of rows) {
    const g = groups[row.category] ||= { completed: 0, counts: {}, supported: 0, expectedMoveCountMatches: 0,
      rootMoveMatches: 0, sameFullLine: 0, sameSolverLine: 0, gainTargetReached: 0, averageEngineSearches: 0, averageElapsedMs: 0 };
    g.completed++; g.counts[row.status] = (g.counts[row.status] || 0) + 1;
    if (WIN.has(row.status)) {
      g.supported++; g.expectedMoveCountMatches += Number(row.result.solverMoves === row.expectedSolverMoves);
      g.rootMoveMatches += Number(row.sameRootMove); g.sameFullLine += Number(row.sameFullLine);
      g.sameSolverLine += Number(row.sameSolverLine); g.gainTargetReached += Number(row.result.gain >= row.expectedMinimumGain);
    }
    g.averageEngineSearches += row.result?.totals?.engineSearches || 0; g.averageElapsedMs += row.elapsedMs;
  }
  for (const g of Object.values(groups)) {
    g.averageEngineSearches = +(g.averageEngineSearches / g.completed).toFixed(2);
    g.averageElapsedMs = Math.round(g.averageElapsedMs / g.completed);
  }
  return groups;
}
function mateSummary(rows) {
  const groups = {};
  for (const row of rows) {
    const g = groups[row.category] ||= { total: 0, counts: {}, correctDistance: 0, fullLineMatches: 0,
      solverLineMatches: 0, confirmedMates: 0, uniqueAtAllSteps: 0 };
    g.total++; g.counts[row.status] = (g.counts[row.status] || 0) + 1;
    g.correctDistance += Number(row.expectedMateMoves !== null && row.result?.mateMoves === row.expectedMateMoves);
    g.fullLineMatches += Number(Boolean(row.result?.sameFullLine)); g.solverLineMatches += Number(Boolean(row.result?.sameSolverLine));
    g.confirmedMates += Number(Boolean(row.result?.verifiedMate)); g.uniqueAtAllSteps += Number(Boolean(row.result?.uniqueEveryStep));
  }
  return groups;
}
function paired(a, b, key = row => row.id || row.candidateId, isSupported = row => WIN.has(row.status)) {
  const old = new Map(a.map(row => [key(row), row])); const transitions = {};
  let matched = 0, both = 0, gained = 0, lost = 0, neither = 0;
  for (const row of b) {
    const before = old.get(key(row)); if (!before) continue; matched++;
    const transition = before.status + ' -> ' + row.status; transitions[transition] = (transitions[transition] || 0) + 1;
    const x = isSupported(before), y = isSupported(row);
    if (x && y) both++; else if (y) gained++; else if (x) lost++; else neither++;
  }
  return { matched, both, gained, lost, neither, union: both + gained + lost, transitions };
}
function costs(rows) {
  const elapsed = rows.map(row => row.elapsedMs).sort((a, b) => a - b);
  return { rows: rows.length, counts: count(rows.map(row => row.status)), totalMs: sum(rows, row => row.elapsedMs),
    medianMs: elapsed[Math.floor(elapsed.length / 2)], p95Ms: elapsed[Math.floor(elapsed.length * .95)],
    engineSearches: sum(rows, row => row.result?.totals?.engineSearches ?? row.result?.engineSearches),
    errors: rows.filter(row => row.error || row.status === 'error').length,
    finalScreenReasons: count(rows.map(row => row.result?.steps?.at(-1)?.reason || row.result?.reason || row.skipReason || 'none')) };
}
function play(game, move) { return game.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) }); }
function material(fen, color) {
  const value = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };
  return [...fen.split(' ')[0]].reduce((total, piece) => total + (value[piece.toLowerCase()] || 0)
    * (piece === piece.toUpperCase() ? 1 : -1), 0) * (color === 'w' ? 1 : -1);
}
function validateDataset(dataset, csv) {
  assert.equal(dataset.format, 'levelup-lichess-benchmark-001'); assert.equal(dataset.puzzles.length, 600);
  assert.equal(new Set(dataset.puzzles.map(p => p.id)).size, 600);
  const lines = lf(csv).trim().split('\n'); assert(!csv.includes('"'), 'this archived CSV uses no quoted fields');
  const fields = lines.shift().split(','); assert.equal(lines.length, 600);
  const categories = {}; let solutionPlies = 0;
  for (let i = 0; i < dataset.puzzles.length; i++) {
    const p = dataset.puzzles[i], values = lines[i].split(','); assert.equal(values.length, fields.length);
    const record = Object.fromEntries(fields.map((field, j) => [field, values[j]]));
    for (const field of fields) assert.equal(record[field], Array.isArray(p[field]) ? p[field].join(' ') : String(p[field]));
    const setup = new Chess(p.sourceFenBeforeBlunder), moved = setup.get(p.setupMove.slice(0, 2)); play(setup, p.setupMove);
    // Python exports the FEN target after every double pawn move. chess.js
    // may discard an uncapturable target internally; check that metadata
    // independently from the actual legal setup move rather than invent EP.
    const setupFields = setup.fen({ forceEnpassantSquare: true }).split(' ');
    setupFields[3] = moved.type === 'p' && p.setupMove[0] === p.setupMove[2]
      && Math.abs(Number(p.setupMove[1]) - Number(p.setupMove[3])) === 2
      ? p.setupMove[0] + (Number(p.setupMove[1]) + Number(p.setupMove[3])) / 2 : '-';
    assert.equal(setupFields.join(' '), p.fen); assert.equal(setup.turn(), p.solverColor);
    const game = new Chess(p.fen), baseline = material(p.fen, p.solverColor);
    for (const move of p.solution) { play(game, move); solutionPlies++; }
    assert.equal(material(game.fen(), p.solverColor) - baseline, p.materialGainCpAlongSolution);
    assert.equal(p.solution.length, 2 * p.solverMoves - 1);
    if (/^mate_/.test(p.category)) assert(game.isCheckmate());
    const g = categories[p.category] ||= { n: 0, ratingBands: [0, 0, 0, 0, 0] }; g.n++;
    g.ratingBands[p.rating < 900 ? 0 : p.rating < 1300 ? 1 : p.rating < 1700 ? 2 : p.rating < 2100 ? 3 : 4]++;
  }
  assert.deepEqual(Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v.n])), dataset.counts);
  return { puzzles: 600, solutionPlies, csvAllFieldsMatch: true, legalSetupAndSolutionReplay: true, categories,
    scope: 'Known positive tactics with selected ratings and listed-line gains; not a general random-position or certified negative dataset.' };
}
function hashes(source) {
  return [{ lineEndings: 'LF', sha256: sha(lf(source)) }, { lineEndings: 'CRLF', sha256: sha(lf(source).replace(/\n/g, '\r\n')) }];
}
function recoverKeys(raw, snapshot, summaries) {
  const source = sha(raw['lichess-600.json']), code = file => snapshot.files.find(row => row.file === file).source, keys = {};
  for (const name of ['material-follow', 'material-deep']) {
    const s = summaries[name], matches = [];
    for (const verifier of hashes(code('scripts/puzzles/practical-material-verifier.js')))
      for (const runner of hashes(code('scripts/puzzles/test-lichess-material-batch.js'))) {
        if (sha({ version: 'lichess-material-follow-v1', source, settings: s.settings, engine: 'default', verifier: verifier.sha256, runner: runner.sha256 }) === s.runKey)
          matches.push({ settings: s.settings, verifier, runner, engine: 'default' });
      }
    assert.equal(matches.length, 1); keys[name] = matches[0];
  }
  for (const name of ['mate-follow', 'mate-all']) {
    const s = summaries[name], matches = [];
    for (const screen of hashes(code('scripts/puzzles/practical-mate-screen.js')))
      for (const nodes of [250000, 500000, 1000000, 3000000]) for (const depth of [12, 14, 16, 18, 20, 22, 24])
        for (const onlyMate of [false, true]) {
          if (sha({ source, version: 2, followLine: true, nodes, depth, onlyMate, engine: 'default', screen: screen.sha256 }) === s.runKey)
            matches.push({ nodes, depth, onlyMate, followLine: true, engine: 'default', screen });
        }
    assert.equal(matches.length, 1); keys[name] = matches[0];
  }
  return { sourceSha256: source, codeCommit: snapshot.commit, recovered: keys,
    engineBinaryIdentity: 'Not recorded by these run keys; default is a path-selection label, not an executable hash.',
    pegasusInputIdentity: 'The original wide.json was not supplied; position IDs/FENs and saved 104 position receipt checksums can be compared, but the original full source run key cannot be reconstructed.' };
}

function review() {
  const input = inputs(), { raw } = input, snapshot = JSON.parse(raw['code-snapshot.json']);
  const dataset = JSON.parse(raw['lichess-600.json']), validation = validateDataset(dataset, raw['lichess-600.csv'].toString('utf8'));
  const runs = {}, summaries = {}, statistics = {};
  for (const name of RUNS) {
    const rows = runs[name] = lineRows(raw[name + '-results.jsonl']), summary = summaries[name] = JSON.parse(raw[name + '-results-summary.json']);
    assert(rows.every(row => row.runKey === summary.runKey)); assert.equal(summary.completed ?? rows.length, rows.length);
    if (/^material-/.test(name)) assert.deepEqual(materialSummary(rows), summary.categories);
    if (/^mate-/.test(name)) assert.deepEqual(mateSummary(rows), summary.categories);
    statistics[name] = costs(rows); assert.equal(statistics[name].errors, 0);
  }
  const materialIds = dataset.puzzles.filter(p => /^material_/.test(p.category)).map(p => p.id).sort();
  for (const name of ['material-follow', 'material-deep']) {
    assert.deepEqual(ids(runs[name]), materialIds);
    assert.equal(summaries[name].totalMaterialPuzzles, 300); assert.equal(summaries[name].remaining, 0);
    for (const row of runs[name]) {
      assert.equal(row.result.settings.defenderMode, 'pv');
      for (const [key, value] of Object.entries(summaries[name].settings)) assert.equal(row.result.settings[key], value);
      if (WIN.has(row.status)) {
        const game = new Chess(row.fen); for (const move of row.result.line) play(game, move);
        assert.equal(row.result.line[0], row.expectedSolution[0]);
        assert.equal(row.sameRootMove, true);
      }
    }
  }
  const mateIds = dataset.puzzles.filter(p => /^mate_/.test(p.category)).map(p => p.id).sort();
  assert.deepEqual(ids(runs['mate-follow']), mateIds); assert.deepEqual(ids(runs['mate-all']), dataset.puzzles.map(p => p.id).sort());
  const byPuzzle = new Map(dataset.puzzles.map(p => [p.id, p]));
  for (const name of ['material-follow', 'material-deep', 'mate-follow', 'mate-all']) for (const row of runs[name]) {
    const p = byPuzzle.get(row.id); assert.equal(row.fen, p.fen); assert.equal(row.category, p.category);
    assert.deepEqual(row.expectedSolution, p.solution);
  }
  assert.equal(summaries['mate-follow'].total, 300); assert.equal(summaries['mate-all'].total, 600);
  for (const name of ['mate-follow', 'mate-all']) for (const row of runs[name]) {
    const game = new Chess(row.fen); for (const move of row.result.played) play(game, move);
    if (row.result.verifiedMate) assert(game.isCheckmate());
  }
  const positions = lineRows(raw['positions.jsonl']); assert.equal(positions.length, 104);
  for (const { hash, ...body } of positions) assert.equal(sha(body), hash);
  assert.deepEqual(ids(positions), ids(runs.practical));
  const original = new Map(runs.practical.map(row => [row.positionId, row]));
  assert.deepEqual(count(runs.practical.map(row => row.status)), summaries.practical.counts);
  assert.deepEqual(runs.practical.filter(row => WIN.has(row.status)).map(row => ({ id: row.positionId, gameId: row.gameId,
    fen: row.fen, status: row.status, gain: row.result.gain, moves: row.result.line, solverMoves: row.result.solverMoves })), summaries.practical.supported);
  const nullPairs = {};
  for (const name of ['practical-null', 'null-deep']) {
    const rows = runs[name], s = summaries[name]; assert.equal(rows.length, 208);
    assert.equal(s.totalPositions, 104); assert.equal(s.completedPairs, 104);
    const byArm = arm => rows.filter(row => row.arm === arm); const arms = {};
    for (const arm of ['original', 'null']) {
      const armRows = byArm(arm); assert.equal(armRows.length, 104);
      arms[arm] = { completed: 104, remaining: 0, counts: count(armRows.map(row => row.status)), supportedCount: armRows.filter(row => WIN.has(row.status)).length };
    }
    assert.deepEqual(arms, s.arms);
    for (const row of byArm('original')) { assert.equal(row.fen, original.get(row.positionId).fen); assert.equal(row.solverColor, original.get(row.positionId).solverColor); }
    const p = paired(byArm('original'), byArm('null'), row => row.positionId);
    assert.deepEqual({ bothSupported: p.both, onlyOriginal: p.lost, onlyNull: p.gained, neither: p.neither }, s.pairs);
    nullPairs[name] = p;
    assert.deepEqual(['original', 'null'].flatMap(arm => byArm(arm).filter(row => WIN.has(row.status)).map(row => ({ arm,
      positionId: row.positionId, gameId: row.gameId, fen: row.fen, solverColor: row.solverColor, status: row.status,
      gain: row.result.gain, moves: row.result.line, solverMoves: row.result.solverMoves }))), s.supported);
  }
  const mateOnlyDeep = runs['mate-all'].filter(row => /^mate_/.test(row.category));
  statistics['mate-all-mate-subset'] = costs(mateOnlyDeep);
  const sourceSupport = rows => [...new Set(rows.map(row => row.positionId))].map(id => ({ id,
    status: rows.some(row => row.positionId === id && WIN.has(row.status)) ? 'engine-supported' : 'unverified' }));
  const mateIncomplete = Object.fromEntries([['mate-follow', runs['mate-follow']], ['mate-all-mate-subset', mateOnlyDeep]].map(([name, rows]) => {
    const withheld = rows.filter(row => row.status === 'inconclusive');
    return [name, { inconclusive: withheld.length, endingReason: count(withheld.map(row => row.result.steps.at(-1).reason)),
      bySolverStep: count(withheld.map(row => String(row.result.steps.at(-1).step))),
      scope: 'incomplete-multipv can mean missing or rejected pairs (bounds, depth, duplicate-PV guards). These rows do not retain the invalid raw pair or failing guard, so they do not show that no mate exists.' }];
  }));
  const mateOneAmbiguityWitnesses = runs['mate-follow'].filter(row => row.status === 'ambiguous-first-move').map(row => {
    assert.equal(row.category, 'mate_1');
    const step = row.result.steps[0], moves = [step.rank1, step.rank2]; assert.notEqual(moves[0], moves[1]);
    for (const move of moves) { const game = new Chess(row.fen); play(game, move); assert(game.isCheckmate()); }
    return { id: row.id, fen: row.fen, expectedSolution: row.expectedSolution, independentlyMatingMoves: moves };
  });
  assert.equal(mateOneAmbiguityWitnesses.length, 4);
  return { format: 'levelup-practical-screens-review-001', reviewedOn: '2026-12-13', manifestSha256LF: input.manifestSha256LF,
    reviewerSha256LF: sha(lf(fs.readFileSync(__filename, 'utf8'))), dataset: validation,
    summariesReconstructed: true, keyIdentity: recoverKeys(raw, snapshot, summaries), statistics,
    mateIncomplete, mateOneAmbiguityWitnesses, materialComparison: paired(runs['material-follow'], runs['material-deep']),
    mateComparison: paired(runs['mate-follow'], mateOnlyDeep, row => row.id, row => row.status === 'unique-mate-line-candidate'),
    nullPairs, nullBudgetComparison: paired(runs['practical-null'], runs['null-deep']),
    nullSourceBudgetComparison: paired(sourceSupport(runs['practical-null']), sourceSupport(runs['null-deep'])),
    pegasusRootReceipts: { rows: positions.length, checksumsValid: true, distinctSourceGames: new Set(runs.practical.map(row => row.gameId)).size,
      positionIdsMatch: true, historyAndVariantReplay: 'Not independently replayed: original wide source/profile/game histories were not supplied.' },
    newEngineQueries: 0, limitations: ['Engine/PV support and bounded captures are useful screens, not all-defense proofs.',
      'The 600 puzzles are selected positive examples; they do not measure false positives on general candidate positions.',
      'The null arm changes the position and side to move, so extra supported roots measure nomination breadth rather than stronger verification.',
      'Native engine binary/build and historical run timing environment are not fingerprinted by these pilots.'] };
}
function render(r) {
  const rows = [ ['Lichess material, 250k / depth 14', 'material-follow', 178], ['Lichess material, 3M / depth 20', 'material-deep', 191],
    ['Lichess mate, 250k / depth 14', 'mate-follow', 247], ['Lichess mate subset, 3M / depth 20', 'mate-all-mate-subset', 240],
    ['Pegasus original + null, 250k / depth 14', 'practical-null', 24], ['Pegasus original + null, 500k / depth 16 / five moves', 'null-deep', 24] ];
  const summary = `# Simplified verifier pilot review\n\nAll seventeen uploaded files are retained under a byte/checksum manifest, alongside a source snapshot from commit ${r.keyIdentity.codeCommit}. Seven summaries reconstruct from their journals. The 600 CSV/JSON puzzle records agree, and every setup plus all 1,800 listed solution plies legally replay; listed mates and material gains match. The 104 historical position-receipt checksums also validate. No engine or proof search ran for this review.\n\n| Workload | Rows | Supported candidates | Recorded time | Median per row |\n| --- | ---: | ---: | ---: | ---: |\n${rows.map(([label, name, supported]) => { const s = r.statistics[name]; return `| ${label} | ${s.rows} | ${supported} | ${(s.totalMs / 1000).toFixed(3)} s | ${s.medianMs} ms |`; }).join('\n')}\n\nSupport labels are heuristic screening outcomes. Mate candidates follow an actual mating line and pass budgeted fastest-mate comparisons; material candidates pass their stated engine/capture screens. They are not interchangeable with exhaustive all-defense certificates.\n\nDeeper material searches gain 36 candidates and lose 23, leaving a net increase of 13 (178 to 191) for ${(r.statistics['material-deep'].totalMs / r.statistics['material-follow'].totalMs).toFixed(2)} times the recorded cost. Deeper mate searches gain 26 and lose 33 on the same 300 mate roots (247 to 240), at ${(r.statistics['mate-all-mate-subset'].totalMs / r.statistics['mate-follow'].totalMs).toFixed(2)} times the cost. The mate node/depth settings are absent from the summaries but their run keys reconstruct exactly using the saved source and dataset line-ending variants. The deeper all-600 mate run also returns zero candidates on its 300 material rows.\n\nThe cheap original/null Pegasus comparison gives 9 original supports and 15 null supports, with 2 source positions represented by both arms and 22 by either. The deeper comparison gives 10 original and 14 null, still 22 source positions. These are different hypothetical side-to-move questions, so null yield is candidate discovery, not an accuracy or verifier speed improvement. Three null positions are explicitly skipped for passing in check.\n\nThe sample is a valuable positive-control benchmark. Its fixed groups, quality filters and rating bands do not represent random mining positions; listed material gains do not prove the same gain against every defense. Add independently checked negative/ambiguous controls and review the fast/deep disagreement cases before treating support rates as accuracy. Preserve a cheap-screen/deeper-confirmation funnel rather than applying the deepest budget to every root. Original Pegasus wide source/profile histories and actual engine executable fingerprints were not supplied, so those identities remain limited.\n`;
  return summary + `\nAll ${r.mateIncomplete['mate-follow'].inconclusive} cheap and ${r.mateIncomplete['mate-all-mate-subset'].inconclusive} deeper mate inconclusives end with incomplete-multipv. Their solver-step counts are 19/10/8 and 20/14/11 respectively. This label also covers bound/depth/duplicate-PV validation failures; the rejected raw pair and exact failing guard were not retained. Record those details and consider an earlier fully valid common-depth pair before assuming that deeper search fails to find the tactic.\n\nFour Lichess mate-in-one examples independently have two legal mating moves each. Their ambiguity rejection is appropriate for a unique-answer policy; not every positive database puzzle is a unique-answer positive control. The exact witnesses are retained in JSON.\n`;
}
function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check'); const result = review();
  for (const [suffix, output] of [['.review.json', JSON.stringify(result, null, 2) + '\n'], ['.review.md', render(result)]]) {
    if (args[0] === '--check') assert.equal(lf(fs.readFileSync(PREFIX + suffix, 'utf8')), output);
    else fs.writeFileSync(PREFIX + suffix, output);
  }
  console.log('Reconstructed seven practical-screen summaries and replayed the 600 listed puzzle solutions; no new searches.'); return result;
}
if (require.main === module) { try { main(); } catch (error) { console.error('Practical screen review:', error.message); process.exitCode = 1; } }
module.exports = { PREFIX, inputs, review, render, main };
