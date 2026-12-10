#!/usr/bin/env node
'use strict';

// Diagnostic instrumentation of trusted source in memory only. Never changes
// the frozen verifier file, search ordering, bounds or acceptance decisions.
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const assert = require('node:assert/strict');
const controls = require('./verify-material-controls');
const evidence = require('./review-material-controls-node-only-001');
const data = require('../src/puzzle-data');
const { tacticalMoves } = require('./puzzles/material-proof');
const { sha } = require('./puzzles/material-controls-run');
const ROOT = path.resolve(__dirname, '..'), SOURCE = 'scripts/puzzles/material-bound-probe.js';
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/material-settling-trace-001');
const plain = value => JSON.parse(JSON.stringify(value));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');

function instrument(original) {
  let source = original;
  function swap(before, after) { assert.equal(source.split(before).length - 1, 1, 'instrumentation target changed'); source = source.replace(before, after); }
  swap('const cache = new Map(), hints = new Map();', 'const cache = new Map(), hints = new Map(), trail = [], events = [];\n  const trace = (reason, board, remaining, extra = {}) => { if(events.length<2000) events.push({reason,fen:board.fen(),remaining,trail:[...trail],...extra}); return unknown(); };');
  swap('const receipt = fields => ({ ...fields, method: METHOD, nodes,', 'const receipt = fields => ({ ...fields, traceEvents:events, method: METHOD, nodes,');
  swap('return await callback(child, [...keys, positionKey(child)]);', 'trail.push(move); try { return await callback(child, [...keys, positionKey(child)]); } finally { trail.pop(); }');
  swap('if (!remaining) return unknown();', "if (!remaining) return trace('settle-defender-horizon',board,remaining,{currentGain,checked,available});");
  swap("return unresolved ? unknown() : yes({ ...base, kind: 'defenses', replies });", "return unresolved ? trace('settle-defender-propagate',board,remaining,{currentGain,checked,available}) : yes({ ...base, kind: 'defenses', replies });");
  swap('const result = await settle(probe, [...keys, positionKey(probe)], remaining);', "trail.push('@pass'); let result; try { result = await settle(probe, [...keys, positionKey(probe)], remaining); } finally { trail.pop(); }");
  swap('return unknown();\n      } finally { probe?.dispose(); }', "return trace('static-probe-invalid',board,remaining,{currentGain,checked,available,error:error.message});\n      } finally { probe?.dispose(); }");
  swap('if (!remaining) return checked || available.length ? unknown() : no();', "if (!remaining) return checked || available.length ? trace('settle-solver-horizon',board,remaining,{currentGain,checked,available}) : no();");
  swap('return unresolved || !checked && currentGain >= minimumGain ? unknown() : no();', "return unresolved || !checked && currentGain >= minimumGain ? trace('settle-solver-recovery-unresolved',board,remaining,{currentGain,checked,available,unresolved}) : no();");
  swap('return uncertain ? unknown() : ambiguous ? { win: true, ambiguous: true } : yes({ move, replies });', "return uncertain ? trace('core-defender-propagate',defender,remaining,{move}) : ambiguous ? { win: true, ambiguous: true } : yes({ move, replies });");
  swap('if (unresolved) return unknown();', "if (unresolved) return trace('core-solver-propagate',board,remaining,{atRoot});");
  return source;
}
async function load() {
  const loaded = await controls.load(), input = evidence.inputs(), c = loaded.cases.find(row => row.id === 'authored-04');
  const screen = input.screens.find(row => row.caseId === c.id), proof = input.proofs.find(row => row.caseId === c.id && row.mode === 'restricted');
  const source = lf(fs.readFileSync(path.join(ROOT, SOURCE))), altered = instrument(source);
  assert.equal(input.owner.identity.implementations.find(row => row.file === SOURCE).sha256LF, sha(source));
  assert.equal(proof.result.status, 'unproven'); assert.equal(proof.result.reason, 'unresolved-settling-or-core-branch'); assert.equal(proof.result.nodes, 601);
  assert.equal(input.owner.settings.proofMs, 0); assert.equal(input.owner.settings.proofNodes, 10000);
  return { loaded, input, c, screen, proof, altered, identity: { sourceSha256LF: sha(source), instrumentedSha256LF: sha(altered),
    tracerSha256LF: sha(lf(fs.readFileSync(__filename))), ownerHash: input.owner.hash, screenHash: screen.hash, proofHash: proof.hash, profileHash: loaded.profile.hash } };
}
function boardAt(c, rules, moves) {
  const board = rules.createBoard(c.initialFen); try { for (const move of [...c.initialMoves, ...moves]) assert(board.push(move)); return board; }
  catch (error) { board.dispose(); throw error; }
}
function quietWitness({ loaded, c }) {
  const pathMoves = ['b7f7', 'c4d4', 'f7a2', 'a6b4'], board = boardAt(c, loaded.rules, []), pathSan = [];
  const baseline = data.materialBalance(c.fen, c.solverColor, loaded.profile), gain = b => data.materialBalance(b.fen(), c.solverColor, loaded.profile) - baseline;
  try {
    for (const move of pathMoves) { pathSan.push(board.san(move)); assert(board.push(move)); }
    const before = { fen: board.fen(), gain: gain(board), isCheck: board.isCheck(), legalMoveCount: board.moves().length, tacticalMoves: tacticalMoves(board) };
    const probe = loaded.rules.createBoard(data.passProbeFen(board.fen())); let staticThreat;
    try { const move = 'b4a2', san = probe.san(move); assert(probe.push(move)); staticThreat = { hypotheticalTurnPass: true, move, san, fen: probe.fen(), gain: gain(probe) }; }
    finally { probe.dispose(); }
    const move = 'a2f2', san = board.san(move); assert(board.push(move));
    const after = { fen: board.fen(), gain: gain(board), isCheck: board.isCheck() }, responses = [];
    for (const reply of board.moves().sort()) {
      const child = loaded.rules.createBoard(board.fen()); let pass;
      try { const replySan = child.san(reply); assert(child.push(reply)); assert.equal(child.isCheck(), false);
        pass = loaded.rules.createBoard(data.passProbeFen(child.fen()));
        responses.push({ move: reply, san: replySan, fen: child.fen(), gain: gain(child), staticTacticalMoves: tacticalMoves(pass) });
      } finally { pass?.dispose(); child.dispose(); }
    }
    assert.equal(before.gain, 500); assert.equal(before.isCheck, false); assert.equal(before.legalMoveCount, 26); assert.deepEqual(before.tacticalMoves, []);
    assert.equal(staticThreat.gain, -400); assert.equal(after.gain, 500); assert.equal(after.isCheck, true); assert.equal(responses.length, 6);
    for (const reply of responses) { assert.equal(reply.gain, 500); assert.deepEqual(reply.staticTacticalMoves, []); }
    return { path: pathMoves, pathSan, before, staticThreat, quietMove: { move, san, after }, responses,
      scope: 'Local legal non-capturing-recovery witness after one defensive branch. Not a full-root material strategy certificate or puzzle acceptance.' };
  } finally { board.dispose(); }
}
async function verify(result, loaded) {
  const { hash, ...body } = result; assert.equal(hash, sha(body)); assert.equal(result.format, 'levelup-material-settling-trace-v1');
  assert.deepEqual(result.identity, loaded.identity);
  assert.deepEqual(plain({ ...result.traceProof, elapsedMs: 0, traceEvents: undefined }), plain({ ...loaded.proof.result, elapsedMs: 0 }));
  assert.equal(result.traceProof.traceEvents.length, 14);
  for (const event of result.traceProof.traceEvents) {
    assert(!event.trail.includes('@pass'), 'this retained trace has only real move paths');
    const board = boardAt(loaded.c, loaded.loaded.rules, event.trail);
    try { assert.equal(board.fen(), event.fen); if (event.currentGain !== undefined) assert.equal(data.materialBalance(board.fen(), loaded.c.solverColor, loaded.loaded.profile) - data.materialBalance(loaded.c.fen, loaded.c.solverColor, loaded.loaded.profile), event.currentGain); }
    finally { board.dispose(); }
  }
  assert.deepEqual(result.witness, quietWitness(loaded));
  const first = result.traceProof.traceEvents[0]; assert.equal(first.reason, 'settle-solver-recovery-unresolved');
  assert.deepEqual(first.trail, result.witness.path); assert.equal(first.remaining, 4); assert.equal(first.unresolved, false); assert.deepEqual(first.available, []);
  return result;
}
function render(result) {
  return `# Material settling trace\n\nThe restricted Qf7+ question reproduces the saved unresolved result at 601 visits: six core queries, 228 settling queries and 367 edge visits. Instrumentation only logs trusted in-memory source; the frozen verifier is unchanged. This is not a new uniqueness proof.\n\nThe first unresolved branch is **Qf7+ Kd4 Qxa2 Fb4**. White has gained five declared material points and is not in check. Four settling plies remain, but there are no capture/promotion moves among White's 26 legal moves. The static turn-pass audit lets Black play Fxa2 and changes the gain to −4. With no permitted tactical recovery, the verifier deliberately returns unknown. It has not exhausted its settling depth.\n\n**Qf2+** is a legal non-capturing recovery in that exact branch; it gives check. All six legal king replies preserve the five-point gain; each resulting static opponent-turn audit has no captures or promotions. This witness explains why the captures-only recovery policy is inconclusive here. It does not certify the whole puzzle or every defense to Qf7+.\n\nSource, instrumented-source, tracer and archived-question hashes are retained in JSON, along with fourteen unknown-propagation events and every local witness response. The original result's non-timing fields and all work metrics match exactly. Logging-run elapsed time is not a performance comparison.\n\nUse node scripts/trace-material-settling-001.js --check to replay the retained legal paths and non-capturing witness without another proof search. --run creates the diagnostic once and refuses to overwrite it.\n`;
}
async function main(args = process.argv.slice(2)) {
  assert(args.length === 1 && ['--run', '--check'].includes(args[0])); const loaded = await load(); let result;
  if (args[0] === '--check') result = JSON.parse(fs.readFileSync(PREFIX + '.json'));
  else {
    assert(!fs.existsSync(PREFIX + '.json') && !fs.existsSync(PREFIX + '.md'), 'keep existing trace evidence');
    const original = path.join(ROOT, SOURCE), privateModule = new Module(original); privateModule.filename = original; privateModule.paths = Module._nodeModulePaths(path.dirname(original)); privateModule._compile(loaded.altered, original);
    const c = loaded.c, settings = loaded.input.owner.settings;
    const proof = await privateModule.exports.proveMaterialBound({ rules: loaded.loaded.rules, profile: loaded.loaded.profile, initialFen: c.initialFen, initialMoves: c.initialMoves, fen: c.fen, solverColor: c.solverColor,
      moves: c.expectedMoves, rootMoves: [loaded.proof.rootMove], preferredMoves: [loaded.proof.rootMove], pv: loaded.screen.receipt.search.lines[0].pv,
      minimumGain: settings.minimumGain, settlePlies: settings.settlePlies, nodeLimit: settings.proofNodes, timeLimitMs: 0 });
    const body = { schemaVersion: 1, format: 'levelup-material-settling-trace-v1', reviewedOn: '2026-12-10', identity: loaded.identity,
      scope: 'Logging-only restricted-root diagnostic and local non-capturing-recovery witness. No puzzle acceptance, full-root uniqueness or verifier-policy change.', traceProof: proof, witness: quietWitness(loaded) };
    result = { ...body, hash: sha(body) };
  }
  await verify(result, loaded);
  if (args[0] === '--run') { fs.writeFileSync(PREFIX + '.json', JSON.stringify(result, null, 2) + '\n'); fs.writeFileSync(PREFIX + '.md', render(result)); }
  else assert.equal(lf(fs.readFileSync(PREFIX + '.md')), render(result));
  console.log('Replayed restricted settling trace and local non-capturing recovery; no full-root puzzle certified.'); return result;
}
if (require.main === module) main().catch(error => { console.error('Material settling trace:', error.message); process.exitCode = 1; });
module.exports = { PREFIX, instrument, load, quietWitness, verify, render, main };
