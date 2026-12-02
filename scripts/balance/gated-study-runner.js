#!/usr/bin/env node
'use strict';

// Seirawan grant pilot. This format deliberately does not impersonate an
// ordinary-drop balance run or silently enter its material/puzzle datasets.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { acquireLock } = require('./storage');
const { renameWithRetrySync, unlinkWithRetrySync } = require('./files');
const { openResearchOverlay } = require('./research-overlay');
const { ensureGatedOverlay } = require('./gated-grants-overlay');
const { UciEngine } = require('./uci');
const { requireManualValues } = require('./evaluation');
const { LEGACY_ENGINE_SHA256 } = require('../puzzles/native-parity');
const { pocketLetters, pieceMap } = require('../../src/profile-fen');
const { makeOpeningEvaluation, unavailableOpeningEvaluation } = require('./opening-evaluation');

function createGatedStudy(configuration = {}) {
const ROOT = path.resolve(configuration.root || path.join(__dirname, '../..'));
const FORMAT = configuration.format || 'levelup-gated-grants-pilot-001';
const OWNER = 'gated-runtime.json', MANIFEST = 'gated-run.json', LOCK = '.gated-grants.lock';
const OVERLAY = Object.freeze(configuration.overlay || { name: 'gated-grants-pilot-v19-001', entryFile: 'scripts/gated-grants.js', definitionFile: 'src/balance-designs-gated-grants.js' });
const OPENINGS = configuration.openings === true;
const TITLE = configuration.title || 'Seirawan grant pilot';
const SIDE_LABEL = configuration.sideLabel || 'grant';
const REPORT_EVERY_GAMES = configuration.reportEveryGames === undefined ? 1 : configuration.reportEveryGames;
if (!Number.isSafeInteger(REPORT_EVERY_GAMES) || REPORT_EVERY_GAMES < 1 || REPORT_EVERY_GAMES > 10000) throw new Error('reportEveryGames must be an integer from 1 through 10000.');
const TEMP = /^\.gated-[a-f0-9-]{36}\.tmp$/;
const RECOVERY = /^recovered-tail-[a-f0-9]{64}\.bin$/;
const sha = input => createHash('sha256').update(typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input)).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const HELP = configuration.help || `Seirawan grant pilot: costs 1–6 against equal-cost release-board packages

  npm.cmd run balance:grants -- --out NEW_DIRECTORY [--jobs 3]
  npm.cmd run balance:grants -- --resume DIRECTORY
  npm.cmd run balance:grants -- --report DIRECTORY
  npm.cmd run balance:grants -- --check

40,000 nodes, Skill 20, one thread and 32 MiB per worker; no forced opening.
Each comparison has one game in each physical color. The initial pilot is
129 comparisons / 258 games, not a repeated-opening balance confirmation.
The ordinary royal king remains; one finite nonroyal guard enters through
optional Seirawan development gates. Checking gates are allowed.
Higher-cost search priors are explicit provisional settings, not measured values.
q / Ctrl+C: stop now; g: finish active games; p: finish active color pairs.
Resume skips finalized games; an interrupted game restarts under a new attempt.
--engine PATH or FAIRY_STOCKFISH_PATH selects a compatible native executable.
Windows defaults to stockfish/fairy-stockfish-levelup_x86-64.exe.
Keep the entire owned output folder. Existing drop studies are unchanged.
`;

