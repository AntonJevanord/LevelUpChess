#!/usr/bin/env node
'use strict';

// Separate bounded controls; all saved miner and verifier implementations stay intact.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const model = require('../src/puzzle-data');
const { getPlayableProfile } = require('../src/design-options');
const { createGatedRules } = require('./balance/grant-gating');
const { proveMaterialBound, METHOD } = require('./puzzles/material-bound-probe');
const { proveMaterial } = require('./puzzles/material-proof');
const { classifyVariantRelevance } = require('./puzzles/variant-relevance');
const pilot = require('./review-pegasus-material-pilot');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/material-controls-001');
const CASES = path.join(ROOT, 'experiments/puzzles/material-controls-001.cases.json');
const FORMAT = 'levelup-material-positive-controls-v1';
const SETTINGS = Object.freeze({ nodeLimit: 10000, timeLimitMs: 15000, minimumGain: 200, settlePlies: 4 });
const sha = value => createHash('sha256').update(Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
const readGzip = file => JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));

function fingerprints() {
  const files = [...new Set([...require('./puzzles/material-focus-run').FILES,
    'scripts/verify-material-controls.js', 'scripts/puzzles/variant-relevance.js', 'scripts/review-pegasus-material-pilot.js'])];
  return { ...require('./puzzles/material-focus-run').implementationReceipt(),
    controlImplementations: files.map(file => ({ file, sha256LF: sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) })) };
}

async function load() {
  const original = await pilot.main(['--check']);
  const supplied = JSON.parse(fs.readFileSync(CASES)), ordering = readGzip(PREFIX + '.ordering.json.gz');
  assert.equal(supplied.format, 'levelup-authored-material-cases-v1');
  assert.equal(supplied.cases.length, 6);
  const profile = getPlayableProfile(supplied.variant);
  assert.equal(profile.hash, supplied.profileHash);
  assert.equal(profile.definitionsByLetter.f.movement, 'NAD');
  assert.equal(ordering.profileHash, profile.hash);
  const old = original.results.find(row => row.id.startsWith('eac814a90cfc'));
  assert.equal(old.proof.status, 'proved');
  const control = { id: 'archived-positive', expectedMoves: 1, kind: 'panel', ...old.provenance,
    sourceCandidateId: old.id, pv: old.search.pv };
  const authored = supplied.cases.map(item => {
    const search = ordering.rows.find(row => row.id === item.id);
    assert.equal(search.fen, item.fen);
    assert(search.search.complete && search.search.bestmoveConsistent);
    return { ...item, kind: 'authored', initialFen: item.fen, initialMoves: [], solverColor: item.fen.split(' ')[1], pv: search.search.lines[0].pv };
  });
  const cases = [control, ...authored], rules = await createGatedRules({ profile });
  for (const item of cases) {
    const board = rules.createBoard(item.initialFen);
    try {
      for (const move of item.initialMoves) assert(board.push(move));
      assert.equal(board.fen(), item.fen); assert.equal(board.turn(), item.solverColor); assert.equal(board.outcome(), null);
      item.san = board.san(item.pv[0]);
      for (const move of item.pv) { assert.equal(board.outcome(), null); assert(board.push(move)); }
    } finally { board.dispose(); }
  }
  const native = require('../dist/rules-node.cjs'); await native.initVariantRules(profile.variant);
  return { cases, rules, profile, createGame: (fen, variant) => new native.VariantGame(fen, variant),
    identity: { casesSha256LF: sha(fs.readFileSync(CASES, 'utf8').replace(/\r\n/g, '\n')),
      pilotArchiveSha256: sha(fs.readFileSync(path.join(ROOT, 'experiments/puzzles/results/pegasus-material-one-001.json.gz'))),
      pilotHash: original.hash, orderingArchiveSha256: sha(fs.readFileSync(PREFIX + '.ordering.json.gz')), profileHash: profile.hash,
      ...fingerprints() } };
}

function puzzleFor(item, proof, profile) {
  return { id: 'material-control-' + item.id, title: `Win at least ${proof.goal.minimumGain / 100} material points`,
    variant: profile.variant, initialFen: item.initialFen, initialMoves: item.initialMoves, fen: item.fen,
    solverColor: item.solverColor, goal: proof.goal, solution: proof.solution,
    provenance: { kind: item.kind, description: item.kind === 'authored' ? 'User-authored Pegasus material control.' : 'Retained Pegasus source-game material control.',
      ...(item.kind === 'panel' ? { gameId: item.gameId, ply: item.ply, sourceCandidateId: item.sourceCandidateId } : {}),
      sourceProfileHash: profile.hash, verifier: METHOD, fullRootUniquenessAudited: true,
      scope: 'Unique under the bounded material model; quiet strategic threats outside tactical settling are not certified.' } };
}

