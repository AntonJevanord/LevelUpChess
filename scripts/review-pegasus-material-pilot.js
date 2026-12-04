#!/usr/bin/env node
'use strict';

// A bounded one-move diagnostic, independent of the mate-verifier trial.
// It does not screen positions, reclassify relevance, or export puzzle packs.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { performance } = require('node:perf_hooks');
const { isDeepStrictEqual } = require('node:util');
const { createHash } = require('node:crypto');
const original = require('./review-pegasus-puzzles-001');
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_PREFIX = path.join(ROOT, 'experiments/puzzles/results/pegasus-material-one-001');
const FORMAT = 'levelup-pegasus-material-one-pilot-v1';
const SETTINGS = Object.freeze({ minMoves: 1, maxMoves: 1, minimumGain: 200, settlePlies: 4, nodeLimit: 500000, timeLimitMs: 15000 });
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const FILES = ['scripts/review-pegasus-material-pilot.js', 'scripts/review-pegasus-puzzles-001.js',
  'scripts/puzzles/material-proof.js', 'scripts/puzzles/mate-proof.js', 'src/puzzle-data.js', 'src/profile-fen.js',
  'src/design-options.js', 'src/gated-fen.js', 'dist/balance-rules.cjs', 'dist/rules-node.cjs',
  path.relative(ROOT, require.resolve('ffish-es6')), path.relative(ROOT, path.join(path.dirname(require.resolve('ffish-es6')), 'ffish.wasm'))]
  .map(file => file.split(path.sep).join('/'));
