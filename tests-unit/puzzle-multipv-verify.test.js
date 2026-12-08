'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const command = require('../scripts/puzzle-multipv-verify');
const verifier = require('../scripts/puzzles/multipv-verify');

test('verification CLI bounds proof settings and preserves resume settings', async () => {
  assert.equal(command.parseArgs(['--probe','p','--out','o']).settings.proofNodes, 25000);
  const parsed = command.parseArgs(['--probe', 'probe', '--out', 'verified', '--proof-ms', '0', '--goals', 'rescue,mate', '--proof-nodes', '10000']);
  assert.equal(parsed.settings.proofMs, 0); assert.equal(parsed.settings.proofNodes, 10000);
  assert.deepEqual(parsed.settings.goals, ['rescue', 'mate']);
  for (const args of [[], ['--probe','p','--out','o','--resume','r'], ['--probe','p','--resume','r','--max-moves','2'],
    ['--probe','p','--out','o','--proof-nodes','0'], ['--probe','p','--out','o','--goals','mate,mate'],
    ['--probe','p','--check','--stop-after','1']]) assert.throws(() => command.parseArgs(args));
  let received;
  await command.main(['--probe', 'p', '--check'], { verifyProbe: options => { received = options; }, log() {} });
  assert.equal(received.check, true); assert.equal(received.resume, false);
});

test('ranked alternatives preserve their source rank, move and opponent root', () => {
  const position = { initialMoves: ['e2e4'] }, make = rank => ({ rank, move: 'b' + rank + 'c' + rank,
    fenAfterMove: 'root-' + rank, opponentToMove: 'w' });
  const selected = verifier.nominations({ positions: [{ position, results: [{ hash: 'row', nominations: [make(2), make(5)] }] }] });
  assert.deepEqual(selected.map(item => item.rank), [2,5]);
  assert.deepEqual(selected[1].initialMoves, ['e2e4','b5c5']); assert.equal(selected[1].fen, 'root-5');
  assert.notEqual(selected[0].id, selected[1].id);
});

test('post-alternative roots with no variant pieces are skipped before any proof', async () => {
  const item = { id: 'candidate', position: { id: 'p', initialFen: 'unused' }, row: { nomination: {}, search: { lines: [] } },
    profile: { registry: { allocations: [{ letter: 'f' }] } }, initialMoves: [],
    fen: '4k3/8/8/8/8/8/8/4K2R w - - 0 1', solverColor: 'w' };
  const fail = () => { throw new Error('Proof must not run'); };
  const result = await verifier.processNomination(item, verifier.DEFAULTS, { mateProof: fail, materialProof: fail });
  assert.equal(result.skipped, 'no-variant-pieces-remain'); assert.deepEqual(result.proofs, []);
});

test('mixed export caps defensive share, retains separate review bank, and collapses duplicate saves', () => {
  const puzzle = (id, type, fen = id, move = 'a1a2') => ({ id, variant: 'chess', fen, goal: { type }, solution: { move } });
  const bank = [puzzle('a','mate'), puzzle('b','material'), puzzle('c','mate'), puzzle('d','material'),
    puzzle('r','rescue'), puzzle('duplicate','rescue','r'), puzzle('s','rescue')];
  const result = verifier.choosePacks(bank, {}, 20);
  assert.equal(result.mixed.puzzles.length, 5); assert.equal(result.mixedDefenseCount, 1);
  assert.equal(result.defensive.puzzles.length, 2);
  assert.equal(verifier.choosePacks(bank.slice(4), {}, 20).mixed.puzzles.length, 0);
  assert.equal(verifier.choosePacks(bank, {}, 0).mixedDefenseCount, 0);
});

test('completed proof rows bind ownership and nominee identity; interrupted tail is retained', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-verify-journal-'));
  try {
    const owner = { hash: 'owner', identity: { nominations: ['candidate'] } };
    const body = { id: 'candidate', ownerHash: owner.hash, puzzles: [], proofs: [] }, row = { ...body, hash: verifier.sha(body) };
    fs.writeFileSync(path.join(out, 'attempts.jsonl'), JSON.stringify(row) + '\n{"interrupted":');
    assert.throws(() => verifier.readJournal(out, owner, false));
    assert.deepEqual(verifier.readJournal(out, owner, true), [row]);
    assert(fs.readdirSync(out).some(name => /^interrupted-tail\./.test(name)));
    fs.writeFileSync(path.join(out, 'attempts.jsonl'), JSON.stringify({ ...row, puzzles: ['invented'] }) + '\n');
    assert.throws(() => verifier.readJournal(out, owner, false));
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('source probe input rejects running probes and catches mutation without writing source', () => {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-probe-read-'));
  try {
    fs.writeFileSync(path.join(source, 'probe.json'), '{}'); fs.writeFileSync(path.join(source, 'report.json'), '{}');
    const loaded = verifier.loadProbe(source);
    fs.writeFileSync(path.join(source, '.multipv-probe.lock'), 'active');
    assert.throws(() => loaded.verify(), /Stop/);
    fs.unlinkSync(path.join(source, '.multipv-probe.lock'));
    fs.writeFileSync(path.join(source, 'report.json'), '{"changed":true}');
    assert.throws(() => loaded.verify(), /changed/);
  } finally { fs.rmSync(source, { recursive: true, force: true }); }
});
