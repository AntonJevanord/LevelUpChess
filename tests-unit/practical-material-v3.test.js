'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { verifyPracticalMaterial, DEFAULTS } = require('../scripts/puzzles/practical/material-screen-v3');
const legacy = require('../scripts/puzzles/practical/material-screen');
const { makeRules, materialBalance } = require('../scripts/screen-puzzles');

let live = 0;
test.afterEach(() => assert.equal(live, 0, 'all owned graph boards must be disposed'));
const move = (to, san = 'Ra2') => ({ to, san });
function fixture(extra, { checkedRootCapture = false } = {}) {
  const graph = {
    root: { turn: 'w', balance: 0, moves: { a1a2: move('won', checkedRootCapture ? 'Rxa2+' : 'Rxa2'), a1a3: move('other') } },
    other: { turn: 'b', balance: 0, moves: { h8h7: move('restWhite') } },
    restWhite: { turn: 'w', balance: 900, moves: { g1h1: move('restBlack') } },
    restBlack: { turn: 'b', balance: 900, moves: { h7h6: move('restWhite') } },
    ...extra,
  };
  const rules = { createBoard(fen) {
    assert(graph[fen], `known graph node ${fen}`); let current = fen; const history = []; live++;
    return { fen: () => current, turn: () => graph[current].turn,
      isCheck: () => Boolean(graph[current].checked),
      outcome: () => graph[current].outcome || null,
      moves: () => Object.keys(graph[current].moves), san: uci => graph[current].moves[uci]?.san,
      push(uci) { const next = graph[current].moves[uci]?.to; if (!next) return false; history.push(current); current = next; return true; },
      undo() { assert(history.length); current = history.pop(); },
      dispose() { live--; } };
  } };
  const receipt = { complete: true, lines: [
    { multipv: 1, depth: 14, score: { type: 'cp', value: 1000 }, pv: ['a1a2', Object.keys(graph.won.moves)[0]] },
    { multipv: 2, depth: 14, score: { type: 'cp', value: 0 }, pv: ['a1a3'] },
  ] };
  const calls = [];
  return { rules, fen: 'root', materialBalance: (fen, color) => graph[fen].balance * (color === 'b' ? -1 : 1),
    analyze: async query => { calls.push(query); assert.equal(query.fen, 'root', 'a settled root cannot demand another unique move'); return receipt; }, calls };
}
function checkChain(extra = {}, options = {}) {
  return fixture({
    won: { turn: 'b', balance: 900, checked: options.checkedRootCapture, moves: { c1c2: move('evasion', 'Rc2+') } },
    evasion: { turn: 'w', balance: 900, checked: true, moves: { b1b2: move('extension', 'Rb2+') } },
    extension: { turn: 'b', balance: 900, checked: true, moves: { c2c3: move('restWhite', 'Rc3') } },
    ...extra,
  }, options);
}

test('the new policy has an explicit finite check-evasion extension budget', () => {
  assert.equal(DEFAULTS.checkEvasionPlies, 8);
  assert.equal(DEFAULTS.captureNodeLimit, 3000);
  assert.equal(DEFAULTS.capturePlies, 2);
});

test('checked horizons extend through every legal quiet evasion and settle without another search', async () => {
  const f = checkChain();
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1 });
  assert.equal(r.status, 'engine-supported'); assert.equal(r.gain, 900);
  assert.equal(f.calls.length, 1); assert.equal(r.solverMoves, 1);
  assert(r.totals.checkExtensions > 0); assert(r.totals.makeUndoMoves > 0);
  assert.equal(r.totals.checkExtensionLimitReached, false);
});

test('an exhausted check extension remains unresolved instead of pretending the material is safe', async () => {
  const f = checkChain();
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 3, checkEvasionPlies: 0 });
  assert.equal(r.status, 'unverified'); assert.equal(r.reason, 'material-settling-unresolved');
  assert.equal(r.settling.reason, 'check-evasion-extension-limit');
  assert.equal(r.totals.checkExtensionLimitReached, true); assert.equal(f.calls.length, 1);
});

test('a continuing check cycle ends at the finite extension bound', async () => {
  const f = checkChain({ extension: { turn: 'b', balance: 900, checked: true,
    moves: { c2c3: move('evasion', 'Rc3+') } } });
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1 });
  assert.equal(r.status, 'unverified'); assert.equal(r.settling.reason, 'check-evasion-extension-limit');
  assert.equal(r.totals.checkExtensions, DEFAULTS.checkEvasionPlies);
  assert(r.totals.captureVisits < 30); assert.equal(r.totals.captureBudgetReached, false);
});

test('an unresolved optional solver evasion cannot erase a known adequate evasion', async () => {
  const f = checkChain({
    evasion: { turn: 'w', balance: 900, checked: true, moves: {
      b1b2: move('extension', 'Rb2+'), b1c1: move('safeBlack', 'Kc1'),
    } },
    safeBlack: { turn: 'b', balance: 800, moves: { h7h6: move('restWhite') } },
  });
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1, checkEvasionPlies: 0 });
  assert.equal(r.status, 'engine-supported'); assert.equal(r.gain, 800);
  assert.equal(r.totals.checkExtensionLimitReached, true);
});

test('an unresolved defensive branch still withholds support even when another defense is harmless', async () => {
  const f = checkChain({ won: { turn: 'b', balance: 900, moves: {
    h8h7: move('restWhite'), c1c2: move('evasion', 'Rc2+'),
  } } });
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1, checkEvasionPlies: 0 });
  assert.equal(r.reason, 'material-settling-unresolved'); assert.equal(r.status, 'unverified');
});

