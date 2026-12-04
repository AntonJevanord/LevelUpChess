'use strict';

// Freeze already-screened recorded positions without changing the baseline
// miner, its sampler, its files or its resume identity.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { sourceReceipt } = require('./generate');
const { planMiningGames, hasVariantPieces } = require('./mining-sources');
const { positionKey } = require('./mate-proof');
const { ANALYSIS_FILES } = require('./mining');

const HASH = /^[a-f0-9]{64}$/;
const MOVE = /^(?:[a-h][1-8][a-h][1-8][a-z]?|[A-Z]@[a-h][1-8])$/;
const MAX_BYTES = 256 * 1024 * 1024;
const ROOT = path.resolve(__dirname, '../..');
const LOCKS = ['.puzzle-mining.lock', '.puzzle-mining.lock.reclaim'];
const OPTIONAL = ['sampling.jsonl', 'puzzles.json', 'mining-report.md', 'native-rules-mismatch.json'];
const sha = value => createHash('sha256').update(value).digest('hex');
const hash = value => sha(JSON.stringify(value));
function ordinary(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Baseline study inputs must be ordinary files and directories.');
  return stat;
}
function bytes(file) {
  if (ordinary(file).size > MAX_BYTES) throw new Error('Baseline study input exceeds the supported 256 MiB per-file size.');
  return fs.readFileSync(file);
}
function inactive(root) {
  ordinary(root, true);
  for (const name of LOCKS) if (fs.existsSync(path.join(root, name))) throw new Error('Finish or stop the baseline mining run before freezing its positions; baseline locks are never removed.');
}
function readRows(file) {
  const data = bytes(file);
  if (data.length && data.at(-1) !== 10) throw new Error('Baseline candidate journal has an incomplete tail; resume its owner first. Study reads never repair it.');
  const rows = [], seen = new Set();
  for (const line of data.toString('utf8').split('\n')) {
    if (!line && rows.length === 0 && data.length === 0) continue;
    if (!line) continue;
    const row = JSON.parse(line);
    if (!row || !HASH.test(row.id || '') || seen.has(row.id) || !['verified', 'rejected', 'duplicate'].includes(row.status)
      || row.status === 'verified' && !['exclusive', 'ordinary'].includes(row.puzzle?.relevance?.classification)) throw new Error('Invalid baseline candidate journal identity or status.');
    seen.add(row.id); rows.push(row);
  }
  return rows;
}
function validateSettings(settings) {
  const positive = key => Number.isSafeInteger(settings?.[key]) && settings[key] > 0;
  if (!settings || !['minMoves', 'maxMoves', 'maxGames', 'maxPositions', 'positionsPerGame', 'nodes', 'proofNodes', 'proofMs', 'maxPuzzles'].every(positive)
    || settings.minMoves > settings.maxMoves || settings.maxMoves > 5 || settings.positionsPerGame > 64
    || !Array.isArray(settings.goals) || !settings.goals.length || new Set(settings.goals).size !== settings.goals.length
    || settings.goals.some(goal => !['mate', 'material'].includes(goal))
    || !Number.isInteger(settings.variantShare) || settings.variantShare < 0 || settings.variantShare > 100) throw new Error('Invalid baseline mining settings.');
}
function validateScreening(row, settings) {
  const screen = row.search;
  if (!screen) {
    if (row.status !== 'duplicate') throw new Error('A baseline candidate is missing its saved screening result.');
    return;
  }
  if (screen.nodes !== settings.nodes || !Array.isArray(screen.pv) || screen.pv.length > 4096
    || screen.pv.some(move => typeof move !== 'string' || !MOVE.test(move))
    || screen.move !== undefined && (typeof screen.move !== 'string' || !MOVE.test(screen.move))
    || screen.score !== undefined && (!screen.score || !['mate', 'cp'].includes(screen.score.type)
      || !Number.isSafeInteger(screen.score.value)
      || screen.score.bound !== undefined && !['lowerbound', 'upperbound'].includes(screen.score.bound))) throw new Error('Baseline screening budget, score or principal variation changed.');
}

function validateCachedImplementation(identity) {
  const files = identity.analysis;
  const failure = () => { throw new Error('Cached screening needs the matching baseline analysis/rules build; preserve the original baseline and use its matching build.'); };
  if (!Array.isArray(files) || files.length !== ANALYSIS_FILES.length
    || new Set(files.map(row => row?.file)).size !== files.length) failure();
  const byFile = new Map(files.map(row => [row.file, row.sha256]));
  for (const file of ANALYSIS_FILES) {
    const source = bytes(path.join(ROOT, file)).toString('utf8').replace(/\r\n/g, '\n');
    if (![sha(source), sha(source.replace(/\n/g, '\r\n'))].includes(byFile.get(file))) failure();
  }
  const moduleFile = require.resolve('ffish-es6');
  const expected = [moduleFile, path.join(path.dirname(moduleFile), 'ffish.wasm')].map(file => ({
    file: path.relative(ROOT, file).split(path.sep).join('/'), sha256: sha(bytes(file)),
  }));
  if (!isDeepStrictEqual(identity.privateRules, expected)) failure();
}

