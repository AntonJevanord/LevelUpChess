'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('../scripts/balance/v20-army-stats');
const plan = { armies: ['A', 'B', 'C'].map((key, index) => ({ key, label: key, index })),
  pairs: [{ index: 0, a: 0, b: 1 }, { index: 1, a: 0, b: 2 }, { index: 2, a: 1, b: 2 }],
  openings: Array.from({ length: 64 }, () => ({})), settings: { nodes: 40000 } };
const row = (aColor, result, extra = {}) => ({ id: 'fixture', pairIndex: 0, caseIndex: 0, aColor,
  status: 'completed', result, attempt: 1, ...extra });

test('only completed physical-color pairs score and reciprocity preserves each army’s color', () => {
  const state = api.createStatistics(plan);
  state.apply(row('w', '1-0'));
  assert.equal(state.progress().finalizedGames, 1); assert.equal(state.progress().scoredGames, 0);
  state.apply(row('b', '1/2-1/2'));
  const report = state.report(), a = report.armies[0], b = report.armies[1];
  assert.equal(report.scoredGames, 2); assert.equal(a.availableScore, 0.75); assert.equal(b.availableScore, 0.25);
  assert.equal(a.whiteScore, 1); assert.equal(a.blackScore, 0.5);
  assert.equal(b.whiteScore, 0.5); assert.equal(b.blackScore, 0);
  assert.equal(a.score, null); assert.equal(a.completePairs, 1); assert.equal(a.scheduledPairs, 2);
  assert.deepEqual([a.wins, a.draws, a.losses], [1, 1, 0]);
  const csv = api.renderCSV(report); assert.match(csv, /"A","","0.75",""/); assert.match(csv, /"B","0.25","",""/);
});

test('retries replace previous outcomes once, and truncations remain finalized but unscored', () => {
  const state = api.createStatistics(plan);
  const error = row('w', '*', { status: 'error' }); state.apply(error);
  assert.equal(state.progress().historicalErrors, 1); assert.equal(state.isFinal(0, 0, 'w'), false);
  state.apply(row('b', '0-1')); state.apply(row('w', '1-0', { attempt: 2 }));
  assert.equal(state.report().matchups[0].availableScore, 1); assert.equal(state.attempt(0, 0, 'w'), 2);
  assert.equal(state.apply(row('w', '1-0', { attempt: 2 })), false);
  assert.throws(() => state.apply(row('w', '0-1', { attempt: 2 })), /Conflicting/);
  assert.equal(state.apply(error), false); assert.equal(state.progress().scoredGames, 2);
  state.apply(row('w', '*', { attempt: 3, status: 'truncated' }));
  assert.equal(state.isFinal(0, 0, 'w'), true); assert.equal(state.progress().scoredGames, 0);
  assert.equal(state.progress().finalizedGames, 2); assert.equal(state.report().armies[0].games, 0);
  assert.equal(state.progress().latestOutcomes.error, 0); assert.equal(state.progress().historicalErrors, 1);
});

test('cumulative targets preserve earlier results and distinguish missing cells from draws', () => {
  const state = api.createStatistics(plan);
  state.apply(row('w', '1/2-1/2')); state.apply(row('b', '1/2-1/2'));
  const before = state.report(); assert.equal(before.matchups[0].score, 0.5);
  state.setTarget(8); const after = state.report();
  assert.equal(after.scoredGames, 2); assert.equal(after.scheduledGames, 48);
  assert.equal(after.matchups[0].availableScore, 0.5); assert.equal(after.matchups[0].score, null);
  assert.equal(after.matchups[1].availableScore, null);
  state.apply(row('w', '1-0', { caseIndex: 7 })); state.apply(row('b', '1-0', { caseIndex: 7 }));
  assert.equal(state.report().matchups[0].availableScore, 0.5);
  assert.throws(() => state.setTarget(1)); assert.throws(() => state.setTarget(9));
  assert.throws(() => state.apply(row('w', '1-0', { caseIndex: 8 })));
});

test('Markdown displays all 192 armies, including every losing army before unplayed rows', () => {
  const large = { armies: Array.from({ length: 192 }, (_, index) => ({ index,
    key: 'army-' + index, label: 'Army' + String(index).padStart(3, '0') })), pairs: [],
    openings: Array.from({ length: 64 }, () => ({})), settings: { nodes: 40000 } };
  for (let a = 0; a < large.armies.length; a++) for (let b = a + 1; b < large.armies.length; b++) {
    large.pairs.push({ index: large.pairs.length, a, b });
  }
  const state = api.createStatistics(large);
  for (let a = 0; a < 48; a += 2) {
    const pair = large.pairs.find(pair => pair.a === a && pair.b === a + 1);
    state.apply(row('w', '1-0', { pairIndex: pair.index }));
    state.apply(row('b', '0-1', { pairIndex: pair.index }));
  }
  const text = api.renderMarkdown(state.report());
  assert.equal(text.split('\n').filter(line => /^\| Army\d{3} \|/.test(line)).length, 192);
  assert.match(text, /48 with scored color pairs; 144 without a scored pair/);
  assert.match(text, /Weighted overall army score: \*\*50\.00%\*\*/);
  assert.match(text, /\| Army001 \| 0 \/ 0 \/ 2 \| 0\.00% \| 1\/191/);
  assert.ok(text.indexOf('| Army047 |') < text.indexOf('| Army048 |'));
  assert.match(text, /differing coverage prevents a reliable strength ranking/);
  for (const army of large.armies) assert.ok(text.includes(`| ${army.label} |`));
});

test('an empty report distinguishes no scored pairs from a 50-percent score', () => {
  const text = api.renderMarkdown(api.createStatistics(plan).report());
  assert.match(text, /0 with scored color pairs; 3 without a scored pair/);
  assert.match(text, /Weighted overall army score: \*\*—\*\* \(no scored pairs yet\)/);
});