function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const flag = args[index], key = typeof flag === 'string' && flag.startsWith('--') ? flag.slice(2) : '';
    if (!['out', 'resume', 'report', 'check', 'jobs', 'engine'].includes(key) || Object.hasOwn(options, key)) throw new Error(`Unknown or repeated option: ${flag}. Use --help.`);
    if (key === 'check') { options.check = true; continue; }
    const value = args[++index]; if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value.`);
    options[key] = value;
  }
  const modes = ['out', 'resume', 'report', 'check'].filter(key => options[key]);
  if (modes.length !== 1) throw new Error('Choose one of --out, --resume, --report or --check.');
  if (options.jobs !== undefined && !options.out || options.engine && options.report) throw new Error('An option does not apply to this mode.');
  if (options.jobs !== undefined && !/^(?:[1-9]|1[0-6])$/.test(options.jobs)) throw new Error('--jobs must be 1 through 16.');
  if (options.out) options.jobs = Number(options.jobs || 3);
  return options;
}
function atomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.gated-${randomUUID()}.tmp`);
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx'); fs.writeFileSync(fd, content); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    renameWithRetrySync(temporary, file);
  } finally { if (fd !== undefined) fs.closeSync(fd); unlinkWithRetrySync(temporary); }
}
function directory(root) { const stat = fs.lstatSync(root); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Use an ordinary output directory.'); }
function requireOverlay(overlay) {
  if (!overlay || overlay.manifest?.name !== OVERLAY.name || overlay.manifest.entryFile !== OVERLAY.entryFile
    || overlay.manifest.definitionFile !== OVERLAY.definitionFile || overlay.entry !== path.join(overlay.directory, OVERLAY.entryFile)) throw new Error('This folder belongs to a different owned experiment.');
  return overlay;
}
function validateOutput(root) {
  const files = new Set([OWNER, MANIFEST, LOCK, 'runtime', 'profiles', 'games.jsonl', 'report.json', 'report.md']);
  for (const name of fs.readdirSync(root)) {
    const stat = fs.lstatSync(path.join(root, name));
    if ((!files.has(name) && !TEMP.test(name) && !RECOVERY.test(name)) || stat.isSymbolicLink()
      || ['runtime', 'profiles'].includes(name) !== stat.isDirectory()) throw new Error('The gated pilot contains foreign or linked output.');
  }
}
function materializeProfiles(root, plan) {
  const folder = path.join(root, 'profiles'); fs.mkdirSync(folder, { recursive: true }); directory(folder);
  const expected = new Map(plan.groups.flatMap(group => [[`${group.id}.ini`, group.profile.config], [`${group.id}.json`, JSON.stringify({ registry: group.registry, profile: group.profile }, null, 2) + '\n']]));
  for (const name of fs.readdirSync(folder)) if (!expected.has(name) && !TEMP.test(name)) throw new Error('Foreign gated profile file.');
  for (const [name, contents] of expected) {
    const file = path.join(folder, name);
    if (fs.existsSync(file)) { if (fs.lstatSync(file).isSymbolicLink() || fs.readFileSync(file, 'utf8') !== contents) throw new Error('A frozen gated profile changed.'); }
    else atomic(file, contents);
  }
}
const sides = (game, comparison) => game.aColor === 'w'
  ? [comparison.grantArmy, comparison.boardArmy] : [comparison.boardArmy, comparison.grantArmy];
function applyOpening(game, board, moves = [], sans = []) {
  if (!OPENINGS) return null;
  if (typeof game.openingId !== 'string' || !game.openingId || !Array.isArray(game.openingMoves)) throw new Error('A gated study needs a declared opening case.');
  const initialFen = board.fen(), initialRights = initialFen.split(' ')[2], initialPocket = pocketLetters(initialFen);
  for (const move of game.openingMoves) {
    const pieces = pieceMap(board.fen());
    if (!/^[a-h][27][a-h][3-6]$/.test(move) || move[0] !== move[2]
      || !['p', 'P'].includes(pieces.get(move.slice(0, 2))) || pieces.has(move.slice(2, 4))
      || board.outcome() || !board.moves().includes(move)) throw new Error('A gated opening must use legal quiet ordinary-pawn moves.');
    const san = board.san(move);
    if (!board.push(move)) throw new Error('A declared gated opening was rejected.');
    moves.push(move); sans.push(san);
    if (board.fen().split(' ')[2] !== initialRights || pocketLetters(board.fen()) !== initialPocket
      || board.isCheck() || board.outcome()) throw new Error('A gated opening must preserve reserve, gate rights and a nonterminal quiet position.');
  }
  return { id: game.openingId, plies: game.openingMoves.length, fen: board.fen(), color: board.turn(),
    initialRights, remainingRights: board.fen().split(' ')[2], initialPocket, finalPocket: pocketLetters(board.fen()),
    inCheck: board.isCheck(), legalMoves: board.moves().length, terminal: board.outcome() };
}
function openingFor(game, rules, startFen) {
  const board = rules.createBoard(startFen);
  try { return applyOpening(game, board); } finally { board.dispose(); }
}
function openingEvaluation(manifest, game, opening, firstSearch, attempt) {
  const context = { fen: opening.fen, openingPlies: game.openingMoves.length, color: opening.color,
    engineSha256: manifest.engineSha256, strength: { skill: manifest.plan.settings.skill },
    limits: { nodes: manifest.plan.settings.nodes }, attempt };
  return firstSearch ? makeOpeningEvaluation(context, { scoreInfo: firstSearch.info })
    : unavailableOpeningEvaluation(context, 'no-first-post-opening-search');
}
function latestRecords(records) {
  const latest = new Map();
  for (const record of records) if (!latest.has(record.id) || latest.get(record.id).attempt < record.attempt) latest.set(record.id, record);
  return latest;
}
async function readRecords(root, manifest, makeRules, { repairTail = false } = {}) {
  const file = path.join(root, 'games.jsonl'); if (!fs.existsSync(file)) return [];
  const bytes = fs.readFileSync(file), boundary = bytes.length && bytes.at(-1) !== 10 ? bytes.lastIndexOf(10) + 1 : bytes.length;
  const tail = bytes.subarray(boundary), rows = bytes.subarray(0, boundary).toString('utf8').split('\n');
  if (rows.at(-1) === '') rows.pop();
  const schedule = new Map(manifest.plan.schedule.map(game => [game.id, game])), groups = new Map(manifest.plan.groups.map(group => [group.id, group]));
  const rulesCache = new Map(), seen = new Set(), result = [];
  for (const line of rows) {
    let record; try { record = JSON.parse(line); } catch { throw new Error('Invalid gated game journal.'); }
    const game = schedule.get(record?.id), group = groups.get(game?.groupId), comparison = group?.comparisons.find(row => row.id === game.comparisonId);
    if (!game || !comparison || record.runId !== manifest.runId || record.engineSha256 !== manifest.engineSha256
      || record.profileHash !== group.profile.hash || record.registryHash !== group.profile.registryHash
      || record.groupId !== group.id || record.comparisonId !== game.comparisonId || record.pairId !== game.pairId || record.aColor !== game.aColor
      || !['completed', 'truncated', 'aborted', 'error'].includes(record.status)
      || !Number.isInteger(record.attempt) || record.attempt < 1 || seen.has(`${record.id}:${record.attempt}`)
      || !Array.isArray(record.moves) || !Array.isArray(record.sans) || record.moves.length !== record.sans.length
      || record.moves.length > manifest.plan.settings.maxPlies
      || record.status === 'truncated' && record.moves.length !== manifest.plan.settings.maxPlies) throw new Error('A gated journal record changed its declared identity.');
    seen.add(`${record.id}:${record.attempt}`);
    let rules = rulesCache.get(group.id);
    if (!rules) { rules = await makeRules({ profile: group.profile }); rulesCache.set(group.id, rules); }
    const startFen = rules.startingFen(...sides(game, comparison));
    if (record.startFen !== startFen) throw new Error('A gated game changed its starting position.');
    if (OPENINGS) {
      const opening = openingFor(game, rules, startFen);
      if (record.openingId !== game.openingId || !isDeepStrictEqual(record.openingMoves, game.openingMoves)
        || !isDeepStrictEqual(record.moves.slice(0, game.openingMoves.length), game.openingMoves)
        || !isDeepStrictEqual(record.openingDiagnostics, opening)
        || record.firstSearch && (record.firstSearch.fen !== opening.fen || record.firstSearch.color !== opening.color)
        || !isDeepStrictEqual(record.openingEvaluation, openingEvaluation(manifest, game, opening, record.firstSearch, record.attempt))) {
        throw new Error('A gated game changed its opening case or first-search diagnostic.');
      }
    }
    const board = rules.createBoard(startFen), gateEvents = [];
    try {
      for (const [index, move] of record.moves.entries()) {
        const before = board.fen(), color = board.turn();
        if (board.outcome() || board.san(move) !== record.sans[index] || !board.push(move)) throw new Error('A gated game history does not replay.');
        if (pocketLetters(before).length > pocketLetters(board.fen()).length) gateEvents.push({ ply: index + 1, color, move,
          san: record.sans[index], checking: /[+#]$/.test(record.sans[index]) });
      }
      if (board.fen() !== record.finalFen) throw new Error('A gated game changed its final position.');
      if (!isDeepStrictEqual(record.gateEvents, gateEvents) || record.finalPocket !== pocketLetters(record.finalFen)
        || record.remainingRights !== record.finalFen.split(' ')[2]) throw new Error('A gated game changed its deployment observations.');
      const outcome = board.outcome();
      if (record.status === 'completed' ? !outcome || record.result !== outcome.result || record.reason !== outcome.reason
        : record.result !== '*' || outcome) throw new Error('A gated game outcome changed.');
    } finally { board.dispose(); }
    result.push(record);
  }
  if (tail.length && repairTail) {
    const backup = path.join(root, `recovered-tail-${sha(tail)}.bin`);
    if (fs.existsSync(backup)) {
      if (fs.lstatSync(backup).isSymbolicLink() || !fs.readFileSync(backup).equals(tail)) throw new Error('A gated journal-tail recovery backup changed.');
    } else atomic(backup, tail);
    const fd = fs.openSync(file, 'r+');
    try { fs.ftruncateSync(fd, boundary); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  Object.defineProperty(result, 'incompleteTailBytes', { value: tail.length });
  Object.defineProperty(result, 'tailRecovered', { value: Boolean(tail.length && repairTail) });
  return result;
}
const score = row => row.result === '1/2-1/2' ? 0.5 : row.result === (row.aColor === 'w' ? '1-0' : '0-1') ? 1 : 0;
function summarize(manifest, records) {
  if (configuration.summarizeReport) return configuration.summarizeReport(manifest, records);
  const latest = latestRecords(records), settings = manifest.plan.settings;
  const groups = manifest.plan.groups.map(group => {
    const comparisons = group.comparisons.map(comparison => {
      const expected = group.schedule.filter(game => game.comparisonId === comparison.id), rows = expected.map(game => latest.get(game.id)).filter(Boolean);
      const paired = rows.length === 2 && rows.every(row => row.status === 'completed');
      const games = paired ? rows : [], wins = games.filter(row => score(row) === 1).length, draws = games.filter(row => score(row) === 0.5).length;
      return { id: comparison.id, label: comparison.label, kind: comparison.kind, pairedGames: games.length,
        wins, draws, losses: games.length - wins - draws, score: paired ? (wins + draws / 2) / 2 : null,
        whiteScore: paired ? score(games.find(row => row.aColor === 'w')) : null,
        blackScore: paired ? score(games.find(row => row.aColor === 'b')) : null,
        grantDeployments: games.filter(row => row.gateEvents?.some(event => event.color === row.aColor)).length };
    });
    const represented = comparisons.filter(row => row.score !== null), mean = key => represented.length ? represented.reduce((sum, row) => sum + row[key], 0) / represented.length : null;
    const scoredIds = new Set(represented.map(row => row.id));
    const entryPlies = [...latest.values()].filter(row => row.status === 'completed' && scoredIds.has(row.comparisonId))
      .flatMap(row => (row.gateEvents || []).filter(event => event.color === row.aColor).map(event => event.ply)).sort((a, b) => a - b);
    return { grant: group.grant, comparisons, coverage: { represented: represented.length, total: comparisons.length },
      score: represented.length === comparisons.length ? mean('score') : null, availableScore: mean('score'),
      whiteScore: mean('whiteScore'), blackScore: mean('blackScore'), pairedGames: represented.length * 2,
      wins: represented.reduce((sum, row) => sum + row.wins, 0), draws: represented.reduce((sum, row) => sum + row.draws, 0),
      losses: represented.reduce((sum, row) => sum + row.losses, 0), deployments: represented.reduce((sum, row) => sum + row.grantDeployments, 0),
      meanEntryPly: entryPlies.length ? entryPlies.reduce((a, b) => a + b, 0) / entryPlies.length : null,
      medianEntryPly: entryPlies.length ? (entryPlies[Math.floor((entryPlies.length - 1) / 2)] + entryPlies[Math.floor(entryPlies.length / 2)]) / 2 : null };
  });
  const outcomes = { completed: 0, truncated: 0, aborted: 0, error: 0 };
  for (const row of latest.values()) outcomes[row.status]++;
  return { schemaVersion: 1, format: 'levelup-gated-grants-report-001', runId: manifest.runId, settings,
    scheduledGames: manifest.plan.schedule.length, attempts: records.length, finalizedGames: outcomes.completed + outcomes.truncated,
    scoredGames: groups.reduce((sum, group) => sum + group.pairedGames, 0), latestOutcomes: outcomes,
    historicalErrors: records.filter(row => row.status === 'error').length,
    incompleteTailBytes: records.incompleteTailBytes || 0, tailRecovered: Boolean(records.tailRecovered), groups };
}
const pct = value => value === null ? '—' : (100 * value).toFixed(2) + '%';
const md = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
function renderReport(report) {
  if (configuration.renderReport) return configuration.renderReport(report);
  const lines = ['# Seirawan grant pilot', '', `${report.finalizedGames}/${report.scheduledGames} games finalized; ${report.scoredGames} games in complete color pairs.`, '',
    '40k nodes, Skill 20, one thread and 32 MiB per worker. Every game starts from the initial position; no forced opening consumes gate rights.', '',
    '| Grant | Cost | W / D / L | Score | Available score | Comparisons | White | Black | Deployed / scored games | Mean / median entry ply |', '| --- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const group of report.groups) lines.push(`| ${md(group.grant.label)} | ${group.grant.cost} | ${group.wins} / ${group.draws} / ${group.losses} | ${pct(group.score)} | ${pct(group.availableScore)} | ${group.coverage.represented}/${group.coverage.total} | ${pct(group.whiteScore)} | ${pct(group.blackScore)} | ${group.deployments}/${group.pairedGames} | ${group.meanEntryPly === null ? '—' : group.meanEntryPly.toFixed(1) + ' / ' + group.medianEntryPly.toFixed(1)} |`);
  lines.push('', `Latest truncated / aborted / error: ${report.latestOutcomes.truncated} / ${report.latestOutcomes.aborted} / ${report.latestOutcomes.error}. Historical error attempts: ${report.historicalErrors}.`, '',
    'Scores are the grant army’s perspective; draws count half. A comparison is scored only after both physical colors finish. Errors, aborted games, unpaired completions and 400-ply truncations are not draws or losses.', '',
    'This initial-position pilot screens deployment and gross strength problems. It does not establish a grant price or a confidence interval. Different costs face different declared opponent baskets; their row scores are not an unconditional ranking.', '',
    'The first three search priors are retained. Costs 4–6 use provisional cost-scaled Warden priors; these are controlled engine settings, not fitted material values. Checking gates are legal. An unused reserve cannot be deployed after all its original gate rights are spent.', '');
  if (report.incompleteTailBytes) lines.push(`${report.incompleteTailBytes} bytes from an interrupted final journal entry were ${report.tailRecovered ? 'preserved in a recovery backup; the incomplete game will restart' : 'ignored for this offline report; resume preserves a backup before repair'}. Completed earlier records remain scored.`, '');
  for (const group of report.groups) {
    lines.push(`## ${md(group.grant.label)} — cost ${group.grant.cost}`, '', '| Board package | Kind | Grant W / D / L | Grant score | Grant White | Grant Black |', '| --- | --- | :--- | ---: | ---: | ---: |');
    for (const row of group.comparisons) lines.push(`| ${md(row.label)} | ${md(row.kind)} | ${row.wins} / ${row.draws} / ${row.losses} | ${pct(row.score)} | ${pct(row.whiteScore)} | ${pct(row.blackScore)} |`);
    lines.push('');
  }
  return lines.join('\n');
}
function writeReport(root, manifest, records) {
  const report = summarize(manifest, records);
  return persistReport(root, report);
}
function persistReport(root, report) {
  atomic(path.join(root, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  atomic(path.join(root, 'report.md'), renderReport(report)); return report;
}
async function preflightGroup({ group, rules, engine, signal, log = () => {} }) {
  await requireManualValues(engine, group.profile, { signal });
  const probes = [...new Map([
    ...group.profile.capabilityProbes,
    ...require('../../src/v19-expanded-capability-probes').revisionProbes(group.profile),
    ...require('../../src/balance-designs-v18-prepanel-level3').revisionProbes(group.profile),
    ...group.schedule.flatMap(game => {
      const fen = rules.startingFen(...sides(game, group.comparisons.find(row => row.id === game.comparisonId)));
      return [{ name: `initial ${game.id}`, fen }, ...(OPENINGS ? [{ name: `opening ${game.id}`, fen: openingFor(game, rules, fen).fen }] : [])];
    }),
  ].map(probe => [probe.fen, probe])).values()];
  for (const probe of probes) {
    if (signal?.aborted) throw Object.assign(new Error('Pilot preflight cancelled.'), { name: 'AbortError' });
    const board = rules.createBoard(probe.fen);
    try { if (!isDeepStrictEqual(board.moves().sort(), (await engine.perft({ fen: board.fen(), signal })).sort())) throw new Error(`Native gated movement differs: ${probe.name}.`); }
    finally { board.dispose(); }
  }
  log(`${group.grant.label}: ${probes.length} native/rules movement and initial-position checks passed.`);
  return { probes: probes.length };
}
async function playGame({ manifest, game, group, rules, engine, attempt, signal }) {
  const comparison = group.comparisons.find(row => row.id === game.comparisonId), startFen = rules.startingFen(...sides(game, comparison));
  const board = rules.createBoard(startFen), started = Date.now(), moves = [], sans = [], gateEvents = [];
  let status, result = '*', reason, firstSearch, opening;
  try {
    if (OPENINGS) opening = applyOpening(game, board, moves, sans);
    await engine.newGame({ signal });
    while (true) {
      if (signal?.aborted) throw Object.assign(new Error('Pilot stopped.'), { name: 'AbortError' });
      const outcome = board.outcome();
      if (outcome) { status = 'completed'; ({ result, reason } = outcome); break; }
      if (moves.length >= manifest.plan.settings.maxPlies) { status = 'truncated'; reason = 'max-plies'; break; }
      const before = board.fen(), color = board.turn();
      const search = await engine.search({ fen: startFen, moves, nodes: manifest.plan.settings.nodes, signal });
      if (!firstSearch) firstSearch = { fen: before, color, info: search.scoreInfo || search.info || null };
      if (!search.move || !board.moves().includes(search.move)) throw new Error('Native engine returned a move outside the gated legal set.');
      const san = board.san(search.move);
      if (!board.push(search.move)) throw new Error('The gated rules rejected a native legal move.');
      moves.push(search.move); sans.push(san);
      if (pocketLetters(before).length > pocketLetters(board.fen()).length) gateEvents.push({ ply: moves.length, color, move: search.move, san, checking: /[+#]$/.test(san) });
    }
  } catch (error) {
    status = signal?.aborted || error.name === 'AbortError' ? 'aborted' : 'error'; reason = error.message;
  }
  const finalFen = board.fen();
  const record = { runId: manifest.runId, id: game.id, pairId: game.pairId, comparisonId: game.comparisonId, groupId: group.id,
    aColor: game.aColor, attempt, status, result, reason, startFen, finalFen: board.fen(), moves, sans,
    gateEvents, finalPocket: pocketLetters(finalFen), remainingRights: finalFen.split(' ')[2],
    firstSearch: firstSearch || null, durationMs: Date.now() - started,
    engineSha256: manifest.engineSha256, profileHash: group.profile.hash, registryHash: group.profile.registryHash };
  if (OPENINGS) Object.assign(record, { openingId: game.openingId, openingMoves: [...game.openingMoves],
    openingDiagnostics: opening || null,
    openingEvaluation: opening ? openingEvaluation(manifest, game, opening, firstSearch, attempt) : null });
  board.dispose(); return record;
}
function controls(signals, input) {
  const controller = new AbortController(); let mode = null;
  const stop = () => { mode = 'now'; controller.abort(); };
  const key = chunk => {
    for (const letter of String(chunk).toLowerCase()) {
      if (letter === 'q' || letter === '\u0003') stop();
      else if (letter === 'g' && mode !== 'now') mode = 'game';
      else if (letter === 'p' && !mode) mode = 'pair';
    }
  };
  signals.on('SIGINT', stop); signals.on('SIGTERM', stop);
  const active = Boolean(input?.isTTY); const previousRaw = input?.isRaw;
  if (active) { input.setRawMode?.(true); input.resume(); input.on('data', key); }
  return { signal: controller.signal, mode: () => mode, stop,
    close() { signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop); if (active) { input.removeListener('data', key); input.setRawMode?.(Boolean(previousRaw)); input.pause(); } } };
}
async function runStudy(args, { enginePath, overlaySha256, log = console.log, signals = process, input = process.stdin,
  buildPlan = configuration.buildPlan || require('./gated-grants-plan').buildPlan,
  makeRules = configuration.makeRules || require('./grant-gating').createGatedRules, Engine = UciEngine, preflight = preflightGroup,
  verifyOverlay = openResearchOverlay } = {}) {
  const options = parseArgs(args), plan = buildPlan();
  const output = options.check ? null : path.resolve(options.out || options.resume || options.report);
  const engineHash = options.report ? undefined : sha(fs.readFileSync(enginePath));
  if (engineHash === LEGACY_ENGINE_SHA256) throw new Error('Use the supported LevelUp engine; the legacy largeboard executable is not compatible.');
  if (options.check) {
    const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-gated-check-'));
    try { for (const group of plan.groups) {
      const rules = await makeRules({ profile: group.profile });
      const temporary = path.join(temporaryDirectory, `${group.id}.ini`);
      fs.writeFileSync(temporary, group.profile.config);
      const engine = new Engine({ path: enginePath, variantPath: temporary, variant: group.profile.variant, options: { skill: 20, threads: 1, hash: 32 } });
      try { await engine.start(); await preflight({ group, rules, engine, log }); }
      finally { await engine.close(); fs.unlinkSync(temporary); }
    } } finally { fs.rmSync(temporaryDirectory, { recursive: true, force: true }); }
    log(configuration.checkSuccessMessage || (OPENINGS ? 'All gated grant-design profiles passed. No games played.' : 'All gated pilot profiles passed. No games played.')); return { checked: true, scheduledGames: plan.schedule.length };
  }
  validateOutput(output); let manifest;
  if (options.out) {
    if (fs.existsSync(path.join(output, MANIFEST)) || fs.existsSync(path.join(output, 'games.jsonl'))) throw new Error('Use --resume for an existing gated pilot.');
    manifest = { schemaVersion: 1, format: FORMAT, runId: randomUUID(), createdAt: new Date().toISOString(), jobs: options.jobs,
      engineSha256: engineHash, overlaySha256, planHash: sha(plan), plan };
    atomic(path.join(output, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
  } else {
    manifest = json(path.join(output, MANIFEST));
    if (manifest.schemaVersion !== 1 || manifest.format !== FORMAT || manifest.planHash !== sha(plan)
      || !isDeepStrictEqual(manifest.plan, plan) || manifest.overlaySha256 !== overlaySha256
      || !Number.isInteger(manifest.jobs) || manifest.jobs < 1 || manifest.jobs > 16
      || (!options.report && engineHash !== manifest.engineSha256)) throw new Error('The gated pilot runtime, engine or plan identity changed.');
  }
  materializeProfiles(output, plan);
  const records = await readRecords(output, manifest, makeRules, { repairTail: !options.report }); let report = writeReport(output, manifest, records);
  if (options.report) return { report, out: output };
  verifyOverlay({ directory: ROOT, manifestSha256: overlaySha256 });
  const current = latestRecords(records), finalized = row => row && ['completed', 'truncated'].includes(row.status);
  const queue = plan.groups.flatMap(group => {
    if (!OPENINGS) return group.comparisons.map(comparison => ({ group, comparison,
      games: group.schedule.filter(game => game.comparisonId === comparison.id).filter(game => !finalized(current.get(game.id))) }));
    const pairs = new Map();
    for (const game of group.schedule) {
      if (!pairs.has(game.pairId)) pairs.set(game.pairId, []);
      pairs.get(game.pairId).push(game);
    }
    return [...pairs.values()].map(games => {
      const comparison = group.comparisons.find(row => row.id === games[0].comparisonId);
      if (games.length !== 2 || games[0].aColor === games[1].aColor || games.some(game => game.comparisonId !== comparison?.id
        || game.openingId !== games[0].openingId || !isDeepStrictEqual(game.openingMoves, games[0].openingMoves))) throw new Error('A gated study queue needs complete same-opening color pairs.');
      return { group, comparison, games: games.filter(game => !finalized(current.get(game.id))) };
    });
  }).filter(pair => pair.games.length);
  const control = controls(signals, input); let next = 0, failure, sinceReport = 0;
  const append = record => {
    const fd = fs.openSync(path.join(output, 'games.jsonl'), 'a');
    try { fs.writeSync(fd, JSON.stringify(record) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    records.push(record); current.set(record.id, record);
    // The durable journal and in-memory progress advance after every record.
    // Large studies may refresh derived files less often; every exit flushes.
    report = summarize(manifest, records);
    if (++sinceReport >= REPORT_EVERY_GAMES) { persistReport(output, report); sinceReport = 0; }
  };
  async function worker(index) {
    let engine, activeGroup;
    try {
      while (!failure && !control.mode()) {
        const pair = queue[next++]; if (!pair) break;
        const { group } = pair, rules = await makeRules({ profile: group.profile });
        if (activeGroup !== group.id) {
          await engine?.close();
          engine = new Engine({ path: enginePath, variantPath: path.join(output, 'profiles', `${group.id}.ini`), variant: group.profile.variant, options: { skill: 20, threads: 1, hash: 32 } });
          await engine.start({ signal: control.signal });
          await preflight({ group, rules, engine, signal: control.signal, log }); activeGroup = group.id;
        }
        for (const game of pair.games) {
          if (control.signal.aborted || control.mode() === 'game') break;
          const attempt = Math.max(0, ...records.filter(row => row.id === game.id).map(row => row.attempt)) + 1;
          log(`[worker ${index + 1}] Starting ${game.id}: ${group.grant.label} ${game.aColor === 'w' ? 'White' : 'Black'} versus ${pair.comparison.label}.`);
          const record = await playGame({ manifest, game, group, rules, engine, attempt, signal: control.signal }); append(record);
          const designReport = OPENINGS ? report.groups.find(row => row.id === group.id) : null;
          const pairedProgress = designReport ? ` Design paired W/D/L ${designReport.wins}/${designReport.draws}/${designReport.losses}; score ${pct(designReport.availableScore)}; pairs ${designReport.coverage.represented}/${designReport.coverage.total}.` : '';
          log(`Finished ${game.id}: ${record.result} (${record.reason}); ${SIDE_LABEL} ${record.status === 'completed' ? score(record) === 1 ? 'win' : score(record) === 0.5 ? 'draw' : 'loss' : 'unscored'}. ${report.finalizedGames}/${report.scheduledGames} finalized.${pairedProgress}`);
          if (record.status === 'error') { failure = new Error(`Gated pilot paused after an engine/rules error: ${record.reason}`); control.stop(); break; }
          if (record.status === 'aborted') break;
        }
      }
    } catch (error) { if (!control.signal.aborted) { failure ||= error; control.stop(); } }
    finally { await engine?.close(); }
  }
  try {
    log(`${TITLE}: ${plan.schedule.length} scheduled games, ${manifest.jobs} workers. q/Ctrl+C now; g after active games; p after active pairs.`);
    if (REPORT_EVERY_GAMES > 1) log(`Every game is saved durably. Report files refresh every ${REPORT_EVERY_GAMES} games and on exit; console scores stay current.`);
    await Promise.all(Array.from({ length: Math.min(manifest.jobs, queue.length) }, (_, index) => worker(index)));
    report = writeReport(output, manifest, records);
    if (failure) throw failure;
    return { report, stopped: Boolean(control.mode()), out: output };
  } finally { control.close(); }
}
async function main(args = process.argv.slice(2), { sourceRoot = ROOT, enginePath: suppliedEngine,
  ensure = ensureGatedOverlay, open = openResearchOverlay, execute, log = console.log } = {}) {
  const options = parseArgs(args); if (options.help) { log(HELP); return; }
  const enginePath = options.report ? undefined : options.engine ? path.resolve(options.engine)
    : suppliedEngine || (process.env.FAIRY_STOCKFISH_PATH ? path.resolve(process.env.FAIRY_STOCKFISH_PATH)
      : process.platform === 'win32' ? path.join(sourceRoot, 'stockfish/fairy-stockfish-levelup_x86-64.exe') : undefined);
  if (!options.report && !enginePath) throw new Error('Set FAIRY_STOCKFISH_PATH or --engine on Linux/macOS.');
  if (enginePath && sha(fs.readFileSync(enginePath)) === LEGACY_ENGINE_SHA256) throw new Error('Select the supported LevelUp engine, not the legacy executable.');
  let overlay, unlock;
  try {
    if (options.check) overlay = requireOverlay(ensure({ ...OVERLAY, root: sourceRoot }));
    else {
      const root = path.resolve(options.out || options.resume || options.report);
      if (options.out) fs.mkdirSync(root, { recursive: true }); directory(root);
      unlock = acquireLock(root, FORMAT, LOCK);
      if (options.out) {
        if (fs.readdirSync(root).some(name => name !== LOCK)) throw new Error('Use an empty directory for a new gated pilot.');
        const owner = { schemaVersion: 1, format: FORMAT, jobs: options.jobs, directory: null };
        atomic(path.join(root, OWNER), JSON.stringify(owner) + '\n');
        overlay = requireOverlay(ensure({ ...OVERLAY, root: sourceRoot, cacheDirectory: path.join(root, 'runtime') }));
        atomic(path.join(root, OWNER), JSON.stringify({ ...owner, directory: path.relative(root, overlay.directory).split(path.sep).join('/'), manifestSha256: overlay.manifestSha256 }) + '\n');
      } else {
        const owner = json(path.join(root, OWNER));
        if (owner.schemaVersion !== 1 || owner.format !== FORMAT || !/^runtime\/[a-z0-9-]+$/.test(owner.directory || '')) throw new Error('No complete gated runtime is owned by this folder. Keep it and start a fresh output folder if setup was interrupted.');
        overlay = requireOverlay(open({ directory: path.join(root, owner.directory), manifestSha256: owner.manifestSha256 }));
      }
    }
    return await (execute || require(overlay.entry).runStudy)(args, { enginePath, overlaySha256: overlay.manifestSha256, log });
  } finally { unlock?.(); }
}
return { ROOT, FORMAT, OWNER, MANIFEST, LOCK, OVERLAY, HELP, REPORT_EVERY_GAMES, parseArgs, atomic,
  requireOverlay, validateOutput, materializeProfiles, latestRecords, readRecords, summarize, renderReport,
  writeReport, preflightGroup, playGame, controls, runStudy, main, applyOpening, openingFor };
}

module.exports = { createGatedStudy };
