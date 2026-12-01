#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { openResearchOverlay } = require('./balance/research-overlay');
const roster = require('../src/release-roster-v19');
const reports = require('./balance/v19-release-report');
const FORMAT = 'levelup-v19-release-filter-001';
const OWNER = 'release-filter.json';
const REPORTS = ['release-report.json', 'release-report.md', 'release-matrix.md', 'release-cells.csv'];
const sha = value => createHash('sha256').update(value).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const HELP = `Copy and score the proposed fifteen-design release roster without new games.

  npm.cmd run balance:v19:release -- --run CROSS_RUN --out NEW_DIRECTORY
  npm.cmd run balance:v19:release -- --cells cross-cells.csv --out NEW_DIRECTORY
  npm.cmd run balance:v19:release -- --report FILTER_DIRECTORY

The selection is Strider/Cavalier/Acolyte/Halberdier/Duchess at L1,
Flanker/Nightrider/Prelate/Wayfarer/Matriarch at L2, and
Ranger/Pegasus/Crusader/Vanguard/Amazon at L3. It contains 24 legal
L1+L2 teams and 120 cells; Duchess+Matriarch is unavailable.

--run copies selected original journal rows, all attempts, source profiles,
registries, priors, schedules and native-preflight metadata. Stop source
workers first. Parent files are read only; changed sources abort the copy.
Use a new output folder for each newer snapshot. --report verifies and
recalculates the copied archive without its original parent or any engine.

--cells is a report-only preview of aggregate CSV counts. It cannot copy
histories or reconstruct shared-opening uncertainty. Its optional Cavalier/
Scout appendix uses the same represented partner/opponent basket.
Neither mode changes a balance result, movement, engine value or public UI.
`;

function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const result = {};
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (!['--run', '--cells', '--out', '--report'].includes(flag) || result[flag.slice(2)] !== undefined) throw new Error('Use --run SOURCE --out NEW_DIRECTORY, --cells CSV --out NEW_DIRECTORY, or --report DIRECTORY.');
    const value = args[++index]; if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value.`);
    result[flag.slice(2)] = value;
  }
  if (['run', 'cells', 'report'].filter(key => result[key]).length !== 1 || Boolean(result.out) === Boolean(result.report)) throw new Error('Choose one source mode and a new output, or --report alone.');
  return result;
}
function ordinaryDirectory(directory) {
  const stat = fs.lstatSync(directory); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Use an ordinary directory, not a symbolic link.');
}
function relativeFile(file) {
  if (typeof file !== 'string' || !file || file.includes('\\') || path.posix.isAbsolute(file)
    || file.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid archived relative file path.');
  return file;
}
function readOrdinary(file) {
  const stat = fs.lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Expected an ordinary file: ${file}.`);
  return fs.readFileSync(file);
}
function assertUnlocked(root, recursive = false) {
  for (const name of fs.readdirSync(root)) {
    const file = path.join(root, name), stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) throw new Error('Source links are not supported.');
    if (/(?:\.lock|\.lock\.reclaim)$/.test(name)) throw new Error(`Stop source workers and resolve their locks before copying: ${file}.`);
    if (recursive && stat.isDirectory()) assertUnlocked(file, true);
  }
}
function selectedGroups(plan) {
  return plan.groups().filter(group => roster.includes(group.l1.id, 1) && roster.includes(group.l2.id, 2));
}

/** This reader deliberately avoids cross.stageState: that helper cleans up
 * abandoned source atomic files. Filtering is completely read only. */
