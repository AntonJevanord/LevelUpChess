'use strict';

// Synthetic finite-state orchestration only: no native engine, chess strength
// result, or additional evaluation search is produced by these fixtures.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const command = require('../scripts/grant-design-screen');
const pilot = require('../scripts/gated-grants');
const { pieceMap, pocketLetters } = require('../src/profile-fen');

function fixture(t, { groups = 2, comparisons = 2, openings = [{ id: 'start', moves: [] }, { id: 'e-pawns', moves: ['e2e4', 'e7e5'] }], maxPlies = 8, searchHook } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-grant-screen-command-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const signals = new EventEmitter(), input = new EventEmitter();
  Object.assign(input, { isTTY: true, isRaw: false, resume() {}, pause() {}, setRawMode(value) { this.isRaw = value; } });
  const calls = { searches: [], active: 0, maxActive: 0, starts: 0, closes: 0 };
  const plan = { id: 'synthetic-grant-screen', settings: { nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies }, groups: Array.from({ length: groups }, (_, index) => {
    const id = `g${index + 1}`;
    const rows = Array.from({ length: comparisons }, (_, count) => ({ id: `${id}-c${count + 1}`, kind: 'synthetic', label: `Fixture ${count + 1}`,
      boardArmy: { fixture: count + 1 }, grantArmy: { reserve: [{ id: 'synthetic-grant', count: 1 }] } }));
    return { id, grant: { id, label: `Guard ${index + 1}`, cost: index + 1, movement: 'W', priorStatus: 'synthetic' },
      profile: { variant: id, config: `[${id}:chess]\n`, hash: `${id}-profile`, registryHash: `${id}-registry` }, registry: {}, comparisons: rows,
      schedule: rows.flatMap(row => openings.flatMap(opening => ['w', 'b'].map(aColor => ({ id: `${row.id}-${opening.id}-${aColor}`, pairId: `${row.id}-${opening.id}`,
        comparisonId: row.id, groupId: id, aColor, openingId: opening.id, openingMoves: opening.moves })))) };
  }) };
  plan.schedule = plan.groups.flatMap(group => group.schedule);
  function makeRules() {
    return { startingFen(white, black) { return `1n2k3/4p3/8/8/8/8/4P3/1N2K3[${white.reserve ? 'A' : 'a'}] w ${white.reserve ? 'KQBCDFGkq' : 'KQkqbcdfg'} - 0 ${white.fixture || black.fixture}`; },
      createBoard(startFen) {
        const pieces = pieceMap(startFen); let color = startFen.split(' ')[1], pocket = pocketLetters(startFen), rights = startFen.split(' ')[2], count = 0, searchedMoves = 0;
        const marker = startFen.split(' ')[5];
        const fen = () => {
          const ranks = [];
          for (let rank = 8; rank >= 1; rank--) {
            let text = '', empty = 0;
            for (const file of 'abcdefgh') { const piece = pieces.get(file + rank); if (piece) { if (empty) text += empty; empty = 0; text += piece; } else empty++; }
            if (empty) text += empty; ranks.push(text);
          }
          return `${ranks.join('/')}[${pocket}] ${color} ${rights || '-'} - ${count} ${marker}`;
        };
        const legal = () => {
          if (searchedMoves >= 2) return [];
          const white = color === 'w', knight = white ? 'b1c3' : 'b8c6', pawn = white ? 'e2e4' : 'e7e5';
          const result = [knight + (pocket === (white ? 'A' : 'a') ? 'a' : '')];
          if (pieces.has(pawn.slice(0, 2))) result.push(pawn);
          return result;
        };
        return { fen, turn: () => color, moves: legal, isCheck: () => false,
          san(move) { if (!legal().includes(move)) throw Error('Synthetic illegal move.'); return move[0] === 'e' ? color === 'w' ? 'e4' : 'e5' : move.length === 5 ? 'Gate+' : 'Quiet'; },
          push(move) { if (!legal().includes(move)) return false; const from = move.slice(0, 2), to = move.slice(2, 4), piece = pieces.get(from); pieces.delete(from); pieces.set(to, piece);
            if (move[0] !== 'e') { searchedMoves++; rights = rights.replace(color === 'w' ? 'B' : 'b', ''); }
            if (move.length === 5) { pieces.set(from, color === 'w' ? 'A' : 'a'); pocket = ''; }
            count++; color = color === 'w' ? 'b' : 'w'; return true; },
          outcome: () => searchedMoves >= 2 ? { result: '1-0', reason: 'checkmate' } : null, dispose() {} };
      } };
  }
  class Engine {
    constructor(options) { this.options = options; this.closed = false; }
    async start() { calls.starts++; }
    async newGame() {}
    async search(options) {
      calls.active++; calls.maxActive = Math.max(calls.maxActive, calls.active); calls.searches.push({ ...options });
      try {
        await searchHook?.({ ...options, input, signals, calls });
        await new Promise(resolve => setTimeout(resolve, 1));
        const board = makeRules().createBoard(options.fen); options.moves.forEach(move => assert.ok(board.push(move)));
        return { move: board.moves().find(move => move[0] !== 'e'), scoreInfo: { score: { type: 'cp', value: 100 }, depth: 8, pv: [] } };
      } finally { calls.active--; }
    }
    async close() { if (!this.closed) { this.closed = true; calls.closes++; } }
  }
  return { root, plan, calls, input, signals, dependencies: { enginePath: process.execPath, overlaySha256: 'f'.repeat(64), buildPlan: () => plan,
    makeRules, Engine, preflight: async () => {}, verifyOverlay() {}, input, signals, log() {} } };
}
function records(root) { return fs.readFileSync(path.join(root, 'games.jsonl'), 'utf8').trim().split('\n').map(JSON.parse); }