test('a recapture that removes the gain is not supported', async () => {
  const f = fixture({
    won: { turn: 'b', balance: 900, moves: { h8h7: move('recaptured', 'Rxh7') } },
    recaptured: { turn: 'w', balance: 100, moves: { g1h1: move('restBlack') } },
  });
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1 });
  assert.equal(r.status, 'unverified');
  assert(r.trace.some(t => t.role === 'audit' && t.worstCaptureGain === 100));
});

test('quiet immediate mating and drawing defenses are detected before gain can be supported', async () => {
  for (const outcome of [{ reason: 'checkmate', result: '0-1' }, { reason: 'stalemate', result: '1/2-1/2' }]) {
    const f = fixture({
      won: { turn: 'b', balance: 900, moves: { h8h7: move('terminal', outcome.reason === 'checkmate' ? 'Qh7#' : 'Qh7') } },
      terminal: { turn: 'w', balance: 900, checked: outcome.reason === 'checkmate', moves: {}, outcome },
    });
    const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1 });
    assert.equal(r.status, 'unverified');
    assert.equal(r.reason, outcome.reason === 'checkmate' ? 'defender-immediate-mate' : 'defender-immediate-draw');
  }
});

test('solver-winning terminal branches are typed wins rather than audit unknowns', async () => {
  const f = checkChain({
    evasion: { turn: 'w', balance: 900, checked: true, moves: { b1b2: move('mateBlack', 'Rb2#') } },
    mateBlack: { turn: 'b', balance: 900, checked: true, moves: {}, outcome: { reason: 'checkmate', result: '1-0' } },
  });
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1 });
  assert.equal(r.status, 'engine-supported'); assert.equal(r.gain, 900);
  assert(r.totals.terminalSolverWins > 0);
  assert.equal(r.totals.terminalDefenderWins, 0);
});

test('a forced solver mate is routed to mate analysis rather than exported as a material valuation', async () => {
  const f = checkChain({
    evasion: { turn: 'w', balance: 900, checked: true, moves: { b1b2: move('mateBlack', 'Rb2#') } },
    mateBlack: { turn: 'b', balance: 900, checked: true, moves: {}, outcome: { reason: 'checkmate', result: '1-0' } },
  }, { checkedRootCapture: true });
  const r = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1 });
  assert.equal(r.status, 'route-to-mate'); assert.equal(r.routing, 'mate-analysis');
  assert.equal(r.reason, 'audit-solver-winning-continuation');
  assert.equal(r.settling.kind, 'solver-win'); assert.equal(r.gain, undefined);
});

test('capture visits remain bounded and invalid extensions or aborted work cannot produce support', async () => {
  const f = checkChain();
  const capped = await verifyPracticalMaterial({ ...f, maxSolverMoves: 1, captureNodeLimit: 1 });
  assert.equal(capped.status, 'unverified'); assert.equal(capped.totals.captureBudgetReached, true);
  assert.equal(capped.settling.reason, 'capture-visit-limit');
  for (const checkEvasionPlies of [-1, 33, 1.5]) await assert.rejects(
    verifyPracticalMaterial({ ...checkChain(), checkEvasionPlies }), /Invalid practical material/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(verifyPracticalMaterial({ ...checkChain(), signal: controller.signal }), { name: 'AbortError' });
});

test('an obvious capture still needs a clear engine move at the root', async () => {
  const f = checkChain();
  const r = await verifyPracticalMaterial({ ...f, analyze: async () => ({ complete: true, lines: [
    { multipv: 1, depth: 14, score: { type: 'cp', value: 100 }, pv: ['a1a2'] },
    { multipv: 2, depth: 14, score: { type: 'cp', value: 0 }, pv: ['a1a3'] },
  ] }) });
  assert.equal(r.status, 'rejected'); assert.equal(r.reason, 'no-clear-engine-move');
  assert.equal(r.step, 1); assert.equal(r.firstMove, null); assert.equal(r.totals.captureVisits, 0);
});

test('KzHRQ stops after its queen capture using one archived engine receipt', async () => {
  const file = path.resolve(__dirname, '../experiments/puzzles/results/practical-preflight-001.material-results.jsonl.gz');
  const rows = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').trim().split('\n').map(JSON.parse);
  const original = rows.find(r => r.id === 'KzHRQ'); assert(original);
  let calls = 0;
  const input = { rules: makeRules(), materialBalance, fen: original.fen, solverColor: original.solverColor,
    maxSolverMoves: 1, analyze: async query => {
      calls++; assert.equal(calls, 1, 'no second search is needed after the queen capture');
      assert.equal(query.fen, original.searches[0].query.fen);
      return original.searches[0].receipt;
    } };
  const result = await verifyPracticalMaterial(input);
  assert.equal(result.status, 'engine-supported'); assert.equal(result.firstMove, 'a7c5');
  assert.equal(result.solverColor, 'b'); assert.equal(result.solverMoves, 1); assert.equal(calls, 1);
  assert(result.gain >= 800); assert.equal(result.totals.captureBudgetReached, false);
  const prior = await legacy.verifyPracticalMaterial({ ...input, analyze: async () => original.searches[0].receipt });
  assert.equal(prior.status, 'unverified');
  assert(prior.trace.some(t => t.role === 'audit' && t.worstCaptureGain === null));
});
