#!/usr/bin/env node
'use strict';

// Read a saved summary without opening its owner, acquiring its lock, replaying
// journals or loading any engine. This also works while workers are active.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { renderMarkdown } = require('./balance/v20-army-stats');

const MAX_REPORT_BYTES = 64 * 1024 * 1024;
const HELP = `Display every army in a saved version-20 report

  npm.cmd run balance:v20:report -- --run balance-results/v20-six-point
  npm.cmd run balance:v20:report -- --run balance-results/v20-six-point --out reports/v20-armies.md

Reads report.json and army-panel.json, including while workers are running. The snapshot
may lag live progress until the runner's next full-report refresh. No engine,
journal replay or source-directory writes occur. --out must be outside the run.
--min-partner-pairs N changes the partner coverage threshold (default 8).
`;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const same = (actual, expected) => expected === null ? actual === null
  : typeof actual === 'number' && Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10;
function validateReport(report) {
  const fail = () => { throw new Error('Invalid saved army report totals or coverage.'); };
  if (!report || report.schemaVersion !== 1 || report.format !== 'levelup-v20-army-report-001'
    || !Array.isArray(report.armies) || report.armies.length < 2 || report.armies.length > 1000
    || ![1, 8, 16, 32, 64].includes(report.targetOpenings)
    || !['scheduledGames', 'finalizedGames', 'scoredGames'].every(key => integer(report[key]))
    || report.scoredGames % 2 || report.scoredGames > report.finalizedGames
    || report.finalizedGames > report.scheduledGames
    || report.scheduledGames !== report.armies.length * (report.armies.length - 1) * report.targetOpenings
    || typeof report.interpretation !== 'string') fail();
  let appearances = 0, points = 0, wins = 0, losses = 0;
  const keys = new Set();
  for (const [index, row] of report.armies.entries()) {
    if (!row || row.index !== index || typeof row.key !== 'string' || !row.key || keys.has(row.key)
      || typeof row.label !== 'string' || !row.label
      || !['games', 'wins', 'draws', 'losses', 'completePairs', 'scheduledPairs'].every(key => integer(row[key]))
      || row.games % 2 || row.games !== row.wins + row.draws + row.losses
      || row.completePairs !== row.games / 2
      || row.scheduledPairs !== (report.armies.length - 1) * report.targetOpenings
      || row.completePairs > row.scheduledPairs
      || !same(row.points, row.wins + row.draws / 2)
      || !same(row.whitePoints + row.blackPoints, row.points)
      || ![row.whitePoints, row.blackPoints].every(value => Number.isFinite(value) && value >= 0
        && value <= row.games / 2 && Number.isInteger(value * 2))
      || !same(row.availableScore, row.games ? row.points / row.games : null)
      || !same(row.score, row.completePairs === row.scheduledPairs ? row.points / row.games : null)
      || !same(row.whiteScore, row.games ? row.whitePoints / (row.games / 2) : null)
      || !same(row.blackScore, row.games ? row.blackPoints / (row.games / 2) : null)) fail();
    keys.add(row.key); appearances += row.games; points += row.points; wins += row.wins; losses += row.losses;
  }
  if (appearances !== report.scoredGames * 2 || points !== report.scoredGames || wins !== losses) fail();
  return report;
}
function ordinary(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('Use an ordinary saved report directory and file.');
  return stat;
}
function loadReport(directory) {
  const root = path.resolve(directory); ordinary(root, true);
  const file = path.join(root, 'report.json'); ordinary(file);
  // The writer uses rename-to-replace. Reading through one descriptor retains
  // one complete snapshot even if that pathname is replaced during the read.
  const fd = fs.openSync(file, 'r');
  let report;
  try {
    if (fs.fstatSync(fd).size > MAX_REPORT_BYTES) throw new Error('Saved army report exceeds the supported size.');
    report = JSON.parse(fs.readFileSync(fd, 'utf8'));
  } finally { fs.closeSync(fd); }
  validateReport(report);
  const manifestFile = path.join(root, 'army-panel.json'); ordinary(manifestFile);
  if (fs.statSync(manifestFile).size > MAX_REPORT_BYTES) throw new Error('Saved army declaration exceeds the supported size.');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const plan = manifest?.plan;
  const hash = createHash('sha256').update(JSON.stringify(plan ?? null)).digest('hex');
  if (manifest.schemaVersion !== 1 || manifest.format !== 'levelup-v20-army-panel-001'
    || typeof manifest.runId !== 'string' || !manifest.runId || manifest.runId !== report.runId
    || !/^[a-f0-9]{64}$/.test(manifest.engineSha256 || '') || manifest.engineSha256 !== report.engineSha256
    || ![1, 8, 16, 32, 64].includes(manifest.targetOpenings) || report.targetOpenings > manifest.targetOpenings
    || manifest.planHash !== hash || report.planHash !== hash
    || !Array.isArray(plan?.armies) || plan.armies.length !== report.armies.length
    || !isDeepStrictEqual(plan.settings, report.settings)
    || !isDeepStrictEqual(report.armies.map(row => [row.index, row.key, row.label]),
      plan.armies.map(row => [row.index, row.key, row.label]))) throw new Error('Saved army report does not match its declaration.');
  return { root, report, plan };
}
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const key = { '--run': 'run', '--out': 'out', '--min-partner-pairs': 'minPartnerPairs' }[args[index]];
    if (!key || options[key]) throw new Error('Choose --run DIRECTORY and optional --out FILE; see --help.');
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`--${key} needs a value.`);
    if (key === 'minPartnerPairs') {
      if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('--min-partner-pairs needs a positive whole number.');
      options[key] = Number(value);
    } else options[key] = value;
  }
  if (!options.run) throw new Error('Choose --run DIRECTORY.');
  return options;
}
function writeOutsideRun(root, selected, content) {
  const out = path.resolve(selected);
  let ancestor = path.dirname(out);
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const canonical = path.join(fs.realpathSync(ancestor), path.relative(ancestor, out));
  const source = fs.realpathSync(root);
  if (canonical === source || canonical.startsWith(source + path.sep)) throw new Error('--out must be outside the source run directory.');
  if (fs.existsSync(out) && ordinary(out).nlink > 1) throw new Error('Refusing to replace a linked report output.');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, content);
  return out;
}
function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), print = dependencies.print || (content => process.stdout.write(content));
  if (options.help) { print(HELP); return { help: true }; }
  const { root, report, plan } = loadReport(options.run);
  const pieces = dependencies.analyzePieces || require('./balance/v20-army-pieces').analyzePieces;
  const renderPieces = dependencies.renderPiecesMarkdown || require('./balance/v20-army-pieces').renderPiecesMarkdown;
  const content = renderMarkdown(report) + '\n' + renderPieces(pieces(report, plan, { minPartnerPairs: options.minPartnerPairs || 8 }))
    + '\nRead from the saved report.json snapshot; active workers may have newer games. No source files were changed.\n';
  if (options.out) return { report, out: writeOutsideRun(root, options.out, content) };
  print(content); return { report };
}
if (require.main === module) {
  try { main(); } catch (error) { console.error(`Army report: ${error.message}`); process.exitCode = 1; }
}
module.exports = { HELP, MAX_REPORT_BYTES, validateReport, loadReport, parseArgs, writeOutsideRun, main };
