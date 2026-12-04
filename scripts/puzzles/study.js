'use strict';

// Controlled follow-ups live separately from mining.js so an active v2 run
// retains its code fingerprints and can still resume after this feature ships.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { acquireLock } = require('../balance/storage');
const { renameWithRetrySync } = require('../balance/files');
const { UciEngine } = require('../balance/uci');
const miner = require('./mining');
const { sourceReceipt, snapshotFor } = require('./generate');
const { nativeParity, mismatchMessage } = require('./native-parity');
const { proveMate } = require('./mate-proof');
const { proveMaterial } = require('./material-proof');
const { classifyVariantRelevance } = require('./variant-relevance');
const { loadBaseline } = require('./study-inputs');
const { harvestPvCandidates, distributePvCandidates } = require('./pv-candidates');
const model = require('../../src/puzzle-data');
const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-puzzle-mining-v3';
const EXTRA_FILES = ['scripts/study-puzzles.js', 'scripts/puzzles/study.js', 'scripts/puzzles/study-inputs.js', 'scripts/puzzles/pv-candidates.js'];
const FILES = new Set(['mining.json', 'candidates.jsonl', 'nominations.json', 'puzzles.json', 'mining-report.md',
  'native-rules-mismatch.json', '.puzzle-mining.lock', '.puzzle-mining.lock.reclaim']);
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function ordinary(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Use ordinary puzzle-study files and directories.');
}
function atomic(file, value) {
  if (fs.existsSync(file)) ordinary(file);
  const temp = `${file}.${randomUUID()}.tmp`; let fd;
  try {
    fd = fs.openSync(temp, 'wx'); fs.writeFileSync(fd, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
    fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined; renameWithRetrySync(temp, file);
  } finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function outputDirectory(out, sources, baseline, resume) {
  const root = path.resolve(out); let ancestor = root;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const canonical = path.join(fs.realpathSync(ancestor), path.relative(ancestor, root));
  for (const input of [...sources.map(source => source.root), baseline.directory]) {
    const source = fs.realpathSync(input);
    if (canonical === source || canonical.startsWith(source + path.sep) || source.startsWith(canonical + path.sep)) {
      throw new Error('Puzzle-study output must be separate from its baseline and source games.');
    }
  }
  if (!fs.existsSync(root)) { if (resume) throw new Error('The puzzle study does not exist.'); fs.mkdirSync(root, { recursive: true }); }
  ordinary(root, true);
  for (const name of fs.readdirSync(root)) {
    ordinary(path.join(root, name));
    const temporary = /^(?:puzzles\.json|mining-report\.md|nominations\.json|native-rules-mismatch\.json)\.[a-f0-9-]{36}\.tmp$/.test(name);
    const recovered = /^recovered-tail-[a-f0-9]{64}\.bin$/.test(name);
    if (!resume || !FILES.has(name) && !temporary && !recovered) throw new Error('Use a new output folder or resume its original puzzle study.');
  }
  return root;
}
function studySettings(baseline, supplied = {}) {
  const value = { ...baseline.owner.settings, mode: 'roots', minMoves: 1, maxMoves: 5,
    limitRoots: 0, pvPositions: 240, pvMaxPlies: 12, pvPerRoot: 2, pvPerGame: 4, ...supplied };
  if (!['roots', 'pv'].includes(value.mode) || !Number.isInteger(value.minMoves) || !Number.isInteger(value.maxMoves)
    || value.minMoves < 1 || value.maxMoves < value.minMoves || value.maxMoves > 5
    || !Number.isSafeInteger(value.proofNodes) || value.proofNodes < 1 || value.proofNodes > 10000000
    || !Number.isSafeInteger(value.proofMs) || value.proofMs < 0 || value.proofMs > 600000
    || !Number.isSafeInteger(value.limitRoots) || value.limitRoots < 0
    || !Number.isSafeInteger(value.pvPositions) || value.pvPositions < 1 || value.pvPositions > 10000
    || !Number.isInteger(value.pvMaxPlies) || value.pvMaxPlies < 1 || value.pvMaxPlies > 32
    || !Number.isInteger(value.pvPerRoot) || value.pvPerRoot < 1 || value.pvPerRoot > 8
    || !Number.isInteger(value.pvPerGame) || value.pvPerGame < 1 || value.pvPerGame > 64) throw new Error('Invalid controlled puzzle-study limits.');
  return value;
}
function readJournal(root, ownerHash) {
  const file = path.join(root, 'candidates.jsonl'); if (!fs.existsSync(file)) return [];
  ordinary(file); const bytes = fs.readFileSync(file), boundary = bytes.lastIndexOf(10) + 1;
  if (boundary < bytes.length) {
    const tail = bytes.subarray(boundary), backup = path.join(root, `recovered-tail-${sha(tail)}.bin`);
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, tail, { flag: 'wx' });
    else { ordinary(backup); if (!fs.readFileSync(backup).equals(tail)) throw new Error('Study tail backup changed.'); }
    fs.truncateSync(file, boundary);
  }
  const rows = bytes.subarray(0, boundary).toString('utf8').split('\n').filter(Boolean).map(JSON.parse), ids = new Set();
  for (const row of rows) {
    const { hash, ...body } = row;
    if (hash !== sha(body) || row.studyOwnerHash !== ownerHash || !/^[a-f0-9]{64}$/.test(row.id || '') || ids.has(row.id)
      || !['verified', 'rejected', 'duplicate'].includes(row.status)
      || !['recorded', 'pv'].includes(row.provenance?.kind)
      || row.status === 'verified' && (!row.puzzle || !['exclusive', 'ordinary'].includes(row.puzzle.relevance?.classification)
        || row.puzzle.fen !== row.provenance.fen || row.puzzle.solverColor !== row.provenance.solverColor
        || row.puzzle.initialFen !== row.provenance.initialFen
        || !isDeepStrictEqual(row.puzzle.initialMoves, row.provenance.initialMoves))) throw new Error('Invalid controlled-study candidate journal.');
    ids.add(row.id);
  }
  return rows;
}
function provenance(candidate) {
  const { game } = candidate, { context, record } = game;
  return JSON.parse(JSON.stringify({ miningGameId: game.id, runId: context.identity.runId, stageKey: context.identity.stageKey,
    cohort: context.identity.cohort, gameId: record.id, attempt: record.attempt,
    profileHash: context.profile.hash, registryHash: context.profile.registryHash,
    sourceEngineSha256: context.identity.engineSha256, openingId: record.openingId,
    kind: candidate.kind, parentCandidateId: candidate.parentId || candidate.id,
    sourcePly: candidate.sourcePly ?? candidate.ply, ply: candidate.ply,
    pvPrefix: candidate.pvPrefix || [], initialFen: record.startFen, initialMoves: candidate.initialMoves,
    fen: candidate.fen, solverColor: candidate.solverColor }));
}
function familyRows(rows) {
  const families = new Set();
  return rows.filter(row => {
    if (row.status !== 'verified') return false;
    const family = row.provenance.parentCandidateId;
    if (families.has(family)) return false;
    families.add(family); return true;
  });
}
function renderReport(owner, rows, rootCount, nominationCount, stopped, mix) {
  const counts = kind => rows.filter(row => row.provenance.kind === kind);
  const verified = kind => counts(kind).filter(row => row.status === 'verified').length;
  const reasons = new Map(), lengths = new Map(); let nodes = 0, ms = 0;
  for (const row of rows) {
    const reason = row.proof?.reason || row.reason || row.status; reasons.set(reason, (reasons.get(reason) || 0) + 1);
    nodes += row.proof?.nodes || 0; ms += row.proof?.elapsedMs || 0;
    if (row.puzzle) { const key = `${row.puzzle.goal.type} / ${row.puzzle.goal.moves} moves`;
      lengths.set(key, (lengths.get(key) || 0) + 1); }
  }
  return ['# Controlled puzzle follow-up', '', `${stopped ? 'Paused' : 'Completed or in progress'}; mode: ${owner.settings.mode}.`, '',
    `${counts('recorded').length}/${rootCount} frozen recorded roots examined; ${counts('pv').length}/${nominationCount} PV nominations examined.`, '',
    `Verified bank: ${verified('recorded')} recorded-root puzzles and ${verified('pv')} continuation puzzles. Exported pack: ${mix.puzzles.length}/${owner.settings.maxPuzzles}.`, '',
    `The pack keeps at most one puzzle per parent root before applying the rounded ${owner.settings.variantShare}% relevance mixture. All verified alternatives remain in the bank. More puzzles or longer solutions do not establish higher human quality.`, '',
    `Bounds: ${owner.settings.minMoves}–${owner.settings.maxMoves} solver moves; ${owner.settings.proofNodes} proof visits; ${owner.settings.proofMs === 0 ? 'node-only proof mode (no wall-clock proof cap)' : owner.settings.proofMs + ' ms per proof'}. Native engine watchdogs remain enabled.`, '',
    'The frozen recorded-root quota is evaluated first. Mate-PV descendants use a separate fair budget, retain the actual history plus their explicitly labeled analysis continuation, and receive fresh screening and full uniqueness/relevance verification. Source games and the baseline are read only.', '',
    `Main-proof work: ${nodes} visited nodes and ${(ms / 1000).toFixed(2)} seconds. Root screening is reused only from the matching frozen engine/source baseline. Counterfactual verification has its own equal limits.`, '',
    '| Verified goal | Count |', '| --- | ---: |', ...[...lengths].map(([key, count]) => `| ${key} | ${count} |`), '',
    '| Decision / proof limit | Count |', '| --- | ---: |', ...[...reasons].map(([key, count]) => `| ${String(key).replace(/\|/g, '\\|')} | ${count} |`), '',
    'Compare verified banks, overlap, distinct parent roots and proof cost using puzzles:compare. Review the exported puzzles by hand for interest, clarity and repetition.', ''].join('\n');
}
async function study({ sources, baselineDirectory, out, resume = false, settings: supplied = {}, enginePath,
  createGame, signal, log = console.log, Engine = UciEngine, baselineLoader = loadBaseline,
  mateProof = proveMate, materialProof = proveMaterial, classify = classifyVariantRelevance,
  derive = model.derivePuzzlePieces, validate = model.validatePuzzlePack } = {}) {
  if (!sources?.length || typeof createGame !== 'function') throw new Error('A study needs exact source games and a trusted replay factory.');
  sources.forEach(source => source.verify());
  const baseline = await baselineLoader({ directory: baselineDirectory, sources, enginePath });
  const root = outputDirectory(out, sources, baseline, resume);
  const identity = { format: FORMAT, baselineHash: baseline.baselineHash, baselineOwnerHash: baseline.owner.hash,
    engineSha256: sha(fs.readFileSync(enginePath)), sources: sourceReceipt(sources),
    analysis: [...new Set([...miner.ANALYSIS_FILES, ...EXTRA_FILES])].map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
    privateRules: baseline.owner.identity.privateRules };
  let owner, settings;
  if (resume) {
    ordinary(path.join(root, 'mining.json')); owner = json(path.join(root, 'mining.json')); const { hash, ...payload } = owner;
    if (owner.schemaVersion !== 1 || hash !== sha(payload) || !isDeepStrictEqual(owner.identity, identity) || Object.keys(supplied).length) {
      throw new Error('Study baseline, engine, code or ownership changed; preserve this output and use its original settings.');
    }
    settings = studySettings(baseline, owner.settings);
    if (!isDeepStrictEqual(settings, owner.settings)) throw new Error('Controlled study settings changed.');
  } else {
    settings = studySettings(baseline, supplied);
    const payload = { schemaVersion: 1, runId: randomUUID(), identity, settings, createdAt: new Date().toISOString() };
    owner = { ...payload, hash: sha(payload) };
  }
  const roots = settings.limitRoots ? baseline.roots.slice(0, settings.limitRoots) : baseline.roots;
  const unlock = acquireLock(root, owner.hash, '.puzzle-mining.lock');
  let rows = [], engine, activeProfile, activeRules, temporary, stopped = false, nominations = [], journalValidated = false;
  const verifyInputs = () => { sources.forEach(source => source.verify()); baseline.verify(); };
  function exportState() {
    verifyInputs(); const families = familyRows(rows); let mix = miner.selectMix(families, settings.variantShare, settings.maxPuzzles);
    function construct(selected) {
      const profiles = {}; for (const puzzle of selected.puzzles) profiles[puzzle.variant] = model.getProfileSnapshot(puzzle.variant);
      const pack = { schemaVersion: 1, format: model.FORMAT, profiles, puzzles: selected.puzzles,
        mining: { requestedVariantShare: settings.variantShare, actualVariantShare: selected.actualShare,
          selected: selected.selected, available: selected.available, target: settings.maxPuzzles,
          experiment: 'frozen-roots-and-bounded-pv', familyCap: 1 } };
      return { pack, content: JSON.stringify(pack, null, 2) + '\n' };
    }
    let built = construct(mix);
    while (Buffer.byteLength(built.content) > model.MAX_PACK_BYTES && mix.puzzles.length) {
      mix = miner.selectMix(families, settings.variantShare, mix.puzzles.length - 1); built = construct(mix);
    }
    if (Buffer.byteLength(built.content) > model.MAX_PACK_BYTES) throw new Error('Study pack metadata exceeds the viewer limit.');
    validate(built.pack); atomic(path.join(root, 'puzzles.json'), built.content);
    atomic(path.join(root, 'mining-report.md'), renderReport(owner, rows, roots.length, nominations.length, stopped, mix));
    return built.pack;
  }
  async function activate(candidate) {
    const { context } = candidate.game;
    if (activeProfile !== context.profile.hash) {
      await engine?.close(); engine = undefined;
      activeRules = await context.rulesFactory({ profile: context.profile }); snapshotFor(context.profile);
      const ini = path.join(temporary, context.profile.variant + '.ini'); fs.writeFileSync(ini, context.profile.config);
      engine = new Engine({ path: enginePath, variantPath: ini, variant: context.profile.variant,
        options: { skill: 20, threads: 1, hash: 32, timeoutMs: settings.timeoutMs } });
      await engine.start({ signal }); activeProfile = context.profile.hash;
    }
  }
  async function processCandidate(candidate, cached) {
    await activate(candidate); const { game } = candidate, { context, record } = game;
    const row = { id: candidate.id, positionKey: candidate.key, status: 'rejected', provenance: provenance(candidate) };
    const native = await engine.perft({ fen: candidate.fen, signal }), board = activeRules.createBoard(candidate.fen);
    try {
      const parity = nativeParity({ nativeMoves: native, archivedMoves: board.moves(), fen: candidate.fen, profileHash: context.profile.hash });
      if (!parity.equal) {
        const file = path.join(root, 'native-rules-mismatch.json');
        atomic(file, { ...parity, candidateId: candidate.id, gameId: record.id, initialMoves: candidate.initialMoves });
        throw new Error(mismatchMessage({ ...parity, gameId: record.id, ply: candidate.ply }, file));
      }
    } finally { board.dispose(); }
    if (cached) row.search = { ...cached, cached: true, baselineOwnerHash: baseline.owner.hash };
    else {
      const search = await engine.search({ fen: record.startFen, moves: candidate.initialMoves, nodes: settings.nodes, signal });
      const info = search.scoreInfo || search.info;
      row.search = { score: info?.score, pv: info?.pv || [], nodes: settings.nodes, move: search.move, cached: false };
    }
    const { score, pv = [] } = row.search;
    const base = { rules: activeRules, profile: context.profile, initialFen: record.startFen,
      initialMoves: candidate.initialMoves, fen: candidate.fen, solverColor: candidate.solverColor,
      minMoves: settings.minMoves, maxMoves: settings.maxMoves, nodeLimit: settings.proofNodes,
      timeLimitMs: settings.proofMs === 0 ? Number.MAX_SAFE_INTEGER : settings.proofMs,
      preferredMoves: row.search.move ? [row.search.move] : [], pv: pv.slice(0, 32), signal };
    let proof, goal, proofGoal;
    if (settings.goals.includes('mate') && score?.type === 'mate' && !score.bound && score.value > 0 && score.value <= settings.maxMoves) {
      proofGoal = 'mate'; proof = await mateProof(base); if (proof.status === 'proved') goal = { type: 'mate', moves: proof.moves };
    } else if (settings.goals.includes('material') && score?.type === 'cp' && !score.bound
      && miner.hasTacticalPv({ ...candidate, rules: activeRules }, pv, settings.maxMoves * 2)) {
      proofGoal = 'material'; proof = await materialProof({ ...base, minimumGain: settings.minimumGain, settlePlies: settings.settlePlies });
      if (proof.status === 'proved') goal = proof.goal;
    }
    row.reason = proof?.status || 'no-tactical-screen';
    if (proof) row.proof = miner.proofReceipt(proof, proofGoal, settings);
    if (goal) {
      const puzzle = { id: `mined-${sha([context.profile.hash, candidate.fen, goal, proof.solution]).slice(0, 24)}`,
        title: goal.type === 'mate' ? `Mate in ${goal.moves}` : `Win at least ${goal.minimumGain / 100} material points`,
        variant: context.profile.variant, initialFen: record.startFen, initialMoves: candidate.initialMoves,
        fen: candidate.fen, solverColor: candidate.solverColor, goal, solution: proof.solution,
        provenance: { kind: 'panel', runId: context.identity.runId, stageKey: context.identity.stageKey,
          cohort: context.identity.cohort, gameId: record.id, attempt: record.attempt, ply: candidate.ply,
          sourceProfileHash: context.profile.hash, sourceRegistryHash: context.profile.registryHash,
          sourceEngineSha256: context.identity.engineSha256, analysisEngineSha256: identity.engineSha256,
          searchNodes: settings.nodes, proof, openingId: record.openingId,
          ...(candidate.kind === 'pv' ? { continuation: { kind: 'engine-principal-variation',
            parentCandidateId: candidate.parentId, sourcePly: candidate.sourcePly, pvPrefix: candidate.pvPrefix } } : {}) } };
      if (miner.certificateExceedsLimit(puzzle)) row.reason = 'certificate-tree-limit';
      else {
        puzzle.pieces = await derive(puzzle, { createGame });
        puzzle.relevance = await classify({ puzzle, profile: context.profile, rulesFactory: context.rulesFactory,
          nodeLimit: settings.proofNodes, timeLimitMs: base.timeLimitMs, signal });
        row.relevance = puzzle.relevance;
        if (['exclusive', 'ordinary'].includes(puzzle.relevance.classification)) {
          row.status = 'verified'; row.reason = 'verified'; row.puzzle = puzzle;
        } else row.reason = 'unknown-variant-relevance';
      }
    }
    return row;
  }
  try {
    if (!resume) fs.writeFileSync(path.join(root, 'mining.json'), JSON.stringify(owner, null, 2) + '\n', { flag: 'wx' });
    rows = readJournal(root, owner.hash); const done = new Map(rows.map(row => [row.id, row])), positions = new Set(rows.map(row => row.positionKey));
    const allowedRoots = new Map(roots.map(candidate => [candidate.id, candidate]));
    for (const row of rows.filter(row => row.provenance.kind === 'recorded')) {
      const candidate = allowedRoots.get(row.id);
      if (!candidate || row.positionKey !== candidate.key || !isDeepStrictEqual(row.provenance, provenance(candidate))
        || row.search && !isDeepStrictEqual(row.search, { ...candidate.baselineRow.search,
          cached: true, baselineOwnerHash: baseline.owner.hash })) throw new Error('A saved study root differs from the baseline.');
    }
    if (settings.mode === 'roots' && rows.some(row => row.provenance.kind === 'pv')) throw new Error('A recorded-roots study cannot contain PV continuations.');
    if (settings.mode === 'pv') {
      // Freeze nominations from baseline screens before exporting any resumed
      // row. A copied continuation must never reach the pack before validation.
      const proposed = [], rootKeys = new Set(roots.map(candidate => candidate.key));
      for (const candidate of roots) {
        if (signal?.aborted) throw Object.assign(new Error('Puzzle study paused.'), { name: 'AbortError' });
        const search = candidate.baselineRow.search; if (!search) continue;
        const rules = await candidate.game.context.rulesFactory({ profile: candidate.game.context.profile });
        proposed.push(...harvestPvCandidates({ parent: candidate, game: candidate.game, rules, pv: search.pv, score: search.score,
          minMoves: settings.minMoves, maxMoves: settings.maxMoves, maxPlies: settings.pvMaxPlies,
          maxCandidates: settings.pvPerRoot }).filter(child => !rootKeys.has(child.key)));
      }
      nominations = distributePvCandidates(proposed, settings.pvPositions, settings.pvPerGame);
      const nominationReceipt = { baselineHash: baseline.baselineHash, candidates: nominations.map(candidate => ({
        id: candidate.id, parentId: candidate.parentId, sourcePly: candidate.sourcePly, pvPrefix: candidate.pvPrefix,
        fen: candidate.fen, solverColor: candidate.solverColor, initialMoves: candidate.initialMoves,
      })) };
      const file = path.join(root, 'nominations.json');
      if (fs.existsSync(file)) { ordinary(file); if (!isDeepStrictEqual(json(file), nominationReceipt)) throw new Error('PV nominations changed.'); }
      else atomic(file, nominationReceipt);
      const candidates = new Map(nominations.map(candidate => [candidate.id, candidate]));
      for (const row of rows.filter(row => row.provenance.kind === 'pv')) {
        const candidate = candidates.get(row.id);
        if (!candidate || row.positionKey !== candidate.key || !isDeepStrictEqual(row.provenance, provenance(candidate))) throw new Error('Saved PV continuation differs from its nomination.');
      }
    }
    journalValidated = true;
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-puzzle-study-'));
    log(`Frozen roots: ${roots.length}; mode ${settings.mode}. Recorded screens are reused; all proof checks run again.`);
    if (settings.proofMs === 0) log('Node-only proof mode: individual proofs can take a long time; Ctrl+C remains available.');
    let sinceReport = 0;
    async function visit(candidate, cached) {
      if (done.has(candidate.id)) return;
      if (signal?.aborted) throw Object.assign(new Error('Puzzle study paused.'), { name: 'AbortError' });
      log(`Study ${candidate.kind} candidate ${done.size + 1}: ${candidate.game.record.id}, ${candidate.kind === 'pv' ? `source ply ${candidate.sourcePly} + ${candidate.pvPrefix.length} analysis plies` : `ply ${candidate.ply}`}.`);
      const row = positions.has(candidate.key)
        ? { id: candidate.id, positionKey: candidate.key, status: 'duplicate', reason: 'duplicate-position', provenance: provenance(candidate) }
        : await processCandidate(candidate, cached);
      const body = { ...row, studyOwnerHash: owner.hash }, saved = { ...body, hash: sha(body) }, fd = fs.openSync(path.join(root, 'candidates.jsonl'), 'a');
      try { fs.writeFileSync(fd, JSON.stringify(saved) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      rows.push(saved); done.set(saved.id, saved); positions.add(saved.positionKey);
      if (row.status === 'verified' || ++sinceReport >= 20) {
        const pack = exportState(); sinceReport = 0;
        if (row.status === 'verified') log(`Verified ${row.puzzle.goal.type} (${row.puzzle.relevance.classification}); pack ${pack.puzzles.length}, bank ${rows.filter(item => item.status === 'verified').length}.`);
      }
    }
    exportState();
    for (const candidate of roots) await visit(candidate, candidate.baselineRow.search);
    if (settings.mode === 'pv') {
      log(`PV phase: ${nominations.length} separately budgeted candidates across source games.`);
      for (const candidate of nominations) await visit(candidate);
    } else if (rows.some(row => row.provenance.kind === 'pv')) throw new Error('A recorded-roots study cannot contain PV continuations.');
    const pack = exportState(); log(`Finished controlled study: ${rows.length} decisions; ${pack.puzzles.length} exported puzzles.`);
    return { out: root, rows, pack, stopped: false };
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
    stopped = true; const pack = journalValidated ? exportState() : undefined; log('Study paused safely; resume its original settings.');
    return { out: root, rows, pack, stopped: true };
  } finally {
    try { await engine?.close(); } finally {
      try { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); } finally { unlock(); }
    }
  }
}
module.exports = { FORMAT, FILES, EXTRA_FILES, sha, studySettings, readJournal, provenance, familyRows, renderReport, study };