async function loadBaseline({ directory, sources, enginePath } = {}) {
  if (typeof directory !== 'string' || !Array.isArray(sources) || !sources.length || typeof enginePath !== 'string') throw new Error('Select a baseline, exact source games and screening engine.');
  const root = path.resolve(directory); inactive(root); sources.forEach(source => source.verify());
  const files = [];
  for (const name of ['mining.json', 'candidates.jsonl', ...OPTIONAL, ...LOCKS]) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) {
      if (['mining.json', 'candidates.jsonl'].includes(name)) throw new Error('The baseline needs its mining owner and complete candidate journal.');
      files.push({ file, absent: true });
    } else files.push({ file, sha256: sha(bytes(file)) });
  }
  const owner = JSON.parse(bytes(path.join(root, 'mining.json')).toString('utf8'));
  const { hash: ownerHash, ...payload } = owner;
  if (owner.schemaVersion !== 1 || owner.identity?.format !== 'levelup-puzzle-mining-v2'
    || !HASH.test(ownerHash || '') || ownerHash !== hash(payload)) throw new Error('Baseline mining ownership changed or is not a recorded-root v2 run.');
  validateSettings(owner.settings);
  validateCachedImplementation(owner.identity);
  if (!HASH.test(owner.identity.engineSha256 || '') || owner.identity.engineSha256 !== sha(bytes(enginePath))) throw new Error('Cached screening requires the identical baseline analysis engine.');
  if (!isDeepStrictEqual(owner.identity.sources, sourceReceipt(sources))) throw new Error('Baseline source games, rules or profiles changed.');
  const rows = readRows(path.join(root, 'candidates.jsonl'));
  if (!rows.length || rows.length > owner.settings.maxPositions) throw new Error('The baseline has no recorded roots or exceeds its declared candidate cap.');
  const games = planMiningGames(sources, owner.settings.maxGames), byId = new Map(games.map(game => [game.id, game]));
  const grouped = new Map(), roots = new Array(rows.length);
  for (const [index, row] of rows.entries()) {
    validateScreening(row, owner.settings);
    const p = row.provenance, game = byId.get(p?.miningGameId), record = game?.record;
    if (!p || !game || p.gameId !== record.id || p.attempt !== record.attempt
      || p.profileHash !== game.context.profile.hash || p.registryHash !== game.context.profile.registryHash
      || p.runId !== game.context.identity.runId || p.stageKey !== game.context.identity.stageKey
      || p.initialFen !== record.startFen || !Number.isSafeInteger(p.ply)
      || p.ply <= record.openingMoves.length || p.ply >= record.moves.length
      || !['w', 'b'].includes(p.solverColor) || typeof p.fen !== 'string'
      || !isDeepStrictEqual(p.initialMoves, record.moves.slice(0, p.ply))
      || row.id !== hash([game.id, p.ply, p.fen])) throw new Error('Baseline root provenance differs from its exact recorded source history.');
    if (!grouped.has(game.id)) grouped.set(game.id, []);
    grouped.get(game.id).push({ row, index });
  }
  let previousContext, rules;
  for (const game of games) {
    const selected = grouped.get(game.id); if (!selected) continue;
    if (previousContext !== game.context) {
      rules = await game.context.rulesFactory({ profile: game.context.profile }); previousContext = game.context;
    }
    const record = game.record, atPly = new Map(selected.map(value => [value.row.provenance.ply, value]));
    if (atPly.size !== selected.length) throw new Error('Baseline repeats one recorded source position under different identities.');
    const board = rules.createBoard(record.startFen);
    try {
      for (let ply = 0; ply <= record.moves.length; ply++) {
        const value = atPly.get(ply);
        if (value) {
          const { row, index } = value, fen = board.fen(), key = `${game.context.profile.hash}:${positionKey(board)}`;
          if (board.outcome() || fen !== row.provenance.fen || board.turn() !== row.provenance.solverColor
            || key !== row.positionKey || !hasVariantPieces(fen, game.context.profile)) throw new Error('Baseline root FEN, color, legal status or variant eligibility changed.');
          roots[index] = { id: row.id, fen, key, ply, solverColor: board.turn(), initialMoves: [...row.provenance.initialMoves],
            kind: 'recorded', game, baselineRow: row };
        }
        if (ply < record.moves.length) {
          if (board.outcome() || Array.isArray(record.sans) && board.san(record.moves[ply]) !== record.sans[ply]
            || !board.push(record.moves[ply])) throw new Error('Baseline source game does not replay legally.');
        }
      }
      const outcome = board.outcome();
      if (board.fen() !== record.finalFen || !outcome || outcome.result !== record.result || outcome.reason !== record.reason) throw new Error('Baseline source game outcome differs from its recorded terminal history.');
    } finally { board.dispose(); }
  }
  const receipt = files.map(({ file, ...entry }) => ({ file: path.relative(root, file).split(path.sep).join('/'), ...entry }));
  function verify() {
    inactive(root); sources.forEach(source => source.verify());
    for (const row of files) {
      if (row.absent ? fs.existsSync(row.file) : !fs.existsSync(row.file)) throw new Error('Frozen baseline files changed.');
      if (!row.absent && sha(bytes(row.file)) !== row.sha256) throw new Error('Frozen baseline files changed.');
    }
    return true;
  }
  verify();
  return { directory: root, owner, ownerHash, rows, roots, games, files, receipt, verify, baselineHash: hash(receipt) };
}

module.exports = { MAX_BYTES, MOVE, LOCKS, ordinary, validateSettings, validateScreening, validateCachedImplementation, loadBaseline };
