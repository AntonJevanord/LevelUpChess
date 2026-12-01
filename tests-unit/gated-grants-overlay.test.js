'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { ensureGatedOverlay, FILES } = require('../scripts/balance/gated-grants-overlay');
const { openResearchOverlay } = require('../scripts/balance/research-overlay');
const { OVERLAY } = require('../scripts/gated-grants');
const ROOT = path.resolve(__dirname, '..');
const sha = value => createHash('sha256').update(value).digest('hex');

test('external gated snapshots own exact private JS/WASM and load rules without project-parent dependency resolution', { timeout: 120000 }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-gated-portable-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = ensureGatedOverlay({ ...OVERLAY, root: ROOT, cacheDirectory: root });
  const reopened = ensureGatedOverlay({ ...OVERLAY, root: ROOT, cacheDirectory: root });
  assert.equal(reopened.directory, first.directory);
  assert.equal(first.manifest.privateRules.version, '0.7.10');
  for (const file of FILES.filter(file => /ffish\.(js|wasm)$/.test(file))) {
    const entry = first.manifest.files.find(row => row.file === file);
    assert.equal(entry.kind, 'raw');
    assert.equal(entry.sha256, sha(fs.readFileSync(path.join(ROOT, file))));
    assert.equal(entry.sha256, sha(fs.readFileSync(path.join(first.directory, file))));
  }
  const script = `
    const assert=require('node:assert/strict'),path=require('node:path');
    const root=process.argv[1];
    const helper=require(path.join(root,'scripts/balance/grant-gating'));
    const plan=require(path.join(root,'scripts/balance/gated-grants-plan')).buildPlan();
    assert.equal(require.resolve('ffish-es6',{paths:[root]}),path.join(root,'node_modules/ffish-es6/ffish.js'));
    (async()=>{const group=plan.groups[0],comparison=group.comparisons[0];
      const rules=await helper.createGatedRules({profile:group.profile});
      const board=rules.createBoard(rules.startingFen(comparison.grantArmy,comparison.boardArmy));
      try{const letter=group.registry.allocations.find(row=>row.id===group.grant.id).letter;
        assert.ok(board.moves().includes('b1c3'+letter));
        assert.ok(board.push('b1c3'+letter));
        assert.equal(board.turn(),'b');
      }finally{board.dispose();}
      process.stdout.write('portable gated rules passed');
    })().catch(error=>{console.error(error);process.exitCode=1;});`;
  assert.equal(execFileSync(process.execPath, ['-e', script, first.directory], {
    cwd: root, env: { ...process.env, NODE_PATH: '' }, encoding: 'utf8', timeout: 60000,
  }).trim(), 'portable gated rules passed');
  const wasm = path.join(first.directory, 'node_modules/ffish-es6/ffish.wasm');
  fs.appendFileSync(wasm, Buffer.from([0]));
  assert.throws(() => openResearchOverlay({ directory: first.directory, manifestSha256: first.manifestSha256 }), /snapshot file changed/);
});
