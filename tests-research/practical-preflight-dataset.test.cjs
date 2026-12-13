'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { makeRules } = require('../scripts/screen-puzzles');
const { traceMate } = require('../scripts/puzzles/practical/mate-screen');
const root = path.resolve(__dirname, '../experiments/puzzles/results');
const read = name => zlib.gunzipSync(fs.readFileSync(path.join(root, name))).toString('utf8');

test('all 100 saved mate-one roots and real later mate finishes resolve without new native analysis', async () => {
  const dataset = JSON.parse(read('practical-screens-001.lichess-600.json.gz'));
  const puzzles = dataset.puzzles.filter(row => row.category === 'mate_1');
  assert.equal(puzzles.length, 100);
  const counts = {}, rules = makeRules(); let engineAttempts = 0, visits = 0;
  for (const puzzle of puzzles) {
    const result = await traceMate({ rules, fen: puzzle.fen, solverColor: puzzle.solverColor,
      lichessSolution: puzzle.solution, analyze: async () => { engineAttempts++; throw new Error('An immediate mate requires no native query.'); } });
    counts[result.status] = (counts[result.status] || 0) + 1;
    assert.equal(result.verifiedMate, true); assert.equal(result.engineSearches, 0);
    assert.equal(result.rootImmediateMateExact, true);
    if (result.status === 'unique-mate-line-candidate') assert.equal(result.sameFullLine, true);
    visits += result.tacticalStats.nodes;
  }
  assert.deepEqual(counts, { 'unique-mate-line-candidate': 96, 'ambiguous-first-move': 4 });
  assert.equal(visits, 3669); assert.equal(engineAttempts, 0);

  // Replay saved engine decisions, rather than consulting the Lichess answer
  // to choose moves. These are regression witnesses, not fresh analyses or
  // a measured comparison of native engine strength.
  const rows = read('practical-screens-001.mate-follow-results.jsonl.gz').trim().split('\n').map(JSON.parse);
  for (const moves of [2, 3]) {
    const source = rows.find(row => row.category === 'mate_' + moves && row.status === 'unique-mate-line-candidate');
    let replayedQueries = 0;
    const result = await traceMate({ rules, fen: source.fen, lichessSolution: source.expectedSolution,
      analyze: async query => {
        replayedQueries++;
        const step = source.result.steps.find(row => row.fen === query.fen);
        assert(step?.rank1 && step.rank2);
        return { complete: true, scope: 'Replay of saved engine decisions; no new native query.', lines: [
          { multipv: 1, depth: step.depth, score: step.best, pv: [step.rank1, ...(step.defense ? [step.defense] : [])] },
          { multipv: 2, depth: step.depth, score: step.runnerUp, pv: [step.rank2] }
        ] };
      } });
    assert.equal(result.status, 'unique-mate-line-candidate'); assert.equal(result.mateMoves, moves);
    assert.equal(result.verifiedMate, true); assert.equal(result.exactMateFinishes, 1);
    assert.equal(result.steps.at(-1).source, 'all-legal-mate-one'); assert.equal(replayedQueries, moves - 1);
  }
});
