'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPuzzlePractice } = require('../src/puzzle-practice');
const examples = require('../src/puzzle-examples.json');
const copy = value => structuredClone(value);

function fixture() {
  let milliseconds = 0;
  const epoch = Date.parse('2026-12-04T12:00:00Z');
  const tracker = createPuzzlePractice({ now: () => milliseconds, wallNow: () => epoch + milliseconds, runId: 'unit-practice' });
  const puzzles = examples.puzzles.map((puzzle, index) => ({ ...copy(puzzle), id: `practice-${index + 1}`,
    provenance: { ...copy(puzzle.provenance), kind: 'panel', runId: 'unit-source', stageKey: 'unit-stage',
      gameId: index < 2 ? 'same-source-game' : 'different-source-game', attempt: 1,
      sourceProfileHash: 'unit-profile', ply: index * 2 } }));
  const pack = { ...copy(examples), puzzles };
  const entries = puzzles.map((puzzle, index) => ({ puzzle, index, number: index + 1, total: puzzles.length,
    label: ['1a', '1b', '2a'][index], gameKey: index < 2 ? 'source-game-1' : 'source-game-2',
    relations: index < 2 ? [{ id: puzzles[index === 0 ? 1 : 0].id, kind: 'same-game' }] : [] }));
  return { tracker, pack, puzzles, entries, tick: amount => { milliseconds += amount; },
    start: () => tracker.start({ pack, puzzles, entries, name: 'Timing fixture.json' }) };
}

test('timed attempts retain stable puzzle metadata and count moves, mistakes and hints', () => {
  const f = fixture(), before = JSON.stringify([f.pack, f.entries]);
  assert.equal(f.tracker.export(), null);
  f.start(); f.tracker.begin(f.puzzles[0]); f.tick(1500);
  f.tracker.event('move', { request: 'g6g5', accepted: false, played: false });
  f.tracker.event('hint'); f.tick(1000);
  f.tracker.event('move', { request: 'g6g7', accepted: true, played: true });
  f.tracker.finish('solved'); f.tracker.end('finished');
  const report = f.tracker.export(), attempt = report.attempts[0];
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.format, 'levelup-puzzle-practice-v1');
  assert.equal(report.runId, 'unit-practice');
  assert.equal(report.pack.name, 'Timing fixture.json');
  assert.deepEqual(report.pack.puzzleIds, f.puzzles.map(puzzle => puzzle.id));
  assert.equal(attempt.number, 1); assert.equal(attempt.puzzleId, f.puzzles[0].id);
  assert.equal(attempt.label, '1a'); assert.equal(attempt.packNumber, 1);
  assert.equal(attempt.source.gameId, 'same-source-game');
  assert.equal(attempt.source.runId, 'unit-source');
  assert.equal(attempt.fen, f.puzzles[0].fen); assert.equal(attempt.variant, f.puzzles[0].variant);
  assert.deepEqual(attempt.goal, f.puzzles[0].goal);
  assert.equal(attempt.outcome, 'solved'); assert.equal(attempt.elapsedMs, 2500);
  assert.equal(attempt.moveAttempts, 2); assert.equal(attempt.wrongMoves, 1); assert.equal(attempt.hints, 1);
  assert.equal(report.summary.solved, 1); assert.equal(report.summary.cleanSolved, 0);
  assert.equal(report.summary.hints, 1); assert.equal(report.summary.wrongMoves, 1);
  assert.equal(report.summary.elapsedMs, 2500);
  assert.ok(attempt.events.some(event => event.kind === 'hint'));
  assert.equal(attempt.events.filter(event => event.kind === 'move').length, 2);
  assert.match(JSON.stringify(attempt.events), /g6g5/);
  assert.equal(JSON.stringify([f.pack, f.entries]), before);
});

test('overlapping menu and visibility pauses exclude time until every reason resumes', () => {
  const f = fixture(); f.start(); f.tracker.begin(f.puzzles[0]);
  f.tick(1000); f.tracker.pause('menu');
  f.tick(2000); f.tracker.pause('hidden');
  f.tick(1000); f.tracker.resume('menu');
  f.tick(500);
  assert.equal(f.tracker.state().paused, true);
  assert.equal(f.tracker.state().elapsedMs, 1000);
  assert.equal(f.tracker.export().attempts[0].elapsedMs, 1000);
  f.tracker.resume('hidden'); f.tick(500);
  f.tracker.finish('solved'); f.tracker.end('finished');
  const report = f.tracker.export();
  assert.equal(report.attempts[0].elapsedMs, 1500);
  assert.equal(report.summary.elapsedMs, 1500);
  assert.equal(report.summary.cleanSolved, 1);
  assert.equal(f.tracker.state().active, false);
});