test('new screen has a separate owned identity while pilot defaults and argument API remain unchanged', () => {
  assert.equal(pilot.FORMAT, 'levelup-gated-grants-pilot-001');
  assert.equal(pilot.OVERLAY.entryFile, 'scripts/gated-grants.js');
  assert.equal(command.FORMAT, 'levelup-grant-design-screen-001');
  assert.equal(command.OVERLAY.definitionFile, 'src/balance-designs-grant-screen.js');
  assert.deepEqual(command.parseArgs(['--out', 'x']), { out: 'x', jobs: 3 });
  assert.throws(() => command.parseArgs(['--resume', 'x', '--jobs', '2']));
  assert.match(command.HELP, /720 games/);
  assert.match(command.HELP, /balance:grants:designs/);
});

test('central workers play complete same-opening pairs and collect diagnostics from actual searches only', async t => {
  const f = fixture(t), result = await command.runStudy(['--out', f.root, '--jobs', '2'], f.dependencies);
  assert.equal(result.report.finalizedGames, 16); assert.equal(result.report.scoredGames, 16); assert.equal(f.calls.maxActive, 2);
  assert.equal(f.calls.searches.length, 32); // two normal searches per game, zero diagnostic searches
  assert.ok(f.calls.searches.every(row => row.nodes === 40000));
  const rows = records(f.root);
  for (const row of rows) {
    assert.deepEqual(row.moves.slice(0, row.openingMoves.length), row.openingMoves);
    assert.equal(row.openingDiagnostics.initialPocket, row.openingDiagnostics.finalPocket);
    assert.equal(row.openingDiagnostics.initialRights, row.openingDiagnostics.remainingRights);
    assert.equal(row.openingEvaluation.source, 'first-post-opening-search');
    assert.equal(row.openingEvaluation.score.value, 100); assert.equal(row.openingEvaluation.perspective, 'white');
  }
  for (const group of result.report.groups) {
    assert.equal(group.score, 0.5); assert.equal(group.whiteScore, 1); assert.equal(group.blackScore, 0);
    assert.equal(group.coverage.represented, 4); assert.equal(group.comparisons.length, 2); assert.equal(group.openings.length, 2);
    assert.ok(group.openings.every(row => row.coverage.represented === 2));
  }
  assert.equal(result.report.costs.length, 2); assert.equal(result.report.openings.length, 2);
  const before = fs.readFileSync(path.join(f.root, 'games.jsonl')), searches = f.calls.searches.length;
  await command.runStudy(['--resume', f.root], f.dependencies);
  await command.runStudy(['--report', f.root], { ...f.dependencies, enginePath: undefined });
  assert.equal(f.calls.searches.length, searches); assert.deepEqual(fs.readFileSync(path.join(f.root, 'games.jsonl')), before);
  assert.equal(f.calls.starts, f.calls.closes); assert.equal(f.input.isRaw, false);
});

test('odd prefixes normalize the first actual Black search to White, then report the grant perspective', async t => {
  const f = fixture(t, { groups: 1, comparisons: 1, openings: [{ id: 'odd', moves: ['e2e4'] }] });
  const result = await command.runStudy(['--out', f.root], f.dependencies);
  for (const row of records(f.root)) {
    assert.equal(row.firstSearch.color, 'b'); assert.equal(row.openingEvaluation.score.value, -100);
    assert.equal(row.openingEvaluation.openingPlies, 1);
  }
  assert.equal(result.report.groups[0].firstSearch.meanGrantCp, 0);
  assert.equal(result.report.groups[0].firstSearch.cpSamples, 2);
});

