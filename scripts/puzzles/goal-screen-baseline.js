'use strict';

// Import an inactive verifier's complete accepted bank, not just its quota-
// limited public pack. This never edits or repairs the baseline experiment.
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const old = require('./multipv-verify');
const model = require('../../src/puzzle-tactics-data');
const ROOT = path.resolve(__dirname, '../..');
const LOCKS = ['.multipv-verification.lock', '.multipv-verification.lock.reclaim'];
const fail = message => { throw new Error(`Verification baseline: ${message}`); };

function cancelled(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Baseline import cancelled.'), { name: 'AbortError' });
}
function ordinary(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) fail('use ordinary unlinked owner and journal files.');
  return fs.readFileSync(file);
}
function implementationReceipts() {
  return old.FILES.map(file => ({ file,
    sha256LF: old.sha(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')) }));
}
function rulesReceipts() {
  const moduleFile = require.resolve('ffish-es6');
  return [moduleFile, path.join(path.dirname(moduleFile), 'ffish.wasm')].map(file => ({
    file: path.relative(ROOT, file).split(path.sep).join('/'), sha256: old.sha(fs.readFileSync(file)) }));
}
function assertPuzzleSource(puzzle, item) {
  const p = item.position, provenance = puzzle.provenance, continuation = provenance?.continuation;
  if (puzzle.variant !== p.variant || puzzle.variant !== item.profile.variant || puzzle.fen !== item.fen
    || puzzle.initialFen !== p.initialFen || !isDeepStrictEqual(puzzle.initialMoves, item.initialMoves)
    || puzzle.solverColor !== item.solverColor || provenance?.kind !== 'panel'
    || provenance.runId !== p.source.runId || provenance.stageKey !== (p.source.stageKey || 'multipv')
    || provenance.gameId !== p.gameId || provenance.attempt !== p.source.attempt
    || provenance.ply !== item.initialMoves.length || provenance.cohort !== p.cohort
    || provenance.sourceProfileHash !== item.profile.hash
    || continuation?.kind !== 'multipv-ranked-alternative' || continuation.parentCandidateId !== p.id
    || continuation.sourcePly !== p.ply || continuation.move !== item.row.nomination.move
    || continuation.sourceResultHash !== item.row.hash || continuation.rank !== (item.rank || 2)) {
    fail('accepted puzzle differs from its owned source nomination.');
  }
  if (provenance.proof?.status !== 'proved') fail('accepted puzzle has no proved certificate.');
}
function assertProofRecord(puzzle, row) {
  const goal = puzzle.goal.type;
  if (!['ordinary', 'exclusive'].includes(puzzle.relevance?.classification)) fail('accepted puzzle has no completed movement comparison.');
  const matching = row.proofs.filter(entry => entry.goal === goal && (goal !== 'rescue' || entry.square === puzzle.goal.square));
  if (!matching.some(entry => goal === 'rescue' ? entry.status === 'proved'
    : entry.proof?.status === 'proved' && isDeepStrictEqual(entry.proof, puzzle.provenance.proof)
      && isDeepStrictEqual(entry.relevance, puzzle.relevance))) {
    fail('accepted puzzle is not backed by its completed goal record.');
  }
}

async function loadBaseline(directory, { source, items, createGame, signal } = {}) {
  cancelled(signal);
  if (!source?.owner?.hash || !Array.isArray(source.receipt) || typeof source.verify !== 'function'
    || !Array.isArray(items) || typeof createGame !== 'function') fail('provide the validated source, nominations and game factory.');
  const selected = path.resolve(directory), stat = fs.lstatSync(selected);
  if (!stat.isDirectory() || stat.isSymbolicLink()) fail('use an ordinary baseline directory.');
  const root = fs.realpathSync(selected), saved = new Map();
  const verifyUnchanged = () => {
    source.verify();
    if (LOCKS.some(name => fs.existsSync(path.join(root, name)))) fail('stop the old verifier before importing its results.');
    for (const [file, bytes] of saved) if (!ordinary(path.join(root, file)).equals(bytes)) fail('owner or accepted-bank journal changed during import.');
  };
  verifyUnchanged();
  for (const file of ['verification.json', 'attempts.jsonl']) saved.set(file, ordinary(path.join(root, file)));
  verifyUnchanged();
  const owner = JSON.parse(saved.get('verification.json')), { hash, ...body } = owner;
  if (owner.format !== old.FORMAT || old.sha(body) !== hash || owner.identity?.format !== old.FORMAT) fail('invalid old verification ownership.');
  old.validateSettings(owner.settings);
  const ids = items.map(item => item.id), byId = new Map(items.map(item => [item.id, item]));
  if (new Set(ids).size !== ids.length || owner.identity.sourceHash !== source.owner.hash
    || !isDeepStrictEqual(owner.identity.sourceFiles, source.receipt)
    || !isDeepStrictEqual(owner.identity.nominations, ids)) fail('the baseline belongs to a different saved probe or nomination schedule.');
  // Compare known receipt lists before considering any caller-supplied path.
  // A rehashed owner cannot make us inspect arbitrary implementation files.
  if (!isDeepStrictEqual(owner.identity.implementations, implementationReceipts())
    || !isDeepStrictEqual(owner.identity.rulesBinaries, rulesReceipts())) fail('the archived verifier code or rules implementation changed.');
  const rows = old.readJournal(root, owner, false), puzzles = [], acceptedGoals = new Map(), acceptedPuzzles = new Map();
  for (const row of rows) {
    cancelled(signal);
    const item = byId.get(row.id), p = item?.position;
    if (!item || row.positionId !== p.id || row.gameId !== p.gameId || row.cohort !== p.cohort
      || !isDeepStrictEqual(row.nomination, item.row.nomination)) fail('completed row differs from its frozen nomination.');
    for (const puzzle of row.puzzles) {
      cancelled(signal); assertPuzzleSource(puzzle, item); assertProofRecord(puzzle, row);
      const profiles = puzzle.variant === 'chess' ? {} : { [puzzle.variant]: model.getProfileSnapshot(puzzle.variant) };
      model.validatePuzzlePack({ schemaVersion: 2, format: model.FORMAT, profiles, puzzles: [puzzle] });
      model.validatePlayedLine(puzzle);
      await model.replayPuzzle(puzzle, { createGame });
      const tags = await model.derivePuzzlePieces(puzzle, { createGame });
      if (!isDeepStrictEqual(tags, puzzle.pieces)) fail('accepted puzzle participation tags differ from its replay.');
      if (!acceptedGoals.has(item.id)) { acceptedGoals.set(item.id, new Set()); acceptedPuzzles.set(item.id, []); }
      acceptedGoals.get(item.id).add(puzzle.goal.type); acceptedPuzzles.get(item.id).push(puzzle); puzzles.push(puzzle);
    }
  }
  verifyUnchanged();
  return { root, owner, rows, puzzles, acceptedGoals, acceptedPuzzles,
    receipt: [...saved].map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: old.sha(bytes) })),
    verifyUnchanged, scope: 'The full accepted journal bank was source-bound and replayed. Unknown old proofs do not exclude new goal work.' };
}

module.exports = { loadBaseline, implementationReceipts, rulesReceipts };
