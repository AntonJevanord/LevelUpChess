'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { traceMate, screenMate, terminalMoves, POLICY, TREE_FORMAT } = require('../scripts/puzzles/practical/mate-screen-v2');
const { makeRules } = require('../scripts/screen-puzzles');
const ROOT = path.resolve(__dirname, '..');
const source = zlib.gunzipSync(fs.readFileSync(path.join(ROOT,
  'experiments/puzzles/results/practical-preflight-001.mate-results.jsonl.gz'))).toString('utf8').trim().split(/\r?\n/).map(JSON.parse);
const byId = new Map(source.map(row => [row.id, row]));
async function replay(id) {
  const row = byId.get(id); assert(row); let index = 0;
  const result = await traceMate({ rules: makeRules(), fen: row.fen, solverColor: row.solverColor,
    lichessSolution: row.expectedSolution, analyze: async query => {
      const saved = row.searches[index++]; assert(saved, 'no unrecorded engine query');
      const { signal, ...actual } = query; assert.deepEqual(actual, saved.query);
      return JSON.parse(JSON.stringify(saved.receipt));
    } });
  assert.equal(index, row.searches.length);
  return result;
}
for (const [id, expected] of [
  ['3XeWL', ['e6f4', 'e6f8']], ['hT6RC', ['e4e5', 'e4f4']],
  ['x1P5P', ['e3f4', 'g3f4']], ['Yj6XS', ['d1f1', 'f6f1']],
]) {
  test(`${id}: all exact mating finishers are accepted from saved native evidence`, async () => {
    const result = await replay(id);
    assert.equal(result.status, 'mate-line-candidate'); assert.equal(result.policyEligible, true);
    assert.equal(result.answerPolicy, POLICY); assert.equal(result.terminalAlternatives, 1);
    assert.deepEqual(result.steps.at(-1).acceptedMoves, expected);
    assert.equal(result.solutionTree.format, TREE_FORMAT);
    assert.equal(result.solutionTree.allLegalDefenses, false);
    let node = result.solutionTree.root;
    while (node.choices[0].replies.length) node = node.choices[0].replies[0].next;
    assert.deepEqual(node.choices.map(choice => choice.move), expected);
    assert(node.choices.every(choice => choice.terminal === 'checkmate' && !choice.replies.length));
    assert.equal(result.verifiedMate, true);
  });
}
test('gwssC retains an earlier nonterminal ambiguity rather than trusting two mate scores', async () => {
  const result = await replay('gwssC');
  assert.equal(result.status, 'nonunique-continuation'); assert.equal(result.policyEligible, false);
  assert.equal(result.steps[1].source, 'engine'); assert.equal(result.steps[1].mateMoves, 2);
  assert.deepEqual([result.steps[1].rank1, result.steps[1].rank2], ['g6f7', 'h5h7']);
  assert.deepEqual(result.steps[1].acceptedMoves, []);
  assert.equal(result.solutionTree, null); assert.deepEqual(result.acceptedOpeningMoves, []);
});
test('a unique legacy mate remains unique and preserves its saved searches and line', async () => {
  const result = await replay('cvGUS'), before = byId.get('cvGUS');
  assert.equal(result.status, 'unique-mate-line-candidate'); assert.equal(result.terminalAlternatives, 0);
  assert.equal(result.legacyStatus, before.status); assert.equal(result.engineSearches, before.engineSearches);
  assert.deepEqual(result.played, before.result.played); assert.equal(result.policyEligible, true);
});
test('an immediate root screen accepts alternatives without launching an engine', async () => {
  const row = byId.get('3XeWL');
  const result = await screenMate({ rules: makeRules(), fen: row.fen,
    analyze: async () => { throw new Error('Immediate mate needs no engine'); } });
  assert.equal(result.status, 'mate-line-candidate'); assert.equal(result.engineSearches, 0);
  assert.deepEqual(result.acceptedMoves, ['e6f4', 'e6f8']);
});
test('alternative metadata cannot authorize a legal move that is not mate', () => {
  const row = byId.get('3XeWL');
  assert.throws(() => terminalMoves({ rules: makeRules() }, row.fen, ['e6c7']), /does not deliver/);
  assert.throws(() => terminalMoves({ rules: makeRules() }, row.fen, ['a1a8']), /not legal/);
  assert.throws(() => terminalMoves({ rules: makeRules() }, row.fen, ['e6f8', 'e6f8']), /inventory/);
});
test('a no-mate question remains withheld and cancellation propagates', async () => {
  const fen = '8/8/8/8/8/4k3/8/4K3 w - - 0 1';
  const result = await screenMate({ rules: makeRules(), fen, exactMateMoves: 1,
    analyze: async () => { throw new Error('No engine for exact mate one'); } });
  assert.equal(result.status, 'no-mate'); assert.equal(result.policyEligible, false);
  assert.deepEqual(result.acceptedMoves, []);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(traceMate({ rules: makeRules(), fen: byId.get('3XeWL').fen,
    signal: controller.signal, analyze: async () => null }), { name: 'AbortError' });
});
