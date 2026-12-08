'use strict';

// Verification is deliberately separate from the receipt-pinned screening
// experiment. Native scores nominate; exhaustive bounded rules decide.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { validateEvidence } = require('./multipv-evidence');
const wide = require('./multipv-wide');
const { proveMateLine } = require('./mate-proof-line');
const { proveMaterial } = require('./material-proof');
const { classifyVariantRelevance, createOrdinaryRules } = require('./variant-relevance');
const rescue = require('../../src/puzzle-rescue');
const model = require('../../src/puzzle-tactics-data');
const { pieceMap, pocketLetters } = require('../../src/profile-fen');
const { acquireLock } = require('../balance/storage');
const { renameWithRetrySync } = require('../balance/files');
const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-multipv-verification-v1';
const DEFAULTS = Object.freeze({ goals: ['mate', 'material', 'rescue'], maxMoves: 2,
  proofNodes: 25000, proofMs: 0, minimumGain: 200, rescueShare: 20 });
const FILES = ['scripts/puzzle-multipv-verify.js', 'scripts/puzzles/multipv-verify.js',
  'scripts/puzzles/multipv-evidence.js', 'scripts/puzzles/mate-proof-line.js',
  'scripts/puzzle-multipv-wide.js', 'scripts/puzzles/multipv-wide.js',
  'scripts/puzzles/mate-proof.js', 'scripts/puzzles/material-proof.js', 'scripts/puzzles/variant-relevance.js',
  'scripts/balance/grant-gating.js', 'scripts/balance/storage.js', 'scripts/balance/files.js',
  'src/profile-fen.js', 'src/gated-fen.js', 'src/design-options.js', 'src/design-catalog.js',
  'src/puzzle-rescue.js', 'src/puzzle-tactics-data.js', 'src/puzzle-data.js',
  'src/puzzle-played-line.js', 'dist/rules-node.cjs', 'dist/balance-rules.cjs'];
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
function validateSettings(s) {
  if (!s || Object.keys(s).sort().join(',') !== Object.keys(DEFAULTS).sort().join(',')
    || !Array.isArray(s.goals) || !s.goals.length || new Set(s.goals).size !== s.goals.length
    || s.goals.some(goal => !DEFAULTS.goals.includes(goal))
    || !Number.isSafeInteger(s.maxMoves) || s.maxMoves < 1 || s.maxMoves > 3
    || !Number.isSafeInteger(s.proofNodes) || s.proofNodes < 1 || s.proofNodes > 1000000
    || !Number.isSafeInteger(s.proofMs) || s.proofMs < 0 || s.proofMs > 3600000
    || !Number.isSafeInteger(s.minimumGain) || s.minimumGain < 1 || s.minimumGain > 10000
    || !Number.isSafeInteger(s.rescueShare) || s.rescueShare < 0 || s.rescueShare > 50) throw new Error('Invalid bounded verification settings; see --help.');
}
function atomic(out, name, content) {
  const file = path.join(out, name), temporary = path.join(out, `.${name}.${randomUUID()}.tmp`);
  if (fs.existsSync(file) && (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink())) throw new Error('Refusing a linked verification output.');
  let fd;
  try { fd = fs.openSync(temporary, 'wx'); fs.writeFileSync(fd, content); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined; renameWithRetrySync(temporary, file); }
  finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function loadProbe(directory) {
  const root = fs.realpathSync(directory), bytes = {};
  const wideInput = fs.existsSync(path.join(root, 'wide.json'));
  if (wideInput && fs.existsSync(path.join(root, 'probe.json'))) throw new Error('Ambiguous screening directory.');
  const verify = () => {
    if (['.multipv-probe.lock', '.multipv-probe.lock.reclaim', '.multipv-wide.lock', '.multipv-wide.lock.reclaim'].some(name => fs.existsSync(path.join(root, name)))) throw new Error('Stop the screening probe before verification.');
    for (const [name, buffer] of Object.entries(bytes)) if (!fs.readFileSync(path.join(root, name)).equals(buffer)) throw new Error('Screening inputs changed during verification.');
  };
  for (const name of [wideInput ? 'wide.json' : 'probe.json', 'report.json', 'positions.jsonl']) {
    const file = path.join(root, name);
    if (!fs.existsSync(file) && name === 'positions.jsonl') continue;
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw new Error('Use ordinary saved probe files.');
    bytes[name] = fs.readFileSync(file);
  }
  verify();
  return { root, wideInput, owner: JSON.parse(bytes[wideInput ? 'wide.json' : 'probe.json']), report: JSON.parse(bytes['report.json']),
    receipt: Object.entries(bytes).map(([file, buffer]) => ({ file, bytes: buffer.length, sha256: sha(buffer) })), verify };
}
function nominations(evidence) {
  const result = [];
  for (const item of evidence.positions) for (const row of item.results) for (const nomination of row.nominations || (row.nomination ? [row.nomination] : [])) {
    result.push({ ...item, row: { ...row, nomination }, rank: nomination.rank || 2,
      id: sha([row.hash, nomination.move]), initialMoves: [...item.position.initialMoves, nomination.move],
      fen: nomination.fenAfterMove, solverColor: nomination.opponentToMove });
  }
  return result;
}
function choosePacks(bank, profiles, rescueShare) {
  const unique = new Map();
  for (const puzzle of bank) {
    const key = sha([puzzle.variant, puzzle.fen, puzzle.goal.type, puzzle.solution.move]);
    if (!unique.has(key)) unique.set(key, puzzle);
  }
  const all = [...unique.values()], attack = all.filter(p => p.goal.type !== 'rescue'), defense = all.filter(p => p.goal.type === 'rescue');
  const maximum = rescueShare === 0 ? 0 : Math.floor(attack.length * rescueShare / (100 - rescueShare));
  const pack = puzzles => ({ schemaVersion: 2, format: model.FORMAT, profiles, puzzles });
  return { mixed: pack([...attack, ...defense.slice(0, maximum)]), defensive: pack(defense),
    attackCount: attack.length, defenseCount: defense.length, mixedDefenseCount: Math.min(defense.length, maximum) };
}
function readJournal(out, owner, repair) {
  const file = path.join(out, 'attempts.jsonl');
  if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file), boundary = raw.lastIndexOf(10) + 1;
  if (boundary !== raw.length) {
    if (!repair) throw new Error('Incomplete verification journal.');
    atomic(out, `interrupted-tail.${sha(raw.subarray(boundary))}.txt`, raw.subarray(boundary));
    fs.truncateSync(file, boundary);
  }
  const seen = new Set();
  return raw.subarray(0, boundary).toString('utf8').split('\n').filter(Boolean).map(line => {
    const row = JSON.parse(line), { hash, ...body } = row;
    if (hash !== sha(body) || row.ownerHash !== owner.hash || seen.has(row.id)
      || !owner.identity.nominations.includes(row.id) || !Array.isArray(row.puzzles) || !Array.isArray(row.proofs)) throw new Error('Verification journal checksum or identity mismatch.');
    seen.add(row.id); return row;
  });
}
function append(out, row) {
  const fd = fs.openSync(path.join(out, 'attempts.jsonl'), 'a');
  try { fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
}
function rescueTargets(rules, fen, solverColor) {
  const pieces = pieceMap(fen), own = [...pieces].filter(([, letter]) => letter.toLowerCase() !== 'k'
    && (letter === letter.toUpperCase() ? 'w' : 'b') === solverColor);
  let probe;
  try {
    // A sampling prefilter, never a proof: look for currently attacked units.
    // The actual rescue proof still enumerates all real legal moves/replies.
    probe = rules.createBoard(model.passProbeFen(fen, false));
    const threatened = new Set();
    for (const move of probe.moves()) {
      if (!probe.san(move).includes('x')) continue;
      const destination = move.slice(2, 4);
      if (pieces.has(destination)) threatened.add(destination);
    }
    return own.filter(([square]) => threatened.has(square));
  } catch { return own; } // In-check roots may not admit a legal pass probe.
  finally { probe?.dispose(); }
}
async function processNomination(item, settings, { signal, createGame, mateProof = proveMateLine, materialProof = proveMaterial } = {}) {
  const { position: p, row, profile, rules, initialMoves, fen, solverColor } = item;
  const proofs = [], puzzles = [], base = { rules, profile, initialFen: p.initialFen, initialMoves, fen, solverColor,
    minMoves: 1, maxMoves: settings.maxMoves, nodeLimit: settings.proofNodes,
    timeLimitMs: settings.proofMs || Number.MAX_SAFE_INTEGER, signal,
    preferredMoves: row.search.lines[(item.rank || 2) - 1]?.pv.slice(1, 2) || [], pv: row.search.lines[(item.rank || 2) - 1]?.pv.slice(1, 33) || [] };
  const custom = new Set(profile.registry.allocations.map(allocation => allocation.letter));
  if (![...pieceMap(fen).values(), ...pocketLetters(fen)].some(letter => custom.has(letter.toLowerCase()))) {
    return { id: item.id, positionId: p.id, gameId: p.gameId, cohort: p.cohort,
      nomination: row.nomination, proofs, puzzles, skipped: 'no-variant-pieces-remain' };
  }
  function makePuzzle(goal, solution, proof) {
    return { id: 'multipv-' + sha([profile.hash, fen, goal, solution]).slice(0, 24),
      title: goal.type === 'mate' ? `Mate in ${goal.moves}` : goal.type === 'material' ? `Win at least ${goal.minimumGain / 100} material points` : 'Find the only immediate piece rescue',
      variant: p.variant, initialFen: p.initialFen, initialMoves, fen, solverColor, goal, solution,
      provenance: { kind: 'panel', runId: p.source.runId, stageKey: p.source.stageKey || 'multipv', cohort: p.cohort,
        gameId: p.gameId, attempt: p.source.attempt, ply: initialMoves.length,
        sourceProfileHash: profile.hash, proof,
        continuation: { kind: 'multipv-ranked-alternative', parentCandidateId: p.id, sourcePly: p.ply,
          move: row.nomination.move, sourceResultHash: row.hash, rank: item.rank || 2,
          notice: 'This plausible imperfect move was generated by screening; it need not have occurred in the game.' } } };
  }
  async function accept(puzzle, relevance) {
    puzzle.pieces = await model.derivePuzzlePieces(puzzle, { createGame });
    puzzle.relevance = relevance;
    model.validatePuzzlePack({ schemaVersion: 2, format: model.FORMAT,
      profiles: { [p.variant]: model.getProfileSnapshot(p.variant) }, puzzles: [puzzle] });
    model.validatePlayedLine(puzzle);
    await model.replayPuzzle(puzzle, { createGame });
    puzzles.push(puzzle);
  }
  for (const goal of settings.goals.filter(g => g !== 'rescue')) {
    if (signal?.aborted) throw Object.assign(new Error('Verification cancelled.'), { name: 'AbortError' });
    const proof = goal === 'mate' ? await mateProof(base)
      : await materialProof({ ...base, minimumGain: settings.minimumGain, settlePlies: 4 });
    const record = { goal, proof }; proofs.push(record);
    if (proof.status !== 'proved') continue;
    const puzzle = makePuzzle(goal === 'mate' ? { type: 'mate', moves: proof.moves } : proof.goal, proof.solution, proof);
    const relevance = await classifyVariantRelevance({ puzzle, profile,
      rulesFactory: async () => rules, nodeLimit: settings.proofNodes, timeLimitMs: base.timeLimitMs,
      signal, ...(goal === 'mate' ? { proveGoal: proveMateLine } : {}) });
    record.relevance = relevance;
    if (['ordinary', 'exclusive'].includes(relevance.classification)) await accept(puzzle, relevance);
    else record.withheld = 'unresolved-movement-counterfactual';
  }
  if (settings.goals.includes('rescue')) {
    // Most valuable first; duplicate same-position/same-answer rescues are
    // collapsed at export rather than inflated into many apparent tactics.
    const values = model.materialValues(profile), pieces = rescueTargets(rules, fen, solverColor)
      .sort((a, b) => values[b[1].toLowerCase()] - values[a[1].toLowerCase()] || a[0].localeCompare(b[0]));
    let ordinary;
    for (const [square] of pieces) {
      const certificate = rescue.analyzeRescue({ ...base, square, nodeLimit: Math.min(settings.proofNodes, rescue.LIMIT) });
      proofs.push({ goal: 'rescue', square, status: certificate.status, reason: certificate.reason, nodes: certificate.nodes });
      if (certificate.status !== 'proved') continue;
      ordinary ||= await createOrdinaryRules(profile);
      // Demotion is a same-position intervention, not replay of variant moves
      // under ordinary rules. Both colors' movements are changed together.
      let relevance;
      try {
        const counterfactual = rescue.analyzeRescue({ rules: ordinary, fen, square, solverColor,
          nodeLimit: Math.min(settings.proofNodes, rescue.LIMIT), signal });
        relevance = { method: 'immediate-rescue-movement-comparison-v1', ...rescue.compareRescueMovement(certificate, counterfactual),
          counterfactual, sourceProfileHash: profile.hash };
      } catch (error) { if (error.name === 'AbortError') throw error; relevance = { classification: 'unknown', detail: error.message }; }
      const proof = { status: 'proved', method: rescue.METHOD, certificate };
      if (['ordinary', 'exclusive'].includes(relevance.classification)) await accept(makePuzzle(certificate.goal, certificate.solution, proof), relevance);
    }
  }
  return { id: item.id, positionId: p.id, gameId: p.gameId, cohort: p.cohort, nomination: row.nomination,
    proofs, puzzles, scope: 'Proofs apply to the stated bounds only; native centipawn gaps do not certify a tactic.' };
}
async function verifyProbe({ probe: directory, out, resume = false, check = false, settings = DEFAULTS,
  stopAfter, signal, log = console.log } = {}, dependencies = {}) {
  const source = loadProbe(directory), evidence = source.wideInput
    ? await wide.validateWideEvidence(source.owner, source.report) : await validateEvidence(source.owner, source.report);
  if (fs.existsSync(path.join(source.root, 'positions.jsonl'))) {
    const rows = source.wideInput ? wide.journal(source.root, source.owner, evidence.positions, false)
      : require('./multipv-probe').journal(source.root, source.owner);
    if (!isDeepStrictEqual([...rows].sort((a, b) => a.hash.localeCompare(b.hash)), [...evidence.rows].sort((a, b) => a.hash.localeCompare(b.hash)))) throw new Error('Probe report differs from its original journal.');
  }
  const selected = nominations(evidence);
  if (check) { log(`Validated ${evidence.rows.length} saved searches and ${evidence.positions.length} histories; ${selected.length} nominations. No proofs or output.`); return { nominations: selected.length, verification: evidence.verification }; }
  const target = path.resolve(out);
  let ancestor = target; while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const canonical = path.join(fs.realpathSync(ancestor), path.relative(ancestor, target));
  if (canonical === source.root || canonical.startsWith(source.root + path.sep) || source.root.startsWith(canonical + path.sep)) throw new Error('Keep verification output separate from the source probe.');
  if (fs.existsSync(target)) {
    if (!fs.lstatSync(target).isDirectory() || fs.lstatSync(target).isSymbolicLink() || !resume && fs.readdirSync(target).length) throw new Error('Choose new/empty output or resume its owned verification.');
    for (const name of fs.readdirSync(target)) if (!/^(?:verification\.json|attempts\.jsonl|puzzles\.json|defensive-puzzles\.json|verification-report\.(?:json|md)|\.multipv-verification\.lock(?:\.reclaim)?|interrupted-tail\.[a-f0-9]{64}\.txt|\.[\w.-]+\.[a-f0-9-]+\.tmp)$/.test(name)
      || !fs.lstatSync(path.join(target, name)).isFile() || fs.lstatSync(path.join(target, name)).isSymbolicLink()) throw new Error('Foreign or linked verification output.');
  } else if (resume) throw new Error('Verification output does not exist.');
  const wasmModule = require.resolve('ffish-es6');
  const identity = { format: FORMAT, sourceHash: source.owner.hash, sourceFiles: source.receipt,
    nominations: selected.map(item => item.id), implementations: FILES.map(file => ({ file,
      sha256LF: sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) })),
    rulesBinaries: [wasmModule, path.join(path.dirname(wasmModule), 'ffish.wasm')].map(file => ({
      file: path.relative(ROOT, file).split(path.sep).join('/'), sha256: sha(fs.readFileSync(file)) })) };
  let owner;
  if (resume) {
    owner = JSON.parse(fs.readFileSync(path.join(target, 'verification.json')));
    const { hash, ...body } = owner;
    if (sha(body) !== hash || !isDeepStrictEqual(owner.identity, identity)) throw new Error('Verification inputs or implementation changed; preserve the run and use new output.');
    settings = owner.settings;
  } else { const body = { format: FORMAT, createdAt: new Date().toISOString(), identity, settings }; owner = { ...body, hash: sha(body) }; }
  validateSettings(settings);
  fs.mkdirSync(target, { recursive: true }); const unlock = acquireLock(target, owner.hash, '.multipv-verification.lock');
  let rows = [], stopped = false, loaded = false;
  const native = require('../../dist/rules-node.cjs');
  const createGame = dependencies.createGame || (async (fen, variant) => { await native.initVariantRules(variant); return new native.VariantGame(fen, variant); });
  const profiles = Object.fromEntries([...evidence.profilesByHash.values()].map(profile => [profile.variant, model.getProfileSnapshot(profile.variant)]));
  function exportResults() {
    source.verify();
    const bank = rows.flatMap(row => row.puzzles), packs = choosePacks(bank, profiles, settings.rescueShare);
    for (const pack of [packs.mixed, packs.defensive]) model.validatePuzzlePack(pack);
    const report = { format: FORMAT, ownerHash: owner.hash, completedNominations: rows.length, scheduledNominations: selected.length,
      stopped, sourceVerification: evidence.verification, settings, bankPuzzles: bank.length,
      attackingPuzzles: packs.attackCount, defensivePuzzles: packs.defenseCount, mixedDefenseCount: packs.mixedDefenseCount,
      mainProofNodes: rows.flatMap(row => row.proofs).reduce((sum, proof) => sum + (proof.proof?.nodes || proof.nodes || 0), 0),
      rows: rows.map(({ puzzles, ...row }) => ({ ...row, acceptedIds: puzzles.map(puzzle => puzzle.id) })) };
    atomic(target, 'puzzles.json', json(packs.mixed)); atomic(target, 'defensive-puzzles.json', json(packs.defensive));
    atomic(target, 'verification-report.json', json(report));
    atomic(target, 'verification-report.md', `# MultiPV nomination verification\n\n${rows.length}/${selected.length} nominations processed${stopped ? '; stopped safely' : ''}. ${packs.attackCount} attacking and ${packs.defenseCount} defensive puzzles verified.\n\nImport puzzles.json for the mixed pack (${packs.mixed.puzzles.length} puzzles; at most ${settings.rescueShare}% defensive), or defensive-puzzles.json for the separate defensive review. Withheld results are not failures or certified non-tactics.\n\nA rescue proves only that the specified piece cannot be captured on the very next opponent move. It can still be lost later, and another piece can be sacrificed. Attacking goals use bounded mate or declared material-count/settling rules. No human difficulty rating is assigned.\n\nThe original source histories, scores and native transcripts were checked without repeating engine searches. The original collector runtime is not revalidated. Inputs remain unchanged.\n\n| Source game | Accepted | Proof outcomes |\n| --- | ---: | --- |\n${rows.map(row => `| ${row.gameId} | ${row.puzzles.length} | ${row.proofs.map(p => p.goal + ': ' + (p.proof?.status || p.status)).join('; ')} |`).join('\n')}\n`);
    return report;
  }
  try {
    if (!resume) atomic(target, 'verification.json', json(owner));
    rows = readJournal(target, owner, true); loaded = true;
    for (const row of rows) for (const puzzle of row.puzzles) { model.validatePlayedLine(puzzle); await model.replayPuzzle(puzzle, { createGame }); }
    const done = new Set(rows.map(row => row.id)); let added = 0;
    for (const item of selected) {
      if (done.has(item.id)) continue;
      if (signal?.aborted || stopAfter && added >= stopAfter) { stopped = true; break; }
      log(`Verifying nomination ${rows.length + 1}/${selected.length}: ${item.position.gameId}, rank ${item.rank} move ${item.row.nomination.move}.`);
      const result = await (dependencies.processNomination || processNomination)(item, settings, { ...dependencies, createGame, signal });
      const body = { ...result, ownerHash: owner.hash }, row = { ...body, hash: sha(body) };
      source.verify();
      append(target, row); rows.push(row); done.add(row.id); added++;
      exportResults(); log(`Verified ${row.puzzles.length} puzzles from this nomination.`);
    }
    return exportResults();
  } catch (error) { if (signal?.aborted || error.name === 'AbortError') { stopped = true; if (loaded) return exportResults(); } throw error; }
  finally { unlock(); }
}
module.exports = { FORMAT, DEFAULTS, FILES, sha, validateSettings, loadProbe, nominations, choosePacks,
  processNomination, rescueTargets, readJournal, verifyProbe };