test('reveal, skip and retry are distinct outcomes and a familiar retry is not a clean first solve', () => {
  const f = fixture(); f.start();
  f.tracker.begin(f.puzzles[0]); f.tick(100); f.tracker.event('reveal'); f.tracker.finish('revealed');
  f.tracker.begin(f.puzzles[1]); f.tick(200); f.tracker.finish('skipped');
  f.tracker.begin(f.puzzles[2]); f.tick(300); f.tracker.finish('retry');
  f.tracker.begin(f.puzzles[2]); f.tick(400); f.tracker.finish('solved'); f.tracker.end('finished');
  const report = f.tracker.export();
  assert.deepEqual(report.attempts.map(attempt => attempt.outcome), ['revealed', 'skipped', 'retry', 'solved']);
  assert.deepEqual(report.attempts.map(attempt => attempt.elapsedMs), [100, 200, 300, 400]);
  assert.equal(report.attempts[2].seenInRecordedRuns, false);
  assert.equal(report.attempts[3].seenInRecordedRuns, true);
  assert.equal(report.summary.attempts, 4); assert.equal(report.summary.solved, 1);
  assert.equal(report.summary.cleanSolved, 0); assert.equal(report.summary.skipped, 1);
  assert.equal(report.summary.revealed, 1); assert.equal(report.summary.elapsedMs, 1000);
});

test('same-game exposure is recorded separately from repeating a puzzle, including across run starts', () => {
  const f = fixture(); f.start();
  f.tracker.begin(f.puzzles[0]); f.tick(100); f.tracker.finish('solved');
  f.tracker.begin(f.puzzles[1]); f.tick(100); f.tracker.finish('solved');
  f.tracker.begin(f.puzzles[2]); f.tick(100); f.tracker.finish('solved'); f.tracker.end();
  const report = f.tracker.export();
  assert.equal(report.attempts[0].seenInRecordedRuns, false);
  assert.equal(report.attempts[0].sameGameSeenInRecordedRuns, false);
  assert.equal(report.attempts[1].seenInRecordedRuns, false);
  assert.equal(report.attempts[1].sameGameSeenInRecordedRuns, true);
  assert.ok(report.attempts[1].relatedSeenIds.includes(f.puzzles[0].id));
  assert.equal(report.attempts[2].sameGameSeenInRecordedRuns, false);
  f.start(); f.tracker.begin(f.puzzles[0]);
  const next = f.tracker.export().attempts[0];
  assert.equal(next.seenInRecordedRuns, true);
  assert.equal(next.sameGameSeenInRecordedRuns, true);
  assert.equal(next.outcome, 'in-progress');
});

test('exporting an open attempt creates a detached snapshot without ending it', () => {
  const f = fixture(); f.start(); f.tracker.begin(f.puzzles[0]); f.tick(250);
  const report = f.tracker.export();
  assert.equal(report.attempts.length, 1); assert.equal(report.attempts[0].outcome, 'in-progress');
  assert.equal(report.attempts[0].elapsedMs, 250);
  assert.equal(report.endedAt, null); assert.equal(f.tracker.state().currentPuzzleId, f.puzzles[0].id);
  report.pack.name = 'changed'; report.pack.puzzleIds.length = 0;
  report.sequence[0].label = 'changed'; report.attempts[0].goal.moves = 999;
  report.attempts[0].events.push({ kind: 'fake' }); report.summary.solved = 999;
  f.tick(250);
  const current = f.tracker.export();
  assert.equal(current.pack.name, 'Timing fixture.json'); assert.equal(current.pack.puzzleIds.length, 3);
  assert.equal(current.sequence[0].label, '1a');
  assert.deepEqual(current.attempts[0].goal, f.puzzles[0].goal);
  assert.equal(current.attempts[0].outcome, 'in-progress'); assert.equal(current.attempts[0].elapsedMs, 500);
  assert.ok(!current.attempts[0].events.some(event => event.kind === 'fake'));
  assert.equal(current.summary.solved, 0);
  f.tracker.finish('solved');
  assert.equal(f.tracker.export().attempts.length, 1);
  assert.equal(f.tracker.export().attempts[0].elapsedMs, 500);
});

test('ending a run finalizes an unfinished attempt once and stops elapsed time', () => {
  const f = fixture(); f.start(); f.tracker.begin(f.puzzles[0]); f.tick(1000);
  f.tracker.end('return-to-game');
  const ended = f.tracker.export();
  assert.equal(ended.endingReason, 'return-to-game'); assert.equal(ended.attempts[0].outcome, 'skipped');
  assert.equal(ended.attempts[0].elapsedMs, 1000); assert.ok(ended.endedAt);
  assert.equal(f.tracker.state().active, false); assert.equal(f.tracker.state().currentPuzzleId, null);
  f.tick(10000); f.tracker.end('again'); f.tracker.finish('solved');
  assert.deepEqual(f.tracker.export(), ended);
});

