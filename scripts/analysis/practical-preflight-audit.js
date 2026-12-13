'use strict';

// Read-only receipt and deterministic decision replay. Never starts an engine.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const sorted = items => [...items].sort();

async function audit(raw, { root, replay = true } = {}) {
  assert(root, 'Pass the repository root explicitly.');
  const { Chess } = require(require.resolve('chess.js', { paths: [root] }));
  const runner = require(path.join(root, 'scripts/screen-puzzles.js'));
  const { selectValidDepth } = require(path.join(root, 'scripts/puzzles/practical/engine.js'));
  const { traceMate } = require(path.join(root, 'scripts/puzzles/practical/mate-screen.js'));
  const { verifyPracticalMaterial } = require(path.join(root, 'scripts/puzzles/practical/material-screen.js'));
  const archivedBytes = zlib.gunzipSync(fs.readFileSync(path.join(root, 'experiments/puzzles/results/practical-screens-001.lichess-600.json.gz')));
  const archived = JSON.parse(archivedBytes), all = new Set(), goals = {};
  let inputsBytes;
  const play = (game, move) => game.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });
  const total = { positions: 0, engineReceipts: 0, rawInfoLines: 0, actualLinePlies: 0, acceptedMaterial: 0, terminalMateLines: 0, deterministicReplays: 0 };
  for (const goal of ['mate', 'material']) {
    const owner = JSON.parse(raw[goal + '-owner.json']), report = JSON.parse(raw[goal + '-report.json']);
    const { hash, ...body } = owner;
    assert.equal(owner.format, runner.FORMAT); assert.equal(owner.goal, goal); assert.equal(sha(body), hash);
    const bytes = raw[goal + '-inputs.json']; assert.equal(sha(bytes), owner.inputSha256);
    if (inputsBytes) assert(bytes.equals(inputsBytes)); else inputsBytes = bytes;
    const dataset = runner.validateInput(bytes); assert.deepEqual(dataset, archived);
    assert.deepEqual(owner.implementation, runner.implementations());
    assert.equal(owner.engine.sha256, sha(fs.readFileSync(path.join(root, 'stockfish/fairy-stockfish-levelup_x86-64.exe'))));
    const selected = dataset.puzzles.filter(p => p.category.startsWith(goal + '_'));
    assert.deepEqual(selected.map(p => p.id), owner.selection); assert.equal(selected.length, 300);
    const text = raw[goal + '-results.jsonl'].toString('utf8'); assert(text.endsWith('\n'), 'No incomplete journal tail.');
    const rows = text.trim().split(/\r?\n/).map(JSON.parse); assert.equal(rows.length, selected.length);
    const categories = {}, goalTotals = { positions: rows.length, engineReceipts: 0, rawInfoLines: 0, actualLinePlies: 0, deterministicReplays: 0 };
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index], p = selected[index], { hash: rowHash, ...rowBody } = row;
      assert.equal(sha(rowBody), rowHash); assert.equal(row.ownerHash, hash);
      assert.equal(row.id, p.id); assert(!all.has(row.id)); all.add(row.id);
      for (const key of ['fen', 'category', 'solverColor']) assert.equal(row[key], p[key]);
      assert.deepEqual(row.expectedSolution, p.solution); assert.equal(row.status, row.result.status);
      assert.equal(row.engineSearches, row.searches.length);
      assert.equal(row.engineSearches, row.result.engineSearches ?? row.result.totals.engineSearches);
      assert.equal(row.exactMateFinishes, row.result.exactMateFinishes || 0);
      assert.equal(row.captureFinishes, row.result.captureFinishes || 0);
      assert.equal(row.preflightVisits, row.result.preflightStats?.nodes ?? row.result.tacticalStats?.nodes);
      assert(Number.isFinite(row.elapsedMs) && row.elapsedMs >= 0);
      const g = categories[p.category] ||= { completed: 0, counts: {}, engineSearches: 0, exactMateFinishes: 0,
        captureFinishes: 0, preflightVisits: 0, elapsedMs: 0, rootMatches: 0, lineMatches: 0 };
      g.completed++; g.counts[row.status] = (g.counts[row.status] || 0) + 1;
      for (const key of ['engineSearches', 'exactMateFinishes', 'captureFinishes', 'preflightVisits', 'elapsedMs']) g[key] += row[key];
      g.rootMatches += Number(row.sameRootMove); g.lineMatches += Number(row.sameFullLine);
      const actual = row.result.played || row.result.line;
      assert(Array.isArray(actual));
      assert.equal(row.sameRootMove, actual[0] === p.solution[0]);
      assert.equal(row.sameFullLine, actual.length === p.solution.length && actual.every((move, i) => move === p.solution[i]));
      const board = new Chess(row.fen);
      for (const move of actual) { assert(play(board, move)); goalTotals.actualLinePlies++; }
      if (goal === 'mate') {
        assert.equal(row.result.verifiedMate, true); assert(board.isCheckmate());
        assert.notEqual(board.turn(), p.solverColor); total.terminalMateLines++;
      } else if (['capture-supported', 'engine-supported'].includes(row.status)) {
        total.acceptedMaterial++;
        assert(row.result.gain >= owner.settings.minimumGain);
        const lastAudit = row.result.trace.filter(item => item.role === 'audit').at(-1);
        assert.equal(lastAudit.worstCaptureGain, row.result.gain);
        if (lastAudit.immediateGain !== undefined) assert.equal(runner.materialBalance(board.fen(), p.solverColor) - runner.materialBalance(p.fen, p.solverColor), lastAudit.immediateGain);
      }
      for (const { query, receipt } of row.searches) {
        const q = new Chess(query.fen), legal = q.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion || ''));
        assert.equal(query.legalMoveCount, legal.length); assert(legal.includes(receipt.bestmove));
        assert.equal(receipt.requestedMultiPV, query.multipv);
        assert.equal(receipt.expectedVariations, Math.min(query.multipv, query.legalMoveCount));
        assert.equal(receipt.nodeBudget, query.nodes); assert.equal(receipt.depthBudget, query.depth);
        assert.equal(query.nodes, owner.settings.nodes); assert.equal(query.depth, owner.settings.depth);
        assert(Number.isFinite(receipt.elapsedMs) && receipt.elapsedMs >= 0);
        const snapshot = selectValidDepth(receipt.rawLines, receipt.expectedVariations, receipt.bestmove);
        for (const [key, value] of Object.entries(snapshot)) assert.deepEqual(receipt[key], value, `Raw receipt field ${key}: ${goal}/${p.id}`);
        for (const line of snapshot.lines) { assert(legal.includes(line.pv[0])); const pv = new Chess(query.fen); for (const move of line.pv) assert(play(pv, move)); }
        goalTotals.engineReceipts++; goalTotals.rawInfoLines += receipt.rawLines.length;
      }
      if (replay) {
        let cursor = 0;
        const analyze = async query => {
          const receipt = row.searches[cursor++]; assert(receipt, `No unrecorded engine query: ${goal}/${p.id}`);
          const actualQuery = copy({ fen: query.fen, multipv: query.multipv, nodes: query.nodes, depth: query.depth, legalMoveCount: query.legalMoveCount });
          assert.deepEqual(actualQuery, receipt.query, `Query order/context: ${goal}/${p.id}`);
          return copy(receipt.receipt);
        };
        const settings = owner.settings;
        const common = { rules: runner.makeRules(), fen: p.fen, solverColor: p.solverColor, analyze,
          nodes: settings.nodes, depth: settings.depth, maxMateMoves: settings.maxSolverMoves };
        const result = goal === 'mate' ? await traceMate({ ...common, lichessSolution: p.solution })
          : await verifyPracticalMaterial({ ...common, materialBalance: runner.materialBalance, maxSolverMoves: settings.maxSolverMoves,
            searchNodes: settings.nodes, searchDepth: settings.depth, minGapCp: settings.minGapCp, minimumGain: settings.minimumGain,
            capturePlies: settings.capturePlies, captureNodeLimit: settings.captureNodeLimit });
        assert.equal(cursor, row.searches.length); assert.deepEqual(copy(result), row.result, `Decision replay: ${goal}/${p.id}`);
        goalTotals.deterministicReplays++;
      }
    }
    assert.equal(report.format, owner.format); assert.equal(report.ownerHash, owner.hash); assert.equal(report.goal, goal);
    assert.equal(report.state, 'complete'); assert.equal(report.total, rows.length); assert.equal(report.completed, rows.length); assert.equal(report.remaining, 0);
    assert.deepEqual(report.settings, owner.settings); assert.deepEqual(report.categories, categories);
    assert.deepEqual(report.engineMetadata, rows.find(row => row.engineMetadata).engineMetadata);
    assert.equal(report.engineStarted, rows.some(row => row.engineSearches > 0));
    assert(!report.error && !report.failedId);
    for (const key of Object.keys(goalTotals)) total[key] += goalTotals[key];
    goals[goal] = goalTotals;
  }
  assert.deepEqual(sorted(all), sorted(archived.puzzles.map(p => p.id))); assert.equal(all.size, 600);
  return { ...total, goals, copiedInputSha256: sha(inputsBytes), copiedInputBytesMatchArchivedDataset: inputsBytes.equals(archivedBytes),
    allSelectedIdsUniqueAndMatchArchived600: true, ownersAndJournalsValid: true, localImplementationAndBinaryMatch: true,
    reportsReaggregated: true, legalLinesReplayed: true, rawUciSnapshotsReconstructed: true,
    decisionsReproducedWithSavedReceipts: replay,
    scope: 'Read-only checks of recorded receipts and deterministic decisions. No new engine search and no all-defense proof.' };
}
module.exports = { audit };