// Code hashes are portable across LF/CRLF checkouts; WASM is always binary.
// Exact uploaded evidence retains its independent raw/archive byte hashes.
const fingerprints = () => FILES.map(file => {
  const bytes = fs.readFileSync(path.join(ROOT, file));
  return { file, sha256: sha(/\.(?:js|cjs)$/.test(file) ? bytes.toString('utf8').replace(/\r\n/g, '\n') : bytes) };
});
function selectedRows(evidence) {
  const rows = evidence.rows.filter(row => row.proof?.goal === 'material' && row.proof.status === 'too-short');
  if (rows.length !== 12 || evidence.owner.settings.minMoves !== 2 || evidence.owner.settings.minimumGain !== SETTINGS.minimumGain
    || evidence.owner.settings.settlePlies !== SETTINGS.settlePlies) throw new Error('The pinned one-move material selection changed.');
  return rows;
}
function sourceReceipt(evidence) {
  return { manifest: `${original.PREFIX}.sources.json`, manifestSha256: original.SOURCES_SHA256, ownerHash: evidence.owner.hash,
    uploads: evidence.manifest.sources.map(row => ({ role: row.role, file: row.file, archiveSha256: row.archiveSha256,
      rawSha256: row.rawSha256, archiveBytes: row.archiveBytes, rawBytes: row.rawBytes })) };
}
function render(report) {
  const counts = {}; for (const row of report.results) counts[row.proof.status] = (counts[row.proof.status] || 0) + 1;
  const proved = report.results.filter(row => row.proof.status === 'proved').length;
  const seconds = report.results.reduce((sum, row) => sum + row.wallMs, 0) / 1000;
  return ['# Pegasus one-move material pilot', '', `${report.results.length}/${report.selection.length} positions examined; ${JSON.stringify(counts)}. Main proof time: ${seconds.toFixed(2)} seconds.`, '',
    'These twelve recorded positions previously qualified as shorter than the baseline minimum of two solver moves. This pilot asks for a unique one-move material win with the same 200-unit gain and four-ply tactical-settling policy. It is a deliberately selected diagnostic, not an estimate of material-puzzle yield across all games.', '',
    'Each proof has a 500,000-visit and 15-second cap. The experimental mate verifier is not used here. Saved Stockfish PVs only order moves; no new native searches or games are started.', '',
    '| Candidate | Game | Source ply | Result | Seconds | Work visits |', '| --- | --- | ---: | --- | ---: | ---: |',
    ...report.results.map(row => `| ${row.id.slice(0, 12)} | ${row.provenance.gameId} | ${row.provenance.ply} | ${row.proof.status}${row.proof.reason ? ' / ' + row.proof.reason : ''} | ${(row.wallMs / 1000).toFixed(3)} | ${row.proof.nodes} |`), '',
    `${proved} proved material certificates were independently replayed with the complete source prefix, every legal core defense and all declared tactical-settling branches. Their values use base-plus-level counting units, not fitted fairy-piece prices.`, '',
    'No ordinary-movement relevance check, participation tagging or human-quality review is performed. These are not export-ready puzzles. Caps remain unproven, and broader material proofs can cost substantially more than this one-move subset.', '',
    `Source manifest SHA-256: \`${report.source.manifestSha256}\`. The JSON retains the exact archive/raw source receipts, implementation/WASM hashes, full histories and any proved certificates. Use --check to validate those receipts and replay accepted certificates without repeating rejected searches.`, ''].join('\n');
}
async function replay(row, profile, createGame) {
  const proof = row.proof, p = row.provenance;
  const result = await require('../src/puzzle-data').replayPuzzle({ variant: profile.variant, initialFen: p.initialFen,
    initialMoves: p.initialMoves, fen: p.fen, solverColor: p.solverColor, goal: proof.goal, solution: proof.solution }, { createGame });
  if (result.moves !== 1) throw new Error('Material pilot certificate has the wrong length.');
  return result;
}
async function main(args = process.argv.slice(2)) {
  let check = false, prefix = DEFAULT_PREFIX;
  if (args.length === 1 && args[0] === '--help') {
    console.log('Use --out NEW_PREFIX to run the twelve pinned one-move material questions, or --check [PREFIX] to verify the archived result without new searches.'); return;
  }
  if (args[0] === '--check' && args.length <= 2) { check = true; if (args[1]) prefix = path.resolve(args[1]); }
  else if (args.length === 2 && args[0] === '--out') prefix = path.resolve(args[1]);
  else throw new Error('Use --out NEW_PREFIX or --check [PREFIX].');
  const evidence = original.loadEvidence(), selected = selectedRows(evidence), model = require('../src/puzzle-data');
  const profileHash = selected[0].provenance.profileHash;
  if (selected.some(row => row.provenance.profileHash !== profileHash)) throw new Error('Mixed material-pilot profiles.');
  const snapshot = Object.values(evidence.pack.profiles).find(row => row.hash === profileHash);
  if (!snapshot) throw new Error('The pinned material-pilot profile is missing.');
  const profile = require('../src/design-options').getPlayableProfile(snapshot.variant);
  const native = require('../dist/rules-node.cjs'); await native.initVariantRules(profile.variant);
  const createGame = (fen, variant) => new native.VariantGame(fen, variant);
  const jsonFile = `${prefix}.json.gz`, mdFile = `${prefix}.md`;
  if (check) {
    for (const file of [jsonFile, mdFile]) { const stat = fs.lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Use ordinary pilot output files.'); }
    const report = JSON.parse(zlib.gunzipSync(fs.readFileSync(jsonFile))), { hash, ...body } = report;
    if (hash !== sha(body) || report.format !== FORMAT || !isDeepStrictEqual(report.settings, SETTINGS)
      || !isDeepStrictEqual(report.implementations, fingerprints()) || !isDeepStrictEqual(report.source, sourceReceipt(evidence))
      || !isDeepStrictEqual(report.selection, selected.map(row => row.id)) || report.results.length !== selected.length
      || report.results.some((row, index) => row.id !== selected[index].id || !isDeepStrictEqual(row.provenance, selected[index].provenance))) throw new Error('Material-pilot source, implementation or ownership changed.');
    for (const row of report.results.filter(row => row.proof.status === 'proved')) if (!isDeepStrictEqual(row.replay, await replay(row, profile, createGame))) throw new Error('Material-pilot replay changed.');
    if (fs.readFileSync(mdFile, 'utf8') !== render(report)) throw new Error('The material-pilot report changed.');
    console.log(`Verified ${report.results.length} archived one-move material questions; no proof searches repeated.`); return report;
  }
  if (fs.existsSync(jsonFile) || fs.existsSync(mdFile)) throw new Error('Use a new output prefix; pilot evidence is never overwritten.');
  fs.mkdirSync(path.dirname(prefix), { recursive: true });
  const controller = new AbortController(), stop = () => controller.abort(); process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const report = { schemaVersion: 1, format: FORMAT, createdAt: new Date().toISOString(), source: sourceReceipt(evidence),
    settings: SETTINGS, implementations: fingerprints(), selection: selected.map(row => row.id), results: [], exportReady: false,
    scope: 'Bounded one-move material proof only; no new native search, relevance classification, participation tagging or pack export.' };
  const rules = require('../src/gated-fen').canonicalGatedRules(await require('../dist/balance-rules.cjs').createMatchRules({ profile }));
  function save() {
    const body = { ...report }; report.hash = sha(body);
    fs.writeFileSync(jsonFile, zlib.gzipSync(Buffer.from(JSON.stringify(report, null, 2) + '\n'), { level: 9 }));
    fs.writeFileSync(mdFile, render(report)); delete report.hash;
  }
  try {
    for (const [index, source] of selected.entries()) {
      const p = source.provenance;
      console.log(`Material pilot ${index + 1}/${selected.length}: ${p.gameId}, ply ${p.ply}.`);
      const started = performance.now();
      const proof = await require('./puzzles/material-proof').proveMaterial({ ...SETTINGS, rules, profile,
        initialFen: p.initialFen, initialMoves: p.initialMoves, fen: p.fen, solverColor: p.solverColor,
        preferredMoves: source.search?.move ? [source.search.move] : [], signal: controller.signal });
      const row = { id: source.id, provenance: p, originalProof: source.proof, search: source.search, proof, wallMs: performance.now() - started };
      if (proof.status === 'proved') row.replay = await replay(row, profile, createGame);
      report.results.push(row); save(); console.log(`  ${proof.status}, ${(row.wallMs / 1000).toFixed(2)}s.`);
    }
  } catch (error) { if (error.name !== 'AbortError') throw error; }
  finally { try { save(); } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); } }
  return report;
}
if (require.main === module) main().catch(error => { console.error(`Material pilot: ${error.message}`); process.exitCode = 1; });
module.exports = { FORMAT, SETTINGS, sha, selectedRows, sourceReceipt, render, main };