test('p finishes one same-opening color pair rather than every opening in a comparison', async t => {
  let sent = false;
  const f = fixture(t, { groups: 1, comparisons: 1, searchHook({ input }) { if (!sent) { sent = true; input.emit('data', 'p'); } } });
  const result = await command.runStudy(['--out', f.root, '--jobs', '1'], f.dependencies);
  assert.equal(result.report.finalizedGames, 2); assert.equal(result.report.scoredGames, 2);
  assert.equal(result.report.groups[0].score, null); assert.equal(result.report.groups[0].availableScore, 0.5);
  assert.equal(result.report.groups[0].coverage.represented, 1);
  assert.equal(new Set(records(f.root).map(row => row.openingId)).size, 1);
  const resumed = await command.runStudy(['--resume', f.root], f.dependencies);
  assert.equal(resumed.report.finalizedGames, 4); assert.equal(resumed.report.complete, true);
});

test('edited opening identities or first-search diagnostics are refused before replacing reports', async t => {
  const f = fixture(t, { groups: 1, comparisons: 1 });
  await command.runStudy(['--out', f.root], f.dependencies);
  const file = path.join(f.root, 'games.jsonl'), original = fs.readFileSync(file), report = fs.readFileSync(path.join(f.root, 'report.json'));
  for (const edit of [row => { row.openingId = 'other'; }, row => { row.openingMoves = ['e2e4']; },
    row => { row.openingDiagnostics.remainingRights = '-'; }, row => { row.openingEvaluation.score.value = 9999; },
    row => { row.firstSearch.fen = row.finalFen; }]) {
    const changed = records(f.root); edit(changed[0]); fs.writeFileSync(file, changed.map(row => JSON.stringify(row) + '\n').join(''));
    await assert.rejects(command.runStudy(['--report', f.root], f.dependencies), /opening case|diagnostic/);
    assert.deepEqual(fs.readFileSync(path.join(f.root, 'report.json')), report); fs.writeFileSync(file, original);
  }
});

test('truncated or unpaired games do not score an opening; mates and bounds are separate diagnostics', async t => {
  const f = fixture(t, { groups: 1, comparisons: 1, maxPlies: 2 });
  const result = await command.runStudy(['--out', f.root], f.dependencies);
  assert.equal(result.report.finalizedGames, 4); assert.equal(result.report.scoredGames, 2);
  assert.equal(result.report.latestOutcomes.truncated, 2); assert.equal(result.report.groups[0].score, null);
  assert.equal(result.report.groups[0].openings.find(row => row.id === 'e-pawns').availableScore, null);
  assert.equal(result.report.groups[0].openings.find(row => row.id === 'e-pawns').firstSearch.unavailable, 2);
  const { summarize } = require('../scripts/balance/grant-design-screen-report');
  const manifest = JSON.parse(fs.readFileSync(path.join(f.root, command.MANIFEST))), rows = records(f.root);
  const completed = rows.filter(row => row.status === 'completed');
  completed[0].openingEvaluation = { available: true, score: { type: 'mate', value: 3 } };
  completed[1].openingEvaluation = { available: true, score: { type: 'cp', value: 10000, bound: 'lowerbound' } };
  const diagnostic = summarize(manifest, rows).groups[0].firstSearch;
  assert.equal(diagnostic.meanGrantCp, null); assert.equal(diagnostic.cpSamples, 0);
  assert.equal(diagnostic.mateForGrant + diagnostic.mateAgainstGrant, 1); assert.equal(diagnostic.boundedScores, 1);
});

test('g and q preserve opening identities and cleanup; stopped or interrupted pairs do not score', async t => {
  for (const key of ['g', 'q']) {
    let sent = false;
    const f = fixture(t, { groups: 1, comparisons: 1, openings: [{ id: 'e-pawns', moves: ['e2e4', 'e7e5'] }],
      searchHook({ input }) { if (!sent) { sent = true; input.emit('data', key); } } });
    const stopped = await command.runStudy(['--out', f.root, '--jobs', '1'], f.dependencies);
    assert.equal(stopped.stopped, true); assert.equal(stopped.report.finalizedGames, key === 'g' ? 1 : 0);
    assert.equal(stopped.report.scoredGames, 0); assert.equal(stopped.report.groups[0].availableScore, null);
    const first = records(f.root)[0];
    assert.deepEqual(first.moves.slice(0, 2), ['e2e4', 'e7e5']);
    assert.equal(first.openingDiagnostics.plies, 2);
    assert.equal(first.status, key === 'g' ? 'completed' : 'aborted');
    assert.equal(f.calls.starts, f.calls.closes); assert.equal(f.signals.listenerCount('SIGINT'), 0);
    assert.equal(f.input.listenerCount('data'), 0); assert.equal(f.input.isRaw, false);
    const resumed = await command.runStudy(['--resume', f.root], f.dependencies);
    assert.equal(resumed.report.complete, true); assert.equal(resumed.report.scoredGames, 2);
    if (key === 'q') assert.deepEqual(records(f.root).filter(row => row.id === first.id).map(row => row.attempt), [1, 2]);
    assert.equal(f.calls.starts, f.calls.closes);
  }
});