test('advancing before a solution records a skip and paused actions do not become attempts', () => {
  const f = fixture(); f.start(); f.tracker.begin(f.puzzles[0]); f.tick(100);
  f.tracker.begin(f.puzzles[1]); f.tick(50);
  f.tracker.pause('menu'); f.tick(1000);
  f.tracker.event('move', { request: 'g6g5', accepted: false }); f.tracker.event('hint');
  f.tracker.resume('menu'); f.tick(50); f.tracker.end();
  const report = f.tracker.export();
  assert.deepEqual(report.attempts.map(attempt => attempt.outcome), ['skipped', 'skipped']);
  assert.deepEqual(report.attempts.map(attempt => attempt.elapsedMs), [100, 100]);
  assert.equal(report.summary.skipped, 2); assert.equal(report.summary.elapsedMs, 200);
  assert.equal(report.summary.hints, 0); assert.equal(report.summary.wrongMoves, 0);
  assert.equal(report.attempts[1].moveAttempts, 0);
});

test('run and event descriptors are copied from callers and a live run cannot be overwritten', () => {
  const f = fixture(); f.start();
  assert.throws(() => f.start(), /End the current timed run/);
  const sourceName = f.puzzles[0].provenance.gameId;
  f.puzzles[0].provenance.gameId = 'mutated-source'; f.entries[0].label = 'mutated-label';
  f.tracker.begin(f.puzzles[0]);
  const detail = { request: { from: 'g6', to: 'g7' }, accepted: true, played: true };
  f.tracker.event('move', detail); detail.request.to = 'g5';
  const report = f.tracker.export();
  assert.equal(report.attempts[0].source.gameId, sourceName); assert.equal(report.attempts[0].label, '1a');
  assert.equal(report.attempts[0].events[0].request.to, 'g7');
  f.tracker.end();
  assert.throws(() => f.tracker.start({ pack: { puzzles: [] } }), /Choose puzzles/);
});

test('starting another run retains finished observations in subsequent exports', () => {
  const f = fixture(); f.start(); f.tracker.begin(f.puzzles[0]); f.tick(1234);
  f.tracker.finish('solved'); f.tracker.end('finished');
  f.start(); f.tracker.begin(f.puzzles[1]);
  const report = f.tracker.export();
  assert.equal(report.previousRuns.length, 1);
  assert.equal(report.previousRuns[0].attempts[0].puzzleId, f.puzzles[0].id);
  assert.equal(report.previousRuns[0].attempts[0].elapsedMs, 1234);
  report.previousRuns[0].attempts[0].elapsedMs = -1;
  assert.equal(f.tracker.export().previousRuns[0].attempts[0].elapsedMs, 1234);
});

test('practice exports distinguish the displayed-line policy and detach its exact defender choices', () => {
  const { METHOD, POLICY } = require('../src/puzzle-played-line');
  const f = fixture(), puzzle = f.puzzles[0];
  puzzle.provenance.proof = { status: 'proved', method: METHOD, uniquenessPolicy: POLICY,
    moves: puzzle.goal.moves, allLegalDefenses: true, displayLine: [puzzle.solution.move] };
  f.puzzles[1].provenance.proof = { status: 'proved', method: 'exhaustive-bounded-mate', solution: 'not copied into observations' };
  f.start();
  const expected = { method: METHOD, uniquenessPolicy: POLICY, displayLine: [puzzle.solution.move] };
  puzzle.provenance.proof.displayLine[0] = 'a1a2';
  f.tracker.begin(puzzle); f.tick(100); f.tracker.finish('solved');
  const report = f.tracker.export();
  assert.deepEqual(report.sequence[0].verification, expected);
  assert.deepEqual(report.attempts[0].verification, expected);
  assert.deepEqual(report.sequence[1].verification, { method: 'exhaustive-bounded-mate' });
  assert.equal(report.sequence[2].verification, undefined, 'legacy authored packs need no new field');
  report.attempts[0].verification.displayLine[0] = 'b1b2';
  assert.deepEqual(f.tracker.export().attempts[0].verification, expected);
});

test('failed policy validation leaves previous observations unchanged before a new practice run', () => {
  const f = fixture(); f.start(); f.tracker.begin(f.puzzles[0]); f.tracker.finish('solved'); f.tracker.end();
  const before = f.tracker.export();
  f.puzzles[0].provenance.proof = { uniquenessPolicy: 'unsupported' };
  assert.throws(() => f.start(), /displayed-line proof metadata/);
  assert.deepEqual(f.tracker.export(), before);
});