function packFor(report, profile) {
  return { schemaVersion: 1, format: model.FORMAT, profiles: { [profile.variant]: model.getProfileSnapshot(profile.variant) },
    puzzles: report.results.filter(row => row.puzzle).map(row => row.puzzle) };
}
function render(report) {
  const rows = report.results.map(row => `| ${row.id} | ${row.expectedMoves} | ${row.san} | ${row.full.status}${row.full.reason ? ' / ' + row.full.reason : ''} | ${row.strategy?.status || 'same as full'} | ${row.relevance?.classification || 'not checked'} |`).join('\n');
  return `# Verified material controls\n\nSeven fixed questions: one retained game-derived positive and six user-authored positions. F is Pegasus (NAD). The goal is a gain of at least two declared material points; Pegasus counts as six and a queen as nine. Each proof question has a 10,000-visit, 15-second cap and four-ply tactical settling. Native MultiPV is advisory ordering only, not a uniqueness or value certificate.\n\n| Case | Requested solver moves | Advisory first move | Full-root result | Restricted-root strategy | Movement relevance |\n| --- | ---: | --- | --- | --- | --- |\n${rows}\n\n${report.results.filter(row => row.puzzle).length} puzzles passed full-root proof, independent certificate replay, participation tagging and conclusive movement comparison. Restricted-root proofs never enter the pack. Unknowns are not failed tactics; the exact-bound proof does not establish minimal length, and later solver uniqueness is stricter than the displayed-line-only mate policy.\n\nThe archived positive is Fxb5+: a two-square diagonal jump captures the queen and checks the king. All four legal replies retain a gain; axb5 leaves 9−6=3 points, including delayed recaptures in the settling tree. It is a short positive control, not a multi-move showcase.\n\nImport material-controls-001.puzzles.json in the puzzle menu. The report retains complete histories, full certificates and diagnostic metrics. Run node scripts/verify-material-controls.js --check for receipt and certificate replay without new searches. Existing miners, owned runs and frozen verifiers are unchanged.\n`;
}

async function validate(report, loaded) {
  const { hash, ...body } = report; assert.equal(hash, sha(body)); assert.equal(report.format, FORMAT);
  assert.deepEqual(report.settings, SETTINGS); assert.deepEqual(report.identity, loaded.identity);
  assert(report.results.length <= loaded.cases.length);
  for (const [index, row] of report.results.entries()) {
    const item = loaded.cases[index]; assert.equal(row.id, item.id); assert.equal(row.expectedMoves, item.expectedMoves); assert.equal(row.san, item.san);
    const p = row.full; assert.equal(p.method, METHOD); assert.equal(p.candidateOnly, false); assert.equal(p.requestedMoves, item.expectedMoves);
    if (p.status === 'proved') assert.equal(p.rootUniquenessAudited, true);
    for (const [name, proof] of [['full', p], ['strategy', row.strategy], ['legacy', row.legacy]]) {
      if (proof?.status !== 'proved') continue;
      if (name === 'strategy') { assert.equal(proof.candidateOnly, true); assert.equal(proof.rootUniquenessAudited, false); assert.deepEqual(proof.rootMoves, [item.pv[0]]); }
      assert.equal(proof.goal.minimumGain, SETTINGS.minimumGain); assert.equal(proof.goal.settlePlies, SETTINGS.settlePlies);
      assert.equal(proof.goal.moves, item.expectedMoves);
      const puzzle = puzzleFor(item, proof, loaded.profile);
      assert.deepEqual(await model.replayPuzzle(puzzle, loaded), row.replays[name]);
    }
    if (row.puzzle) {
      assert.equal(p.status, 'proved'); assert(['exclusive', 'ordinary'].includes(row.relevance?.classification));
      const expected = puzzleFor(item, p, loaded.profile); expected.relevance = row.relevance;
      expected.pieces = await model.derivePuzzlePieces(expected, loaded);
      assert.deepEqual(row.puzzle, expected);
      model.validatePuzzle(row.puzzle, { [loaded.profile.variant]: model.getProfileSnapshot(loaded.profile.variant) });
    }
  }
  return model.validatePuzzlePack(packFor(report, loaded.profile));
}

