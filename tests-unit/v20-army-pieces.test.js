'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createStatistics } = require('../scripts/balance/v20-army-stats');
const { analyzePieces, renderPiecesMarkdown, renderPiecesCSV, renderPartnersCSV } = require('../scripts/balance/v20-army-pieces');
const purchase = id => ({ id, label: 'Piece ' + id, family: 'pawn', level: id.charCodeAt(0) - 64 });
const plan = {
  armies: [['A', 'B', 'C'], ['A', 'D', 'E'], ['F', 'B', 'E'], ['F', 'D', 'C']].map((ids, index) => ({
    index, key: String(index), label: ids.join(' + '), purchases: ids.map(purchase),
  })),
  pairs: [], openings: Array.from({ length: 64 }, () => ({})), settings: { nodes: 40000 },
};
for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) plan.pairs.push({ index: plan.pairs.length, a, b });
function fixture() {
  const state = createStatistics(plan);
  // Army 0 beats army 1 and army 2 in both physical colors.
  for (const pairIndex of [0, 1]) for (const aColor of ['w', 'b']) state.apply({
    pairIndex, caseIndex: 0, aColor, attempt: 1, status: 'completed', result: aColor === 'w' ? '1-0' : '0-1',
  });
  return state.report();
}

test('piece team scores count each army once and separate shared purchases from opposing absence', () => {
  const analysis = analyzePieces(fixture(), plan, { minPartnerPairs: 2 });
  assert.equal(analysis.scoredGames, 4);
  const a = analysis.pieces.find(row => row.id === 'A');
  assert.deepEqual([a.included.wins, a.included.draws, a.included.losses], [4, 0, 2]);
  assert.equal(a.included.games, 6); assert.equal(a.included.score, 2 / 3);
  assert.equal(a.included.whiteScore, 2 / 3); assert.equal(a.included.blackScore, 2 / 3);
  assert.equal(a.included.armyRecipes, 2); assert.equal(a.included.opponentRecipes, 3);
  assert.equal(a.withoutOpponentCopy.games, 2); assert.equal(a.withoutOpponentCopy.score, 1);
  const unused = analysis.pieces.find(row => row.id === 'F');
  assert.equal(unused.included.games, 2); assert.equal(unused.included.score, 0);
});

test('partner rankings require coverage, preserve third-piece context and do not conflate shared pairs', () => {
  const analysis = analyzePieces(fixture(), plan, { minPartnerPairs: 2, topPartners: 1 });
  const a = analysis.pieces.find(row => row.id === 'A');
  assert.equal(a.bestPartners.length, 1); assert.equal(a.bestPartners[0].partner.id, 'B');
  assert.equal(a.bestPartners[0].included.completePairs, 2);
  assert.equal(a.bestPartners[0].included.armyRecipes, 1);
  assert.equal(a.bestPartners[0].included.opponentRecipes, 2);
  const insufficient = analysis.partners.find(row => row.ids.includes('A') && row.ids.includes('D'));
  assert.equal(insufficient.eligible, false);
  assert.equal(analyzePieces(fixture(), plan, { minPartnerPairs: 10 }).pieces.every(row => !row.bestPartners.length), true);
  const markdown = renderPiecesMarkdown(analysis);
  assert.match(markdown, /not isolated piece strengths/); assert.match(markdown, /at least 2 complete color pairs/);
  assert.match(markdown, /Piece A \| Piece B \| 100\.00%/);
  assert.match(renderPiecesCSV(analysis), /withoutOpponentCopyScore/);
  assert.match(renderPartnersCSV(analysis), /"Piece A","Piece B","4","4","0","0","1","true"/);
});

test('piece analysis rejects changed identity, totals, colors, settings bounds and matchup dimensions', () => {
  const original = fixture();
  for (const mutate of [
    value => { value.matchups[0].wins++; },
    value => { value.matchups[0].a = 3; },
    value => { value.matchups[0].blackScore = 0; },
    value => { value.armies[0].wins--; },
    value => { value.scoredGames++; },
    value => { value.matchups.pop(); },
  ]) {
    const changed = structuredClone(original); mutate(changed);
    assert.throws(() => analyzePieces(changed, plan));
  }
  assert.throws(() => analyzePieces(original, plan, { minPartnerPairs: 0 }));
  const conflicting = structuredClone(plan); conflicting.armies[1].purchases[0].label = 'Changed';
  assert.throws(() => analyzePieces(original, conflicting), /Conflicting/);
});

test('shared partner pairs receive complementary outcomes rather than manufactured independent wins', () => {
  const shared = structuredClone(plan);
  shared.armies[1].purchases = ['A', 'B', 'E'].map(purchase);
  const analysis = analyzePieces(fixture(), shared, { minPartnerPairs: 1 });
  const pair = analysis.partners.find(row => row.ids.join('') === 'AB');
  assert.equal(pair.included.games, 6); assert.equal(pair.included.score, 2 / 3);
  assert.equal(pair.withoutOpponentPair.games, 2); assert.equal(pair.withoutOpponentPair.score, 1);
  const threshold = analyzePieces(fixture(), shared, { minPartnerPairs: 2 });
  assert.equal(threshold.partners.find(row => row.ids.join('') === 'AB').eligible, false,
    'a shared pair appearing on both sides does not manufacture independent coverage');
});
