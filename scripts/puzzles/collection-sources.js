'use strict';

// Read-only adapter from an owned puzzle-only collector to the existing miner.
// Legality is checked with the collector's captured rules before its first use.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { openResearchOverlay } = require('../balance/research-overlay');
const collection = require('./collection-run');
const { canonicalGatedRules } = require('../../src/gated-fen');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function loadCollectionSources(directory) {
  const root = path.resolve(directory); collection.ordinary(root, true);
  const inactive = () => {
    collection.ordinary(root, true);
    if (fs.existsSync(path.join(root, collection.LOCK))) throw new Error('Stop puzzle collection workers before mining; their lock is never removed by the source adapter.');
  };
  inactive();
  const { overlay } = collection.ownedOverlay(root);
  const owned = require(path.join(overlay.directory, 'scripts/puzzles/collection-run'));
  const manifest = owned.readManifest(root, overlay.manifestSha256), records = owned.readJournal(root, manifest);
  const files = [], capture = file => {
    collection.ordinary(file); files.push({ file, sha256: sha(fs.readFileSync(file)) });
  };
  for (const name of [collection.OWNER, collection.MANIFEST, 'profile.json', 'profile.ini']) capture(path.join(root, name));
  for (const name of ['games.jsonl', 'preflight.json']) {
    const file = path.join(root, name);
    if (fs.existsSync(file)) capture(file); else files.push({ file, absent: true });
  }
  capture(path.join(overlay.directory, '.research-overlay.json'));
  for (const row of overlay.manifest.files) capture(path.join(overlay.directory, row.file));
  files.push({ file: path.join(root, collection.LOCK), absent: true });
  let validated;
  const rulesFactory = async ({ profile }) => {
    if (!isDeepStrictEqual(profile, manifest.plan.profile)) throw new Error('Puzzle collector source profile changed.');
    const rules = await owned.createRules(profile);
    if (!validated) validated = owned.replayRecords(manifest, records, rules).catch(error => { validated = undefined; throw error; });
    await validated; return canonicalGatedRules(rules);
  };
  const context = { key: `${manifest.runId}:full-family`, profile: manifest.plan.profile, records, rulesFactory,
    identity: { runId: manifest.runId, sourceRunId: manifest.runId, stageKey: 'full-family',
      study: manifest.plan.target.id, cohort: 'puzzle-only-full-family', purpose: 'puzzle-only',
      serializationAdapter: 'canonical-empty-gated-rights-v1',
      engineSha256: manifest.engineSha256, rulesBundleSha256: overlay.manifest.files.find(row => row.file === 'dist/balance-rules.cjs')?.sha256,
      profileHash: manifest.plan.profile.hash, registryHash: manifest.plan.profile.registryHash },
    journal: path.join(root, 'games.jsonl') };
  function verify() {
    inactive(); collection.validateOutput(root);
    for (const row of files) {
      if (row.absent ? fs.existsSync(row.file) : !fs.existsSync(row.file)) throw new Error('Puzzle collector source files changed.');
      if (!row.absent) { collection.ordinary(row.file); if (sha(fs.readFileSync(row.file)) !== row.sha256) throw new Error('Puzzle collector source files changed.'); }
    }
    openResearchOverlay({ directory: overlay.directory, manifestSha256: overlay.manifestSha256 }); return true;
  }
  verify();
  return { root, manifest, state: { targetOpenings: manifest.plan.openings.length }, contexts: [context],
    files: files.sort((a, b) => a.file.localeCompare(b.file)), verify };
}
module.exports = { loadCollectionSources };