function readSource(directory) {
  const root = path.resolve(directory); ordinaryDirectory(root); assertUnlocked(root);
  const captures = [], artifacts = new Map();
  const capture = (file, output) => {
    const bytes = readOrdinary(file); captures.push({ file, sha256: sha(bytes), bytes: bytes.length });
    if (output) artifacts.set(relativeFile(output), bytes); return bytes;
  };
  const owner = JSON.parse(capture(path.join(root, 'cross-runtime.json'), 'source/source-owner.json'));
  if (owner.schemaVersion !== 1 || owner.format !== 'levelup-v19-cross-level-runtime-owner'
    || owner.study !== 'cross-level' || !/^runtime\/[a-z0-9-]+$/.test(owner.directory || '')) throw new Error('Use a completed owned cross-level setup as the source.');
  const overlay = require('./v19-cross-level').requireCrossOverlay(openResearchOverlay({ directory: path.join(root, owner.directory), manifestSha256: owner.manifestSha256 }));
  const command = require(overlay.entry), manifest = JSON.parse(capture(path.join(root, 'cross-panel.json'), 'source/source-panel.json'));
  const planFile = { 'levelup-v19-cross-level-001': 'scripts/balance/v19-cross-level-plan.js',
    'levelup-v19-cross-level-002': 'scripts/balance/v19-cross-level-plan-002.js' }[manifest.format];
  if (!planFile) throw new Error('This source is not a supported cross-level campaign.');
  const plan = require(path.join(overlay.directory, planFile));
  command.validateManifest(manifest, plan, overlay.manifestSha256); command.validateRoot(root, manifest, plan);
  const state = JSON.parse(capture(path.join(root, 'cross-state.json'), 'source/source-state.json'));
  if (state.runId !== manifest.runId || !plan.OPENING_TARGETS.includes(state.targetOpenings) || state.targetOpenings < manifest.initialOpenings
    || owner.jobs !== manifest.jobs || owner.initialOpenings !== manifest.initialOpenings) throw new Error('The source target/worker ownership changed.');
  capture(path.join(overlay.directory, '.research-overlay.json'), 'source/source-runtime-receipt.json');
  const groups = selectedGroups(plan), groupIds = new Set(groups.map(row => row.id));
  if (groups.length !== 24 || reports.declaredCells().filter(row => row.available).length !== 120) throw new Error('The parent does not cover the proposed roster.');
  for (const body of roster.BODIES) if (!plan.candidates(body.level).some(row => row.id === body.id)) throw new Error('The parent roster lacks a proposed design.');
  const tools = require(path.join(overlay.directory, 'scripts/version17-balance.js'));
  const checker = require(path.join(overlay.directory, 'scripts/balance/v17-report.js'));
  const contexts = [];
  for (const descriptor of plan.selectedStages(state.targetOpenings, manifest).filter(row => groupIds.has(row.groupId))) {
    const stage = path.join(root, descriptor.directory);
    if (!fs.existsSync(stage)) continue;
    ordinaryDirectory(stage); assertUnlocked(stage, true);
    if (!fs.existsSync(path.join(stage, 'run.json'))) {
      if (fs.readdirSync(stage).some(name => name !== 'v17-preflight.json'
        && !/^\.v17-[a-f0-9-]{36}\.tmp$/.test(name))) throw new Error('Source stage contains data without its original run manifest.');
      if (fs.existsSync(path.join(stage, 'v17-preflight.json'))) {
        const proof = JSON.parse(capture(path.join(stage, 'v17-preflight.json')));
        tools.validatePreflight(proof, plan.getStageDeclaration(descriptor.id));
      }
      continue;
    }
    const declaration = plan.getStageDeclaration(descriptor.id), prefix = `stages/${descriptor.id}`;
    const rawManifest = JSON.parse(capture(path.join(stage, 'run.json'), `${prefix}/source-run.json`));
    for (const rule of rawManifest.rulesProfiles || []) relativeFile(rule.file);
    const input = tools.readReportInput(stage, declaration);
    if (!isDeepStrictEqual(input.manifest, rawManifest)) throw new Error('Source manifest changed while being read.');
    if (input.manifest.parallel?.jobs !== manifest.jobs) throw new Error('A source stage changed worker count.');
    command.validateStageIdentities([{ state: input }], manifest);
    checker.createV17Report({ ...declaration, ...input });
    const proofBytes = capture(path.join(stage, 'v17-preflight.json'), `${prefix}/source-preflight.json`);
    if (sha(proofBytes) !== input.source.nativePreflight.sha256) throw new Error('Source preflight changed while being read.');
    for (const rule of rawManifest.rulesProfiles) {
      const bytes = capture(path.join(stage, rule.file), `${prefix}/${rule.file}`);
      if (bytes.toString('utf8').replace(/\r\n/g, '\n') !== input.manifest.designProfile.config) throw new Error('Source rules changed while being read.');
    }
    const journal = fs.existsSync(path.join(stage, 'games.jsonl')) ? capture(path.join(stage, 'games.jsonl')) : Buffer.alloc(0);
    const boundary = journal.lastIndexOf(10) + 1;
    if (sha(journal.subarray(0, boundary)) !== input.source.completePrefixSha256 || boundary !== input.source.completePrefixBytes
      || journal.length !== input.source.observedBytes) throw new Error('Source journal changed while being read.');
    const selected = new Set(declaration.metadata.comparisons.filter(roster.selected).map(row => row.id));
    const lines = journal.subarray(0, boundary).toString('utf8').split(/(?<=\n)/).filter(line => line.trim() && selected.has(JSON.parse(line).comparisonId));
    const records = lines.map(JSON.parse);
    artifacts.set(`${prefix}/games.jsonl`, Buffer.from(lines.join('')));
    artifacts.set(`${prefix}/source-declaration.json`, Buffer.from(JSON.stringify(declaration, null, 2) + '\n'));
    contexts.push({ id: descriptor.id, directory: prefix, descriptor,
      selectedComparisonIds: [...selected], sourceJournal: input.source,
      manifest: input.manifest, declaration, records });
  }
  return { root, captures, artifacts, contexts, overlay,
    source: { runId: manifest.runId, campaignFormat: manifest.format, selectionReceipt: manifest.selectionReceipt,
      overlaySha256: overlay.manifestSha256, targetOpenings: state.targetOpenings, identity: manifest.identity }, targetOpenings: state.targetOpenings };
}

