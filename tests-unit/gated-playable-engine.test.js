'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const { getPlayableProfiles } = require('../scripts/playable-profile');
const { createPosition, engineRequest, validateProfileIdentity } = require('../scripts/engine');
const profiles = getPlayableProfiles().filter(profile => profile.roles.seirawanGating);
const identity = profile => ({ variant: profile.variant, profileHash: profile.hash, registryHash: profile.registryHash });
const executable = process.env.FAIRY_STOCKFISH_PATH || path.resolve(__dirname, '../node_modules/.cache/levelup-native-values/stockfish');

test('gated engine requests reject missing, stale or unknown profile identities before launching', () => {
  assert.equal(profiles.length, 4);
  for (const profile of profiles) {
    assert.doesNotThrow(() => validateProfileIdentity(profile.variant, identity(profile)));
    assert.throws(() => validateProfileIdentity(profile.variant, { ...identity(profile), profileHash: '0'.repeat(64) }), /rules changed/);
    assert.throws(() => validateProfileIdentity(profile.variant), /rules changed/);
  }
  assert.throws(() => validateProfileIdentity('levelup-gated-' + '0'.repeat(20)), /rules changed/);
});

test('native engine can return a required gate suffix and the bridge plays that exact legal UCI', { timeout: 30000 }, async t => {
  if (!fs.existsSync(executable)) { t.skip('Set FAIRY_STOCKFISH_PATH for the native gated bridge check.'); return; }
  const old = process.env.FAIRY_STOCKFISH_PATH; process.env.FAIRY_STOCKFISH_PATH = executable;
  t.after(() => { if (old === undefined) delete process.env.FAIRY_STOCKFISH_PATH; else process.env.FAIRY_STOCKFISH_PATH = old; });
  const profile = profiles.find(row => row.libraryId === 'v19-gated-launch');
  const letter = profile.registry.allocations.find(row => row.id === 'king.grant-six-directional-slider@1').letter;
  const fen = `4k3/8/8/8/8/8/8/1N2K3[${letter.toUpperCase()}] w B - 0 1`;
  const board = await createPosition(fen, profile.variant, identity(profile));
  try {
    const legal = board.moves({ verbose: true });
    const selected = legal.find(move => move.gate === letter && move.from === 'b1');
    assert.ok(selected);
    // Restrict this native integration search to a known legal gate. The test
    // exercises the full bridge protocol without depending on engine choice.
    const spawn = childProcess.spawn;
    t.mock.method(childProcess, 'spawn', (...args) => {
      const child = spawn(...args), write = child.stdin.write.bind(child.stdin);
      child.stdin.write = (data, ...rest) => write(String(data).replace(/^(go movetime \d+)\n$/, `$1 searchmoves ${selected.uci}\n`), ...rest);
      return child;
    });
    const modulePath = require.resolve('../scripts/engine'), previous = require.cache[modulePath];
    delete require.cache[modulePath];
    t.after(() => { require.cache[modulePath] = previous; });
    const nativeBridge = require('../scripts/engine');
    const result = await nativeBridge.engineRequest({ ...identity(profile), fen, difficulty: 'easy' });
    assert.ok(legal.some(move => move.uci === result.move));
    const played = board.move({ uci: result.move });
    assert.equal(played.gate, letter); assert.equal(board.get('e1').type, 'k');
    assert.equal(board.get('b1').type, letter); assert.equal(board.pockets().w.length, 0);
    assert.equal(board.isCheck(), false);
  } finally { board.dispose(); }
});
