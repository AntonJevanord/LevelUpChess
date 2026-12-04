'use strict';

// Compare saved analysis decisions, without replaying games or opening an
// engine. Verification metadata is reported as recorded, not re-certified.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');
const { isDeepStrictEqual } = require('node:util');

const LIMITS = Object.freeze({ json: 32 * 1024 * 1024, journal: 1024 * 1024 * 1024, line: 24 * 1024 * 1024 });
const sha = value => createHash('sha256').update(value).digest('hex');
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const histogram = () => Object.create(null);
const escape = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (object(value)) return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
function ordinary(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Use ordinary mining directories and files.');
  return stat;
}
function inactive(root) {
  for (const name of ['.puzzle-mining.lock', '.puzzle-mining.lock.reclaim']) {
    if (fs.existsSync(path.join(root, name))) throw new Error('Stop mining before comparison; comparison never removes source locks.');
  }
}
function signature(stat) { return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs]; }
function* lines(file, maximum, inventory) {
  ordinary(file);
  const fd = fs.openSync(file, 'r'), before = fs.fstatSync(fd), decoder = new StringDecoder('utf8');
  let pending = '';
  try {
    if (before.size > maximum) throw new Error('Mining input exceeds the supported comparison size.');
    const chunk = Buffer.alloc(65536);
    for (let size; (size = fs.readSync(fd, chunk, 0, chunk.length, null));) {
      pending += decoder.write(chunk.subarray(0, size));
      let at;
      while ((at = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, at).replace(/\r$/, ''); pending = pending.slice(at + 1);
        if (!line || Buffer.byteLength(line) > LIMITS.line) throw new Error('Invalid mining journal line.');
        yield JSON.parse(line);
      }
      if (Buffer.byteLength(pending) > LIMITS.line) throw new Error('Oversized mining journal line.');
    }
    pending += decoder.end();
    if (pending.length) throw new Error('Mining journal has an incomplete tail; resume its owner first. No source bytes were repaired.');
    const after = fs.fstatSync(fd), current = ordinary(file);
    if (!isDeepStrictEqual(signature(before), signature(after)) || !isDeepStrictEqual(signature(after), signature(current))) throw new Error('Mining input changed while comparing.');
    inventory.set(file, signature(current));
  } finally { fs.closeSync(fd); }
}
function json(file, inventory) {
  const before = ordinary(file);
  if (before.size > LIMITS.json) throw new Error('Mining JSON exceeds the supported comparison size.');
  const value = JSON.parse(fs.readFileSync(file, 'utf8')), after = ordinary(file);
  if (!isDeepStrictEqual(signature(before), signature(after))) throw new Error('Mining input changed while comparing.');
  inventory.set(file, signature(after)); return value;
}
function tally(histogram, key) { histogram[key] = (histogram[key] || 0) + 1; }
function rootIdentity(row, puzzle = row.puzzle) {
  const profile = row.provenance?.profileHash || puzzle?.provenance?.sourceProfileHash;
  const fen = row.provenance?.fen || puzzle?.fen, color = row.provenance?.solverColor || puzzle?.solverColor;
  if (!hash(profile) || typeof fen !== 'string' || fen.trim().split(/\s+/).length !== 6 || !['w', 'b'].includes(color)) return null;
  return sha(stable([profile, fen.trim().replace(/\s+/g, ' '), color]));
}
function goalIdentity(row) {
  const puzzle = row.puzzle, root = rootIdentity(row);
  if (!root || !object(puzzle?.goal) || !['mate', 'material'].includes(puzzle.goal.type)
    || !integer(puzzle.goal.moves) || puzzle.goal.moves < 1) return null;
  return sha(stable([root, puzzle.goal]));
}
function historyIdentity(row) {
  const goal = goalIdentity(row), puzzle = row.puzzle;
  if (!goal || typeof puzzle?.initialFen !== 'string' || !Array.isArray(puzzle.initialMoves)) return null;
  return sha(stable([goal, puzzle.initialFen, puzzle.initialMoves]));
}
function loadRun(directory) {
  const root = path.resolve(directory); ordinary(root, true); inactive(root);
  const inventory = new Map(), owner = json(path.join(root, 'mining.json'), inventory), { hash: ownerHash, ...payload } = owner;
  if (owner.schemaVersion !== 1 || !hash(ownerHash) || sha(JSON.stringify(payload)) !== ownerHash
    || !object(owner.identity) || !/^levelup-puzzle-mining-v\d+$/.test(owner.identity.format || '')
    || !hash(owner.identity.engineSha256) || !Array.isArray(owner.identity.sources) || !object(owner.settings)) throw new Error('Invalid mining ownership receipt.');
  const summary = { directory: root, label: path.basename(root), ownerHash, settings: owner.settings,
    engineSha256: owner.identity.engineSha256, sourceFingerprint: sha(stable(owner.identity.sources)), createdAt: owner.createdAt,
    candidates: 0, verified: 0, exported: null, missingRootMetadata: 0,
    decisions: histogram(), proofOutcomes: histogram(), proofLimits: histogram(), goals: histogram(), lengths: histogram(), relevance: histogram(),
    proofNodes: 0, proofElapsedMs: 0, timedProofs: 0, proofsWithoutTiming: 0, declaredScreenNodes: 0,
    freshScreenBudgetNodes: 0, relevanceProofNodes: 0, relevanceProofElapsedMs: 0, timedRelevanceProofs: 0,
    sampledGames: null, sampledPositions: null, variantlessPositions: null,
    candidateKinds: histogram(), cachedScreens: 0, pvParentFamilies: 0, verifiedPvParentFamilies: 0 };
  const candidateRoots = new Set(), verifiedGoals = new Set(), verifiedRoots = new Set(), exactHistoryGoals = new Set(), exportedGoals = new Set();
  const ids = new Set(), bank = new Map(), pvFamilies = new Set(), verifiedPvFamilies = new Set();
  const journal = path.join(root, 'candidates.jsonl');
  if (fs.existsSync(journal)) for (const row of lines(journal, LIMITS.journal, inventory)) {
    if (!object(row) || !hash(row.id) || ids.has(row.id) || !['verified', 'rejected', 'duplicate'].includes(row.status)) throw new Error('Invalid or duplicate mining candidate decision.');
    ids.add(row.id); summary.candidates++; tally(summary.decisions, row.reason || row.status);
    const kind = row.provenance?.kind || 'recorded'; tally(summary.candidateKinds, kind);
    if (kind === 'pv' && typeof row.provenance?.parentCandidateId === 'string') pvFamilies.add(row.provenance.parentCandidateId);
    if (row.search?.cached === true) summary.cachedScreens++;
    const position = rootIdentity(row);
    if (position) candidateRoots.add(position); else summary.missingRootMetadata++;
    if (row.search?.nodes !== undefined) {
      if (!integer(row.search.nodes)) throw new Error('Invalid screening node metadata.');
      summary.declaredScreenNodes += row.search.nodes;
      if (row.search.cached !== true) summary.freshScreenBudgetNodes += row.search.nodes;
    }
    if (row.proof) {
      if (!object(row.proof) || typeof row.proof.status !== 'string') throw new Error('Invalid proof metadata.');
      tally(summary.proofOutcomes, `${row.proof.goal || 'unknown'} / ${row.proof.status}`);
      if (row.proof.reason) tally(summary.proofLimits, row.proof.reason);
      if (row.proof.nodes !== undefined && !integer(row.proof.nodes)) throw new Error('Invalid proof node count.');
      if (row.proof.elapsedMs !== undefined && (!Number.isFinite(row.proof.elapsedMs) || row.proof.elapsedMs < 0)) throw new Error('Invalid proof timing.');
      summary.proofNodes += row.proof.nodes || 0;
      if (Number.isFinite(row.proof.elapsedMs)) { summary.proofElapsedMs += row.proof.elapsedMs; summary.timedProofs++; }
      else summary.proofsWithoutTiming++;
    }
    const relevanceProof = row.relevance?.proof || row.puzzle?.relevance?.proof;
    if (relevanceProof) {
      if (!object(relevanceProof) || relevanceProof.nodes !== undefined && !integer(relevanceProof.nodes)
        || relevanceProof.elapsedMs !== undefined && (!Number.isFinite(relevanceProof.elapsedMs) || relevanceProof.elapsedMs < 0)) throw new Error('Invalid relevance proof timing or nodes.');
      summary.relevanceProofNodes += relevanceProof.nodes || 0;
      if (Number.isFinite(relevanceProof.elapsedMs)) { summary.relevanceProofElapsedMs += relevanceProof.elapsedMs; summary.timedRelevanceProofs++; }
      tally(summary.proofOutcomes, `relevance / ${relevanceProof.status || 'unknown'}`);
      if (relevanceProof.reason) tally(summary.proofLimits, `relevance / ${relevanceProof.reason}`);
    }
    if (row.status === 'verified') {
      const puzzle = row.puzzle, goal = goalIdentity(row), history = historyIdentity(row);
      if (!object(puzzle) || typeof puzzle.id !== 'string' || !goal || !['exclusive', 'ordinary'].includes(puzzle.relevance?.classification)
        || row.provenance?.fen && row.provenance.fen !== puzzle.fen
        || row.provenance?.solverColor && row.provenance.solverColor !== puzzle.solverColor
        || row.provenance?.profileHash && puzzle.provenance?.sourceProfileHash && row.provenance.profileHash !== puzzle.provenance.sourceProfileHash
        || bank.has(puzzle.id)) throw new Error('Invalid verified mining puzzle metadata.');
      summary.verified++; verifiedGoals.add(goal); verifiedRoots.add(position);
      if (history) exactHistoryGoals.add(history);
      bank.set(puzzle.id, sha(stable(puzzle)));
      if (kind === 'pv' && typeof row.provenance?.parentCandidateId === 'string') verifiedPvFamilies.add(row.provenance.parentCandidateId);
      tally(summary.goals, puzzle.goal.type); tally(summary.lengths, `${puzzle.goal.type} / ${puzzle.goal.moves}`);
      tally(summary.relevance, puzzle.relevance.classification);
    }
  }
  const samplingFile = path.join(root, 'sampling.jsonl');
  if (fs.existsSync(samplingFile)) {
    summary.sampledGames = 0; summary.sampledPositions = 0; summary.variantlessPositions = 0;
    const sampled = new Set();
    for (const row of lines(samplingFile, LIMITS.journal, inventory)) {
      const sample = row.sampling;
      if (!object(row) || row.schemaVersion !== 1 || row.ownerHash !== ownerHash || typeof row.miningGameId !== 'string'
        || sampled.has(row.miningGameId) || !object(sample)
        || !['positionsSeen', 'eligiblePositions', 'variantlessPositions', 'selectedPositions'].every(key => integer(sample[key]))
        || sample.positionsSeen !== sample.eligiblePositions + sample.variantlessPositions
        || sample.selectedPositions > sample.eligiblePositions) throw new Error('Invalid sampling ownership or coverage metadata.');
      sampled.add(row.miningGameId); summary.sampledGames++; summary.sampledPositions += sample.selectedPositions;
      summary.variantlessPositions += sample.variantlessPositions;
    }
  }
  const packFile = path.join(root, 'puzzles.json');
  if (fs.existsSync(packFile)) {
    const pack = json(packFile, inventory);
    if (pack.schemaVersion !== 1 || pack.format !== 'levelup-puzzle-pack' || !Array.isArray(pack.puzzles) || pack.puzzles.length > 1000) throw new Error('Invalid exported puzzle pack.');
    const packed = new Set();
    for (const puzzle of pack.puzzles) {
      if (!object(puzzle) || typeof puzzle.id !== 'string' || packed.has(puzzle.id) || bank.get(puzzle.id) !== sha(stable(puzzle))) throw new Error('Exported pack is not a subset of its verified bank.');
      packed.add(puzzle.id); exportedGoals.add(goalIdentity({ puzzle }));
    }
    summary.exported = pack.puzzles.length;
  }
  inactive(root);
  for (const [file, expected] of inventory) if (!isDeepStrictEqual(signature(ordinary(file)), expected)) throw new Error('Mining input changed while comparing.');
  return { ...summary, pvParentFamilies: pvFamilies.size, verifiedPvParentFamilies: verifiedPvFamilies.size,
    distinctCandidateRoots: candidateRoots.size, distinctVerifiedGoals: verifiedGoals.size,
    candidateRoots, verifiedRoots, verifiedGoals, exactHistoryGoals, exportedGoals };
}
const overlap = (a, b) => ({ common: [...a].filter(key => b.has(key)).length,
  onlyA: [...a].filter(key => !b.has(key)).length, onlyB: [...b].filter(key => !a.has(key)).length });