function journalReport(contexts, source, targetOpenings) {
  const observations = new Map(), progress = { journalLines: 0, copiedAttempts: 0, duplicateCopies: 0,
    completed: 0, truncated: 0, error: 0, aborted: 0, historicalErrors: 0, unpairedCompleted: 0 };
  const checked = require('./balance/v17-report').createV17Report;
  for (const context of contexts) {
    checked({ ...context.declaration, manifest: context.manifest, records: context.records });
    const metadata = new Map(context.declaration.metadata.comparisons.filter(roster.selected).map(row => [row.id, row]));
    const attempts = new Set(), latest = new Map();
    for (const record of context.records) {
      if (!metadata.has(record.comparisonId)) throw new Error('An archive contains a game outside the selected release roster.');
      progress.journalLines++; const attempt = JSON.stringify([record.id, record.attempt]);
      if (!attempts.has(attempt)) { attempts.add(attempt); progress.copiedAttempts++; if (record.status === 'error') progress.historicalErrors++; }
      else progress.duplicateCopies++;
      if (!latest.has(record.id) || latest.get(record.id).attempt < record.attempt) latest.set(record.id, record);
    }
    const pairs = new Map();
    for (const record of latest.values()) {
      progress[record.status]++;
      const rows = pairs.get(record.pairId) || []; rows.push(record); pairs.set(record.pairId, rows);
    }
    for (const rows of pairs.values()) {
      if (rows.length !== 2 || !rows.every(row => row.status === 'completed')) {
        progress.unpairedCompleted += rows.filter(row => row.status === 'completed').length; continue;
      }
      const cell = metadata.get(rows[0].comparisonId);
      if (!observations.has(cell.id)) observations.set(cell.id, { ...cell, games: 0, wins: 0, draws: 0, losses: 0,
        whiteScores: [], blackScores: [], openingIds: new Set() });
      const value = observations.get(cell.id);
      if (value.openingIds.has(rows[0].openingId)) throw new Error('An opening/color pair is duplicated between copied stages.');
      value.openingIds.add(rows[0].openingId);
      for (const row of rows) {
        const score = row.result === '1/2-1/2' ? 0.5 : Number((row.result === '1-0') === (row.aColor === 'w'));
        value.games++; value[score === 1 ? 'wins' : score === 0.5 ? 'draws' : 'losses']++;
        value[row.aColor === 'w' ? 'whiteScores' : 'blackScores'].push(score);
      }
    }
  }
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  const cells = [...observations.values()].map(row => ({ designL1: row.designL1, designL2: row.designL2, designL3: row.designL3,
    games: row.games, wins: row.wins, draws: row.draws, losses: row.losses,
    score: (row.wins + row.draws / 2) / row.games, whiteScore: mean(row.whiteScores), blackScore: mean(row.blackScores),
    completePairs: row.games / 2, openings: row.openingIds.size }));
  return reports.reportFromCells(cells, { mode: 'copied-journals', source, targetOpenings, progress });
}
function writeReports(root, report) {
  const contents = [JSON.stringify(report, null, 2) + '\n', reports.renderReport(report), reports.renderMatrix(report), reports.renderCsv(report)];
  REPORTS.forEach((name, index) => {
    const file = path.join(root, name); if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('Refusing a linked report.');
    fs.writeFileSync(file, contents[index]);
  });
  return { report: path.join(root, 'release-report.md'), matrix: path.join(root, 'release-matrix.md'), csv: path.join(root, 'release-cells.csv') };
}
function verifyCaptures(input) {
  assertUnlocked(input.root);
  for (const capture of input.captures) if (sha(readOrdinary(capture.file)) !== capture.sha256) throw new Error('Source changed during the copy; preserve it and retry after all workers stop.');
  for (const context of input.contexts) assertUnlocked(path.join(input.root, context.descriptor.directory), true);
  openResearchOverlay({ directory: input.overlay.directory, manifestSha256: input.overlay.manifestSha256 });
}
function existingReport(directory) {
  const root = path.resolve(directory); ordinaryDirectory(root);
  const owner = json(path.join(root, OWNER));
  const { manifestSha256, ...payload } = owner;
  if (owner.format !== FORMAT || owner.selectionId !== roster.ID || manifestSha256 !== sha(JSON.stringify(payload))
    || !isDeepStrictEqual(owner.roster, roster.TIERS) || !Array.isArray(owner.files)) throw new Error('Filtered archive ownership changed.');
  const expected = new Set([OWNER, ...owner.files.map(row => relativeFile(row.file)), ...REPORTS]);
  if (new Set(owner.files.map(row => row.file)).size !== owner.files.length) throw new Error('Filtered evidence inventory repeats a file.');
  const directories = new Set(['']);
  for (const file of expected) {
    const parts = file.split('/'); parts.pop();
    for (let count = 1; count <= parts.length; count++) directories.add(parts.slice(0, count).join('/'));
  }
  function walk(relative = '') {
    for (const name of fs.readdirSync(path.join(root, relative))) {
      const file = relative ? `${relative}/${name}` : name, stat = fs.lstatSync(path.join(root, file));
      if (stat.isSymbolicLink()) throw new Error('Filtered archives cannot contain symbolic links.');
      if (stat.isDirectory()) { if (!directories.has(file)) throw new Error('Foreign directory in filtered archive.'); walk(file); }
      else if (!expected.has(file)) throw new Error('Foreign file in filtered archive.');
    }
  }
  walk();
  for (const file of owner.files) { const bytes = readOrdinary(path.join(root, file.file)); if (bytes.length !== file.bytes || sha(bytes) !== file.sha256) throw new Error(`Copied evidence changed: ${file.file}.`); }
  let report;
  if (owner.mode === 'csv-preview') report = reports.csvReport(fs.readFileSync(path.join(root, 'source/cross-cells.csv'), 'utf8'), owner.source);
  else if (owner.mode === 'copied-journals') {
    const contexts = owner.contexts.map(row => ({ ...row, directory: relativeFile(row.directory),
      manifest: json(path.join(root, row.directory, 'source-run.json')),
      declaration: json(path.join(root, row.directory, 'source-declaration.json')),
      records: fs.readFileSync(path.join(root, row.directory, 'games.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse) }));
    report = journalReport(contexts, owner.source, owner.targetOpenings);
  } else throw new Error('Unsupported filtered archive mode.');
  return { report, files: writeReports(root, report) };
}
function exportArchive(options) {
  const output = path.resolve(options.out), sourcePath = path.resolve(options.run || options.cells);
  if (output === sourcePath || output.startsWith(sourcePath + path.sep) || sourcePath.startsWith(output + path.sep)) throw new Error('Keep the output separate from its source.');
  if (fs.existsSync(output)) { ordinaryDirectory(output); if (fs.readdirSync(output).length) throw new Error('Use a new empty output directory. Existing archives can be read with --report.'); }
  let input, report, source, artifacts, contexts = [];
  if (options.run) {
    input = readSource(sourcePath); source = input.source; artifacts = input.artifacts;
    report = journalReport(input.contexts, source, input.targetOpenings);
    contexts = input.contexts.map(({ records, manifest, declaration, ...row }) => row);
  } else {
    const bytes = readOrdinary(sourcePath); source = { file: path.basename(sourcePath), sha256: sha(bytes), bytes: bytes.length };
    artifacts = new Map([['source/cross-cells.csv', bytes]]); report = reports.csvReport(bytes.toString('utf8'), source);
  }
  if (input) verifyCaptures(input);
  else if (sha(readOrdinary(sourcePath)) !== source.sha256) throw new Error('Source CSV changed during the read.');
  fs.mkdirSync(output, { recursive: true });
  for (const [file, bytes] of artifacts) {
    const target = path.join(output, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, bytes, { flag: 'wx' });
  }
  const payload = { schemaVersion: 1, format: FORMAT, runId: randomUUID(), createdAt: new Date().toISOString(),
    selectionId: roster.ID, roster: roster.TIERS, mode: report.mode, source,
    targetOpenings: input?.targetOpenings ?? null, contexts,
    files: [...artifacts].map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: sha(bytes) })).sort((a, b) => a.file.localeCompare(b.file)) };
  fs.writeFileSync(path.join(output, OWNER), JSON.stringify({ ...payload, manifestSha256: sha(JSON.stringify(payload)) }, null, 2) + '\n', { flag: 'wx' });
  return { report, files: writeReports(output, report) };
}
function main(args = process.argv.slice(2), { log = console.log } = {}) {
  const options = parseArgs(args); if (options.help) { log(HELP); return; }
  const result = options.report ? existingReport(options.report) : exportArchive(options);
  const totals = result.report.overall.teams;
  log(`${result.report.mode === 'csv-preview' ? 'CSV preview; no game histories copied' : 'Selected original games copied'}: ${totals.games} paired games, ${totals.representedCells}/120 cells, team score ${totals.availableScore === null ? 'unavailable' : (totals.availableScore * 100).toFixed(2) + '%'}.`);
  log(`Report: ${result.files.report}`); return result;
}
if (require.main === module) { try { main(); } catch (error) { console.error(`Release roster filter: ${error.message}`); process.exitCode = 1; } }
module.exports = { FORMAT, OWNER, HELP, parseArgs, readSource, journalReport, exportArchive, existingReport, main };
