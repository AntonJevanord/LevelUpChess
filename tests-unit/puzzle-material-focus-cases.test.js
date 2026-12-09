'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const helper = require('../scripts/puzzles/material-focus-cases');
const { FORMAT: SCREEN_FORMAT, itemDescriptor } = require('../scripts/puzzles/goal-screen-engine');
const { selectCoherentDepth, exactCentipawnGap } = require('../scripts/puzzles/multipv-uci');
const { nativeParity } = require('../scripts/puzzles/native-parity');
const audit = require('../scripts/review-goal-screen-001');
const routed = require('../scripts/puzzles/goal-screen-run');
const uci = row => row.from + row.to + (row.promotion || '');
const request = move => ({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });
let alive = 0;
const rules = { createBoard(fen) {
  alive++; const board = new Chess(fen);
  return { fen: () => board.fen(), turn: () => board.turn(), isCheck: () => board.isCheck(),
    moves: () => board.moves({ verbose: true }).map(uci),
    push(move) { if (!this.moves().includes(move)) return false; board.move(request(move)); return true; },
    san(move) { const row = board.moves({ verbose: true }).find(row => uci(row) === move); if (!row) throw new Error('Illegal test move'); return row.san; },
    outcome: () => board.isGameOver() ? { reason: board.isCheckmate() ? 'checkmate' : 'draw' } : null,
    dispose() { alive--; } };
} };
test.afterEach(() => assert.equal(alive, 0));
function focus(fen = '7k/q7/8/8/8/8/1P6/R6K w - - 0 1', moves = ['a1a7','a1a6']) {
  const profile = { variant: 'chess', hash: 'test-chess', registry: { allocations: [], definitions: [] } };
  const item = { id: 'case', profile, rules, fen, solverColor: fen.split(' ')[1], initialMoves: [],
    position: { initialFen: fen, gameId: 'test-game' } };
  const board = rules.createBoard(fen); let alternatives;
  try { alternatives = moves.map((move, index) => ({ rank: index + 1, move, san: board.san(move) })); }
  finally { board.dispose(); }
  const value = { id: item.id, gameId: item.position.gameId, item,
    root: { fen, initialFen: fen, initialMoves: [], solverColor: item.solverColor, variant: 'chess', profileHash: profile.hash }, alternatives };
  value.childItems = alternatives.map(row => helper.childForMove(value,row.move,row.rank)); return value;
}
function receipt(child, pv, score = { type: 'cp', value: -900 }) {
  const board = child.rules.createBoard(child.fen); let legal;
  try { legal = board.moves(); } finally { board.dispose(); }
  const expected = Math.min(2,legal.length), other = legal.find(move => move !== pv[0]);
  const rawLines = [`info depth 12 multipv 1 score ${score.type} ${score.value}${score.bound ? ' '+score.bound : ''} nodes 160010 time 2 pv ${pv.join(' ')}`,
    ...(expected === 2 ? [`info depth 12 multipv 2 score cp -1000 nodes 160010 time 2 pv ${other}`] : [])];
  const parsed = selectCoherentDepth(rawLines,expected,pv[0]);
  const descriptor = itemDescriptor(child);
  return { format: SCREEN_FORMAT, engineSha256: 'a'.repeat(64), settings: { nodes:160000,multipv:2,skill:20,threads:1,hashMb:32,timeoutMs:60000 },
    position: descriptor.position, cache: { hit:false,key:descriptor.cacheKey },
    nativeParity: nativeParity({ nativeMoves:legal,archivedMoves:legal,fen:child.fen,profileHash:child.profile.hash }),
    search: { requestedMultiPV:2,expectedVariations:expected,nodeBudget:160000,bestmove:pv[0],elapsedMs:2,
      ...parsed,gap:exactCentipawnGap(parsed),rawLines } };
}