function compareRuns(runs) {
  if (!Array.isArray(runs) || runs.length < 2 || new Set(runs.map(row => fs.realpathSync(row.directory))).size !== runs.length) throw new Error('Choose at least two distinct mining runs.');
  const comparisons = [];
  for (let a = 0; a < runs.length; a++) for (let b = a + 1; b < runs.length; b++) comparisons.push({ a, b,
    sameGamesAndSources: runs[a].sourceFingerprint === runs[b].sourceFingerprint,
    sameAnalysisEngine: runs[a].engineSha256 === runs[b].engineSha256,
    candidateRoots: overlap(runs[a].candidateRoots, runs[b].candidateRoots),
    verifiedGoals: overlap(runs[a].verifiedGoals, runs[b].verifiedGoals),
    exactHistoryGoals: overlap(runs[a].exactHistoryGoals, runs[b].exactHistoryGoals),
    exportedGoals: runs[a].exported === null || runs[b].exported === null ? null : overlap(runs[a].exportedGoals, runs[b].exportedGoals),
    oldVerifiedRootsReexamined: [...runs[a].verifiedRoots].filter(key => runs[b].candidateRoots.has(key)).length,
    oldVerifiedRootsNotExamined: [...runs[a].verifiedRoots].filter(key => !runs[b].candidateRoots.has(key)).length,
  });
  return { format: 'levelup-puzzle-mining-comparison-001', runs, comparisons };
}
function render(report) {
  const lines = ['# Puzzle mining comparison', '',
    'This reads saved decisions and certificates; it does not rerun verification or assign puzzle quality ratings. Compare human interest, clarity and difficulty by playtesting. Longer solutions are not automatically better.', '',
    '| Run | Candidates | Distinct roots | Verified bank | Exported pack | Main proof seconds | Relevance proof seconds | Fresh screen node budgets |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const row of report.runs) lines.push(`| ${escape(row.label)} | ${row.candidates} | ${row.distinctCandidateRoots} | ${row.verified} | ${row.exported ?? 'not saved'} | ${(row.proofElapsedMs / 1000).toFixed(2)} | ${(row.relevanceProofElapsedMs / 1000).toFixed(2)} | ${row.freshScreenBudgetNodes} |`);
  lines.push('', 'Recorded proof timing excludes screening, loading and other overhead; relevance proof timing is separate when recorded. It is not total run time. Fresh screening totals are declared node budgets, not measured visited nodes; reused screens consume no fresh screening budget. Bank puzzles remain saved even when rounded relevance quotas keep them out of the exported pack.', '',
    '## Overlap', '',
    '| A / B | Same source receipts | Same engine | Candidate roots common / A only / B only | Verified goals common / A only / B only | Exact-history goals common | Exported goals common |',
    '| --- | --- | --- | --- | --- | ---: | ---: |');
  const show = value => `${value.common} / ${value.onlyA} / ${value.onlyB}`;
  for (const row of report.comparisons) lines.push(`| ${escape(report.runs[row.a].label)} / ${escape(report.runs[row.b].label)} | ${row.sameGamesAndSources ? 'yes' : 'no'} | ${row.sameAnalysisEngine ? 'yes' : 'no'} | ${show(row.candidateRoots)} | ${show(row.verifiedGoals)} | ${row.exactHistoryGoals.common} | ${row.exportedGoals?.common ?? 'not saved'} |`);
  lines.push('', 'Root matches use the exact profile, full FEN and solver color; verified matches also require the same goal. Exact-history matches additionally retain the starting FEN and complete pre-root move list. Candidate IDs and display titles are not used for overlap.', '',
    'Changes to solution bounds can change which positions are sampled. A missing old puzzle is not a failed reproduction when its root was never reexamined; time/node limits and different analysis budgets can also change acceptance.', '');
  for (const row of report.comparisons) lines.push(`${escape(report.runs[row.a].label)} → ${escape(report.runs[row.b].label)}: ${row.oldVerifiedRootsReexamined} earlier verified roots reexamined; ${row.oldVerifiedRootsNotExamined} absent from the later candidate sample.`, '');
  for (const row of report.runs) {
    lines.push(`## ${escape(row.label)}`, '', `Owner: \`${row.ownerHash}\`. Requested moves: ${row.settings.minMoves}–${row.settings.maxMoves}; screen: ${row.settings.nodes} nodes; proof: ${row.settings.proofNodes} nodes / ${row.settings.proofMs === 0 ? 'no wall-clock proof cap' : row.settings.proofMs + ' ms'}.`, '',
      `Sampling receipts: ${row.sampledGames ?? 'not recorded'} games, ${row.sampledPositions ?? 'not recorded'} selected positions, ${row.variantlessPositions ?? 'not recorded'} variant-free positions excluded. ${row.missingRootMetadata} decisions lack complete root metadata; ${row.proofsWithoutTiming} proof records lack timing.`, '',
      `${row.cachedScreens} screen results reused from cache. PV candidates cover ${row.pvParentFamilies} parent families; ${row.verifiedPvParentFamilies} families yield verified puzzles. Several positions in one continuation can represent the same tactical idea.`, '',
      `Recorded proof nodes: ${row.proofNodes} main / ${row.relevanceProofNodes} relevance.`, '',
      '| Diagnostic | Count |', '| --- | ---: |');
    for (const [group, values] of [['Candidate kind', row.candidateKinds], ['Verified goal / moves', row.lengths], ['Relevance', row.relevance], ['Decision', row.decisions], ['Proof outcome', row.proofOutcomes], ['Proof reason', row.proofLimits]]) {
      for (const [key, count] of Object.entries(values).sort(([a], [b]) => a.localeCompare(b))) lines.push(`| ${escape(group)}: ${escape(key)} | ${count} |`);
    }
    lines.push('');
  }
  return lines.join('\n') + '\n';
}
function writeOutsideRuns(runs, selected, content) {
  const out = path.resolve(selected); let ancestor = path.dirname(out);
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const destination = path.join(fs.realpathSync(ancestor), path.relative(ancestor, out));
  for (const run of runs) {
    const root = fs.realpathSync(run.directory);
    if (destination === root || destination.startsWith(root + path.sep)) throw new Error('Comparison output must be outside every mining run.');
  }
  if (fs.existsSync(out) && ordinary(out).nlink > 1) throw new Error('Refusing to replace linked comparison output.');
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, content); return out;
}
module.exports = { LIMITS, stable, rootIdentity, goalIdentity, historyIdentity, loadRun, compareRuns, render, writeOutsideRuns };