async function main(args = process.argv.slice(2)) {
  if (args.length !== 1 || !['--run', '--check'].includes(args[0])) throw new Error('Use --run for bounded controls, or --check for saved receipt/certificate replay.');
  const loaded = await load(), file = PREFIX + '.report.json.gz';
  let report = fs.existsSync(file) ? readGzip(file) : { schemaVersion: 1, format: FORMAT, reviewedOn: '2026-12-10',
    settings: SETTINGS, identity: loaded.identity, results: [], complete: false };
  if (report.hash) await validate(report, loaded);
  else if (args[0] === '--check') throw new Error('The material control report is missing.');
  const save = () => {
    const { hash, ...body } = report; report = { ...body, hash: sha(body) };
    fs.writeFileSync(file, zlib.gzipSync(Buffer.from(JSON.stringify(report, null, 2) + '\n'), { level: 9 }));
    fs.writeFileSync(PREFIX + '.puzzles.json', JSON.stringify(packFor(report, loaded.profile), null, 2) + '\n');
    fs.writeFileSync(PREFIX + '.report.md', render(report));
  };
  if (args[0] === '--check') {
    assert.equal(report.complete, true); assert.equal(report.results.length, loaded.cases.length);
    assert.equal(fs.readFileSync(PREFIX + '.report.md', 'utf8').replace(/\r\n/g, '\n'), render(report));
    assert.deepEqual(JSON.parse(fs.readFileSync(PREFIX + '.puzzles.json')), packFor(report, loaded.profile));
    console.log(`Replayed ${report.results.length} material controls and ${packFor(report, loaded.profile).puzzles.length} exported puzzles; no new searches.`);
    return report;
  }
  for (const item of loaded.cases.slice(report.results.length)) {
    console.log(`Material control ${report.results.length + 1}/${loaded.cases.length}: ${item.id}, ${item.expectedMoves} solver moves.`);
    const base = { ...SETTINGS, rules: loaded.rules, profile: loaded.profile, initialFen: item.initialFen,
      initialMoves: item.initialMoves, fen: item.fen, solverColor: item.solverColor, moves: item.expectedMoves, pv: item.pv, preferredMoves: [item.pv[0]] };
    const row = { id: item.id, expectedMoves: item.expectedMoves, san: item.san, source: plain(item), replays: {} };
    row.full = await proveMaterialBound(base);
    if (item.id === 'archived-positive') row.legacy = await proveMaterial({ ...base, minMoves: 1, maxMoves: 1 });
    if (row.full.status !== 'proved' && item.expectedMoves > 1) row.strategy = await proveMaterialBound({ ...base, rootMoves: [item.pv[0]] });
    for (const [name, proof] of [['full', row.full], ['strategy', row.strategy], ['legacy', row.legacy]]) {
      if (proof?.status === 'proved') row.replays[name] = await model.replayPuzzle(puzzleFor(item, proof, loaded.profile), loaded);
    }
    if (row.full.status === 'proved') {
      const puzzle = puzzleFor(item, row.full, loaded.profile);
      row.relevance = await classifyVariantRelevance({ puzzle, profile: loaded.profile, rulesFactory: createGatedRules, ...SETTINGS });
      if (['exclusive', 'ordinary'].includes(row.relevance.classification)) {
        puzzle.relevance = row.relevance; puzzle.pieces = await model.derivePuzzlePieces(puzzle, loaded); row.puzzle = puzzle;
      }
    }
    report.results.push(row); save(); console.log(`  full: ${row.full.status}; strategy: ${row.strategy?.status || row.full.status}; relevance: ${row.relevance?.classification || 'not checked'}.`);
  }
  report.complete = true; save(); await validate(report, loaded);
  console.log(`Saved ${packFor(report, loaded.profile).puzzles.length} verified puzzles to ${PREFIX}.puzzles.json.`);
  return report;
}
if (require.main === module) main().catch(error => { console.error('Material controls:', error.message); process.exitCode = 1; });
module.exports = { FORMAT, SETTINGS, PREFIX, load, fingerprints, puzzleFor, packFor, render, validate, main };