test('the two archived cases retain exact histories, original alternatives and defender-to-move children', async () => {
  const loaded = await helper.loadFocusCases();
  assert.equal(loaded.format,helper.FORMAT); assert.equal(loaded.cases.length,2);
  assert.deepEqual(loaded.cases.map(row => row.alternatives.map(row => row.san)), [['Bxf6','Fxf6+'],['Fb5+','Qxg6']]);
  for (const value of loaded.cases) for (const child of value.childItems) {
    assert.equal(child.initialMoves.length,value.root.initialMoves.length + 1);
    assert.deepEqual(child.initialMoves.slice(0,-1),value.root.initialMoves);
    assert.equal(child.position.initialFen,value.root.initialFen);
    assert.notEqual(child.solverColor,value.root.solverColor); assert(child.screenEligible);
  }
  assert.equal(loaded.source.files.length,7);
});

test('rehashed archived changes are rejected rather than silently replacing a focused root', async () => {
  const evidence = audit.inputs(), selected = evidence.screens.find(row => row.id.startsWith(helper.PREFIXES[0]));
  selected.receipt.position.initialMoves[0] = 'a1a8';
  const {hash,...body} = selected; selected.hash = routed.sha(body);
  await assert.rejects(helper.loadFocusCases({evidence}));
});

test('separate child analysis keeps score perspective explicit and follows the original root material count', () => {
  const value = focus(), child = value.childItems[0];
  const summary = helper.summarizeContinuation(value,'a1a7',receipt(child,['h8g8','a7a6','g8f8']),{maxMoves:1,minimumGain:200});
  assert.equal(summary.status,'screened'); assert.equal(summary.qualifies,true);
  assert.equal(summary.material.settledPvGain,900); assert.deepEqual(summary.defenderScore,{type:'cp',value:-900});
  assert.equal(summary.defenderColor,'b'); assert.equal(summary.solverColor,'w');
  assert.deepEqual(summary.pv,['a1a7','h8g8','a7a6','g8f8']);
});

test('short, bounded and terminal continuations remain unknown, not evidence that an alternative fails', () => {
  const value = focus(), child = value.childItems[0], settings = {maxMoves:1,minimumGain:200};
  const short = helper.summarizeContinuation(value,'a1a7',receipt(child,['h8g8']),settings);
  assert.equal(short.status,'unknown'); assert.equal(short.qualifies,null);
  const bound = helper.summarizeContinuation(value,'a1a7',receipt(child,['h8g8','a7a6','g8f8'],{type:'cp',value:-900,bound:'upperbound'}),settings);
  assert.equal(bound.status,'unknown');assert.equal(bound.qualifies,null);
  const mate = focus('7k/8/5KQ1/8/8/8/8/8 w - - 0 1',['g6g7','g6g5']);
  assert.equal(mate.childItems[0].screenEligible,false);
  const terminal = helper.summarizeContinuation(mate,'g6g7',null,settings);
  assert.equal(terminal.status,'unknown');assert.equal(terminal.reason,'fixed-move-is-terminal');
});

test('child receipts cannot be rebound to another root, history or move', () => {
  const value = focus(), child = value.childItems[0], saved = receipt(child,['h8g8','a7a6','g8f8']);
  saved.position.initialMoves = [];
  assert.throws(() => helper.summarizeContinuation(value,'a1a7',saved,{maxMoves:1}));
  assert.throws(() => helper.summarizeContinuation(value,'a1a8',saved,{maxMoves:1}));
});

test('two good lines are only likely ambiguous; an incomplete alternative blocks a uniqueness inference', () => {
  const positive = {caseId:'x',move:'a1a7',status:'screened',qualifies:true};
  const other = {...positive,move:'c7a7'};
  assert.equal(helper.compareContinuations([positive,other]).status,'likely-ambiguous');
  assert.equal(helper.compareContinuations([positive,{...other,status:'unknown',qualifies:null}]).status,'unknown');
  const single = helper.compareContinuations([positive,{...other,qualifies:false}]);
  assert.equal(single.status,'single-promising-continuation');assert.equal(single.proofRequired,true);
  assert.throws(() => helper.compareContinuations([positive,positive]));
});
