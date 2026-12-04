#!/usr/bin/env node
'use strict';

// Reproduce the uploaded Pegasus mining review without engine searches or
// rerunning rejected proofs. The archived bytes and all accepted trees are
// checked independently of the derived summaries.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const miner = require('./puzzles/mining');
const model = require('../src/puzzle-data');
const ROOT = path.resolve(__dirname, '..');
const DIRECTORY = path.join(ROOT, 'experiments/puzzles/results');
const PREFIX = 'pegasus-mining-001';
const SOURCES_SHA256 = '85da2bb500ddd98de0b4355d6c1c3c12a8d080005ce0bfb01acf9789d7373eb7';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = value => sha(JSON.stringify(value));
const parseLines = bytes => bytes.toString('utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
const histogram = values => Object.fromEntries([...values.reduce((map, key) => map.set(key, (map.get(key) || 0) + 1), new Map())].sort(([a], [b]) => a.localeCompare(b)));
function ordinary(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Review evidence must be ordinary files.');
}
function loadEvidence(directory = DIRECTORY) {
  const manifestFile = path.join(directory, `${PREFIX}.sources.json`); ordinary(manifestFile);
  const manifestBytes = fs.readFileSync(manifestFile);
  if (sha(manifestBytes) !== SOURCES_SHA256) throw new Error('Pegasus source manifest checksum changed.');
  const manifest = JSON.parse(manifestBytes), bytes = {};
  if (manifest.schemaVersion !== 1 || manifest.format !== 'levelup-pegasus-mining-upload-sources-001' || manifest.sources.length !== 5) throw new Error('Invalid Pegasus source inventory.');
  for (const row of manifest.sources) {
    if (path.basename(row.file) !== row.file || bytes[row.role]) throw new Error('Invalid Pegasus source path or role.');
    const file = path.join(directory, row.file); ordinary(file); const archived = fs.readFileSync(file);
    if (archived.length !== row.archiveBytes || sha(archived) !== row.archiveSha256) throw new Error(`Pegasus archive checksum changed: ${row.role}.`);
    const raw = row.compression === 'gzip' ? zlib.gunzipSync(archived) : archived;
    if (raw.length !== row.rawBytes || sha(raw) !== row.rawSha256) throw new Error(`Pegasus raw source checksum changed: ${row.role}.`);
    if (row.compression === 'gzip' && archived.readUInt32LE(4) !== 0) throw new Error('Pegasus archive timestamp is not deterministic.');
    bytes[row.role] = raw;
  }
  const owner = JSON.parse(bytes['mining.json']), { hash, ...payload } = owner;
  if (owner.schemaVersion !== 1 || digest(payload) !== hash || owner.identity.format !== 'levelup-puzzle-mining-v2') throw new Error('Invalid Pegasus mining ownership receipt.');
  const rows = parseLines(bytes['candidates.jsonl']), sampling = parseLines(bytes['sampling.jsonl']);
  const pack = model.validatePuzzlePack(JSON.parse(bytes['puzzles.json']));
  const ids = new Set(), sampled = new Map();
  for (const sample of sampling) {
    if (sample.schemaVersion !== 1 || sample.ownerHash !== owner.hash || sampled.has(sample.miningGameId)
      || sample.sampling.positionsSeen !== sample.sampling.eligiblePositions + sample.sampling.variantlessPositions) throw new Error('Invalid Pegasus sampling receipt.');
    sampled.set(sample.miningGameId, sample);
  }
  for (const row of rows) {
    if (!/^[a-f0-9]{64}$/.test(row.id || '') || ids.has(row.id) || !['verified', 'rejected', 'duplicate'].includes(row.status)
      || !sampled.has(row.provenance?.miningGameId)
      || sampled.get(row.provenance.miningGameId).profileHash !== row.provenance.profileHash
      || row.search && row.search.nodes !== owner.settings.nodes) throw new Error('Invalid Pegasus candidate identity or screening budget.');
    ids.add(row.id);
  }
  const bank = rows.filter(row => row.status === 'verified').map(row => row.puzzle);
  model.validatePuzzlePack({ ...pack, puzzles: bank });
  const mixed = miner.selectMix(rows, owner.settings.variantShare, owner.settings.maxPuzzles);
  if (!isDeepStrictEqual(mixed.puzzles, pack.puzzles)) throw new Error('Pegasus exported pack differs from the rounded verified-bank selection.');
  const games = sampling.map(sample => ({ id: sample.miningGameId, context: { profile: { hash: sample.profileHash } } }));
  const reproduced = miner.renderReport(rows, mixed, games.length, false, { games, budgets: games,
    sampling: new Map(sampling.map(sample => [sample.miningGameId, sample.sampling])) });
  if (!Buffer.from(reproduced).equals(bytes['mining-report.md'])) throw new Error('The uploaded Pegasus report did not reproduce exactly.');
  return { manifest, owner, rows, sampling, pack, bank, mixed };
}

const NOTES = Object.freeze({
  'mined-1ca5ef21e3adbb3f1cdad840': {
    label: 'Rook sacrifice with two mating finishes',
    description: 'Rc8+ offers a rook to either a bishop or the king. The two replies require different mates. Pegasus added controls close b7 in the queen branch and b8 in the Pegasus branch.',
    familiarityBurden: 'Recognize the added orthogonal and diagonal escape-square controls in two branches.',
  },
  'mined-2325f2f5698e61f80205a1b6': {
    label: 'Ordinary rook-file mating goal',
    description: 'Rg4+ forces the sole blocking defender onto g6, followed by Rxg6#. The original ordinary-movement comparison also achieves the goal within the bound.',
    familiarityBurden: 'A variant defender participates, but upgraded movement is not needed to retain the mating goal.',
  },
  'mined-011114d20d989d4e90dd468f': {
    label: 'Pegasus sacrifice and pawn deflection',
    description: 'Fg3+ uses a normal knight relocation whose check relies on the added diagonal leap toward e1. The forced pawn capture opens the queen diagonal for Qxg3#.',
    familiarityBurden: 'Recognize a leap-based check through the pawn, then a familiar deflection pattern.',
  },
  'mined-bdb09ee239b4a6ff5209d9f7': {
    label: 'Stationary Pegasus seals king escapes',
    description: 'Rxf2+ Kh3 Bf5# depends on the stationary Pegasus e1 controlling g1 and g3 with its added jumps.',
    familiarityBurden: 'See static control from a piece that never moves in the solution.',
  },
});
async function replayBank(evidence) {
  const native = require('../dist/rules-node.cjs'), initialized = new Set();
  const createGame = async (fen, variant) => {
    if (!initialized.has(variant)) { await native.initVariantRules(variant); initialized.add(variant); }
    return new native.VariantGame(fen, variant);
  };
  const results = [];
  for (const puzzle of evidence.bank) {
    const replay = await model.replayPuzzle(puzzle, { createGame });
    const tags = await model.derivePuzzlePieces(puzzle, { createGame });
    if (!isDeepStrictEqual(tags, puzzle.pieces)) throw new Error(`Pegasus participation tags changed: ${puzzle.id}.`);
    const game = await createGame(puzzle.fen, puzzle.variant), moves = game.moves({ verbose: true });
    const first = moves.find(move => move.uci === puzzle.solution.move);
    if (!first) throw new Error('Verified puzzle first move is not legal.');
    const lines = [], solverVariantMoves = new Set(); let offeredPieceCapturedReplies = 0;
    function visit(tree, prefix) {
      const made = game.move({ uci: tree.move }); if (!made) throw new Error('Invalid bank solver move.');
      if (made.color === puzzle.solverColor && !'pnbrqk'.includes(made.piece)) solverVariantMoves.add(tree.move);
      const next = [...prefix, made.san];
      if (!tree.replies.length) lines.push(next);
      for (const reply of tree.replies) {
        const response = game.move({ uci: reply.move }); if (!response) throw new Error('Invalid bank defense.');
        if (prefix.length === 0 && response.captured === made.piece) offeredPieceCapturedReplies++;
        visit(reply.next, [...next, response.san]); game.undo();
      }
      game.undo();
    }
    try { visit(puzzle.solution, []); }
    finally { game.dispose(); }
    const notes = NOTES[puzzle.id]; if (!notes) throw new Error('An unreviewed bank puzzle appeared.');
    results.push({ id: puzzle.id, exported: evidence.pack.puzzles.some(row => row.id === puzzle.id),
      goal: puzzle.goal, relevance: puzzle.relevance.classification,
      source: { gameId: puzzle.provenance.gameId, ply: puzzle.provenance.ply },
      firstMove: { uci: puzzle.solution.move, san: first.san, checking: /[+#]$/.test(first.san), capture: Boolean(first.captured) },
      legalRootMoves: moves.length, legalRootChecks: moves.filter(move => /[+#]$/.test(move.san)).length,
      legalRootCaptures: moves.filter(move => move.captured).length, rootDefenseCount: puzzle.solution.replies.length,
      offeredPieceCapturedReplies, solverVariantMoves: [...solverVariantMoves], stationaryPieceTypes: puzzle.pieces.stationary,
      recordedProof: { nodes: puzzle.provenance.proof.nodes, elapsedMs: puzzle.provenance.proof.elapsedMs },
      lines, replay, tagsMatch: true, qualitativeReview: notes, humanRating: 'unrated' });
  }
  return results;
}
function proofSummary(rows, goal) {
  const selected = rows.filter(row => row.proof?.goal === goal);
  return { attempts: selected.length, outcomes: histogram(selected.map(row => row.proof.reason || row.proof.status)),
    elapsedMs: selected.reduce((sum, row) => sum + row.proof.elapsedMs, 0),
    nodes: selected.reduce((sum, row) => sum + row.proof.nodes, 0),
    screeningScores: goal === 'mate' ? histogram(selected.map(row => String(row.search.score.value)))
      : histogram(selected.map(row => row.search.score.value > 0 ? 'positive' : row.search.score.value < 0 ? 'negative' : 'zero')) };
}
async function review(directory = DIRECTORY) {
  const evidence = loadEvidence(directory), { rows, sampling, owner } = evidence;
  const proofs = rows.filter(row => row.proof), mate = proofSummary(rows, 'mate'), material = proofSummary(rows, 'material');
  const features = await replayBank(evidence);
  const mainMs = mate.elapsedMs + material.elapsedMs;
  const unknown = rows.filter(row => row.reason === 'unknown-variant-relevance');
  return { schemaVersion: 1, format: 'levelup-pegasus-mining-review-001', reviewedOn: '2026-12-04',
    sourceManifestSha256: SOURCES_SHA256, ownerHash: owner.hash, ownerHashValid: true,
    engineSha256: owner.identity.engineSha256, settings: owner.settings,
    coverage: { samplingReceipts: sampling.length, examinedGames: new Set(rows.map(row => row.provenance.miningGameId)).size,
      candidates: rows.length, engineSearches: rows.filter(row => row.search).length,
      skippedVariantlessPositions: sampling.reduce((sum, row) => sum + row.sampling.variantlessPositions, 0),
      profileHashes: [...new Set(rows.map(row => row.provenance.profileHash))].sort() },
    decisions: histogram(rows.map(row => row.reason)), statuses: histogram(rows.map(row => row.status)),
    bank: { puzzles: evidence.bank.length, relevance: histogram(evidence.bank.map(row => row.relevance.classification)),
      goals: histogram(evidence.bank.map(row => `${row.goal.type}/${row.goal.moves}`)) },
    pack: { puzzles: evidence.pack.puzzles.length, relevance: evidence.mixed.selected, exactBankSubset: true,
      explanation: 'Three exclusive and one ordinary bank puzzle export as three: a four-puzzle 90% target rounds to four exclusive slots. The ordinary puzzle remains saved in the bank.' },
    proofs: { attempts: proofs.length, elapsedMs: mainMs, nodes: mate.nodes + material.nodes, mate, material,
      timeouts: { total: (mate.outcomes['proof-time-limit'] || 0) + (material.outcomes['proof-time-limit'] || 0),
        mate: mate.outcomes['proof-time-limit'] || 0, material: material.outcomes['proof-time-limit'] || 0,
        mateScreenDistances: histogram(rows.filter(row => row.proof?.goal === 'mate' && row.proof.reason === 'proof-time-limit').map(row => String(row.search.score.value))) },
      materialShareOfRecordedProofTime: material.elapsedMs / mainMs,
      scope: 'Uploaded main-proof telemetry only; this excludes screening, source replay, relevance work and other overhead. A timeout is an unproven candidate, not evidence that a valid puzzle was lost.' },
    withheldProvedMates: unknown.map(row => ({ candidateId: row.id, gameId: row.provenance.gameId, ply: row.provenance.ply,
      goalMoves: row.proof.moves, reason: row.relevance.reason })),
    replay: { bankPuzzles: features.length, sourceHistoryPlies: evidence.bank.reduce((sum, puzzle) => sum + puzzle.initialMoves.length, 0),
      solverNodes: features.reduce((sum, row) => sum + row.replay.nodes, 0), matingLeaves: features.reduce((sum, row) => sum + row.replay.leaves, 0),
      participationTagsMatch: true, originalReportReproducedExactly: true, newEngineSearches: 0,
      scope: 'All four accepted bank source histories and every legal-defense certificate were replayed in the current trusted playable profile. This review tool does not rerun rejected proofs, alternative winning solver moves or original relevance searches. Full original collector runtime files were not supplied in these five uploads.' },
    features,
    difficulty: { rating: 'unrated',
      conclusion: 'All exported puzzles are check-first mate-in-two problems with one or two defenses. Sacrifices and unfamiliar or stationary Pegasus controls create human recognition demands not measured by proof time or node count.',
      limits: 'No calibrated human solver data supports Chess.com-equivalent Elo. Tactical depth, branching and variant familiarity should be described separately.',
      pilot: 'Record first-attempt time, wrong moves, hints and movement-guide use on fresh puzzles. Teach NAD movement and compare different matched positions; repeated known solutions measure memory. A small pilot can support broad relative bands, not a precise platform rating.' },
    nextSteps: [
      'Recheck the 14 cached mate-three timeouts first with the focused longer-time-cap command; keep engine/source identities and proof-node limits fixed.',
      'Hold the broad material pass while evaluating its verifier or narrower screening: it consumed about 97% of recorded main-proof time and produced no accepted material puzzle.',
      'Next compare 1–2-move mate-only roots and bounded PV continuations for simpler learning examples; expand to 1–5 only after reviewing verification costs and human quality.',
    ] };
}
function markdown(value) {
  const lines = ['# Pegasus mining review', '',
    `${value.coverage.examinedGames} games, ${value.coverage.candidates} sampled candidates, ${value.bank.puzzles} verified bank puzzles and ${value.pack.puzzles} exported puzzles.`, '',
    value.pack.explanation, '', '## Where the proof time went', '',
    '| Goal | Attempts | Timeouts | Other inconclusive | Proved | Recorded seconds |', '| --- | ---: | ---: | ---: | ---: | ---: |'];
  for (const goal of ['mate', 'material']) { const row = value.proofs[goal]; lines.push(`| ${goal} | ${row.attempts} | ${row.outcomes['proof-time-limit'] || 0} | ${row.outcomes['unresolved-settling-or-core-branch'] || 0} | ${row.outcomes.proved || 0} | ${(row.elapsedMs / 1000).toFixed(2)} |`); }
  lines.push('', `The ${value.proofs.timeouts.total} timeouts comprise **${value.proofs.timeouts.material} material candidates and ${value.proofs.timeouts.mate} mate candidates**. All fourteen mate timeouts had a native mate-in-three screening score. Material verification used ${(value.proofs.materialShareOfRecordedProofTime * 100).toFixed(2)}% of recorded main-proof time and accepted no material puzzles.`, '',
    'A timeout withholds an unproven candidate; it does not establish that a real puzzle exists. One further mate was proved but withheld because its pre-root history repeated a position, preventing a conclusive movement counterfactual.', '',
    '## Human difficulty', '', value.difficulty.conclusion, '', value.difficulty.limits, '',
    '| Puzzle | Exported | First move | Defenses | Recorded proof visits | Observed tactical demands |', '| --- | --- | --- | ---: | ---: | --- |');
  for (const row of value.features) lines.push(`| ${row.qualitativeReview.label} | ${row.exported ? 'yes' : 'bank only'} | ${row.firstMove.san} | ${row.rootDefenseCount} | ${row.recordedProof.nodes} | ${row.qualitativeReview.familiarityBurden} |`);
  for (const row of value.features) lines.push('', `**${row.qualitativeReview.label}:** ${row.qualitativeReview.description}`, '', row.lines.map(line => '`' + line.join(' ') + '`').join(' / '));
  lines.push('', value.difficulty.pilot, '', '## Next test', '', ...value.nextSteps.map((step, index) => `${index + 1}. ${step}`), '',
    '## Verification scope', '', value.replay.scope, '', 'The five exact uploaded byte streams are archived with raw and archive SHA-256 pins. The original mining report reproduces exactly. This review starts no engines and does not re-prove the 1,200 candidates.', '');
  return lines.join('\n');
}
async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.length === 1 && !['--check', '--write'].includes(args[0])) throw new Error('Use --check (default) or --write for the pinned review artifacts.');
  const value = await review(), outputs = [[`${PREFIX}.review.json`, JSON.stringify(value, null, 2) + '\n'], [`${PREFIX}.review.md`, markdown(value)]];
  for (const [file, content] of outputs) {
    const target = path.join(DIRECTORY, file);
    if (args[0] === '--write') fs.writeFileSync(target, content);
    else { ordinary(target); if (fs.readFileSync(target, 'utf8') !== content) throw new Error(`Derived Pegasus review changed: ${file}.`); }
  }
  console.log(`Pegasus review verified: ${value.coverage.candidates} decisions; ${value.bank.puzzles} legal bank certificates; ${value.proofs.timeouts.material} material / ${value.proofs.timeouts.mate} mate timeouts. No engine searches.`);
  return value;
}
if (require.main === module) main().catch(error => { console.error(`Pegasus review: ${error.message}`); process.exitCode = 1; });
module.exports = { DIRECTORY, PREFIX, SOURCES_SHA256, loadEvidence, replayBank, review, markdown, main };