test('an engine failure after the prefix is unscored and resumes without changing its declared opening', async t => {
  let failed = false;
  const f = fixture(t, { groups: 1, comparisons: 1, openings: [{ id: 'e-pawns', moves: ['e2e4', 'e7e5'] }],
    searchHook() { if (!failed) { failed = true; throw Error('Synthetic first-search failure.'); } } });
  await assert.rejects(command.runStudy(['--out', f.root, '--jobs', '1'], f.dependencies), /paused after an engine\/rules error/);
  const first = records(f.root)[0], report = JSON.parse(fs.readFileSync(path.join(f.root, 'report.json')));
  assert.equal(first.status, 'error'); assert.deepEqual(first.moves, ['e2e4', 'e7e5']);
  assert.equal(first.firstSearch, null); assert.equal(first.openingEvaluation.available, false);
  assert.equal(report.scoredGames, 0); assert.equal(report.latestOutcomes.error, 1);
  assert.equal(f.calls.starts, f.calls.closes); assert.equal(f.signals.listenerCount('SIGTERM'), 0);
  const resumed = await command.runStudy(['--resume', f.root], f.dependencies);
  assert.equal(resumed.report.complete, true); assert.equal(resumed.report.historicalErrors, 1);
  const attempts = records(f.root).filter(row => row.id === first.id);
  assert.deepEqual(attempts.map(row => row.attempt), [1, 2]);
  assert.deepEqual(attempts[1].openingDiagnostics, first.openingDiagnostics);
  assert.equal(f.calls.starts, f.calls.closes);
});

test('forced prefixes reject upgraded pawns, captures and back-rank development before spending a gate', t => {
  const f = fixture(t), rules = f.dependencies.makeRules();
  const startFen = rules.startingFen({ reserve: [{}] }, { fixture: 1 });
  const board = rules.createBoard(startFen);
  const opening = command.applyOpening({ openingId: 'e-pawns', openingMoves: ['e2e4', 'e7e5'] }, board);
  assert.equal(opening.plies, 2); assert.equal(opening.initialRights, opening.remainingRights);
  for (const moves of [['b1c3a'], ['e2f3']]) {
    const invalid = rules.createBoard(startFen);
    assert.throws(() => command.applyOpening({ openingId: 'invalid', openingMoves: moves }, invalid), /ordinary-pawn moves/);
    assert.equal(invalid.fen(), startFen);
  }
  const upgraded = rules.createBoard(startFen.replace('4P3', '4A3'));
  assert.throws(() => command.applyOpening({ openingId: 'upgraded', openingMoves: ['e2e4'] }, upgraded), /ordinary-pawn moves/);
});

test('both launchers resume the saved owned entry rather than executing the current implementation', async t => {
  for (const selected of [pilot, command]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-saved-gated-entry-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const directory = path.join(root, 'runtime', selected.OVERLAY.name + '-' + '1'.repeat(64));
    const entry = path.join(directory, selected.OVERLAY.entryFile), manifestSha256 = 'a'.repeat(64);
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, "exports.runStudy = async (args, options) => ({ savedEntry: true, args, enginePath: options.enginePath });\n");
    fs.writeFileSync(path.join(root, selected.OWNER), JSON.stringify({ schemaVersion: 1, format: selected.FORMAT,
      directory: path.relative(root, directory).split(path.sep).join('/'), manifestSha256 }));
    const reopened = [];
    const result = await selected.main(['--resume', root], { enginePath: process.execPath,
      ensure() { throw Error('Resume must not create a current-source snapshot.'); },
      open(options) {
        reopened.push(options);
        return { directory, entry, manifestSha256, manifest: selected.OVERLAY };
      }, log() {} });
    assert.equal(result.savedEntry, true); assert.deepEqual(result.args, ['--resume', root]);
    assert.equal(result.enginePath, process.execPath);
    assert.deepEqual(reopened, [{ directory, manifestSha256 }]);
    assert.equal(fs.existsSync(path.join(root, selected.LOCK)), false);
  }
});
