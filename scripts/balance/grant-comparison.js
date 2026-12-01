'use strict';

// Offline evidence snapshots. Collection keeps the original run directories
// and their owned runtimes; this adapter never starts an engine or a match.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { openResearchOverlay } = require('./research-overlay');
const { acquireLock } = require('./storage');

const FORMAT = 'levelup-grant-comparison-001';
const OWNER = 'comparison-archive.json';
const REPORTS = ['comparison.json', 'comparison.md'];
const LOCK = '.grant-comparison.lock';
const SOURCE = Object.freeze({
  parent: { format: 'levelup-grant-design-screen-001', overlay: 'grant-design-screen-v19-001',
    entry: 'scripts/grant-design-screen.js', plan: 'scripts/balance/grant-design-screen-plan.js',
    definitions: 'src/balance-designs-grant-screen.js' },
  followup: { format: 'levelup-grant-design-followup-001', overlay: 'grant-design-followup-v19-001',
    entry: 'scripts/grant-design-followup.js', plan: 'scripts/balance/grant-design-followup-plan.js',
    definitions: 'src/balance-designs-grant-followup.js' },
});
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const md = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
const pct = value => value === null ? '—' : (value * 100).toFixed(2) + '%';
function ordinaryDirectory(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Use ordinary source and output directories, without symbolic links.');
}
function readOrdinary(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Grant evidence files cannot be missing, linked or nonregular.');
  return fs.readFileSync(file);
}
function relative(file) {
  if (typeof file !== 'string' || !file || file.includes('\\') || path.posix.isAbsolute(file)
    || file.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid comparison archive path.');
  return file;
}
function canonical(file) {
  if (fs.existsSync(file)) return fs.realpathSync(file);
  return path.join(canonical(path.dirname(file)), path.basename(file));
}
const overlaps = (a, b) => a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep);
function assertUnlocked(root) {
  if (fs.readdirSync(root).some(name => /(?:\.lock|\.lock\.reclaim)$/.test(name))) throw new Error('Stop source workers cleanly before copying grant evidence.');
}

async function readSource(directory, role) {
  const descriptor = SOURCE[role]; if (!descriptor) throw new Error('Choose a parent or follow-up source.');
  const root = path.resolve(directory); ordinaryDirectory(root); assertUnlocked(root);
  const captures = [], artifacts = new Map();
  const capture = (name, optional = false) => {
    relative(name); const file = path.join(root, name);
    const bytes = optional && !fs.existsSync(file) ? null : readOrdinary(file);
    captures.push({ file, sha256: bytes === null ? null : sha(bytes) });
    artifacts.set(name, bytes || Buffer.alloc(0)); return bytes;
  };
  const owner = JSON.parse(capture('gated-runtime.json'));
  if (owner.schemaVersion !== 1 || owner.format !== descriptor.format || !/^runtime\/[a-z0-9-]+$/.test(owner.directory || '')) throw new Error('The source is not the expected owned grant experiment.');
  const overlay = openResearchOverlay({ directory: path.join(root, owner.directory), manifestSha256: owner.manifestSha256 });
  if (overlay.manifest.name !== descriptor.overlay || overlay.manifest.entryFile !== descriptor.entry
    || overlay.manifest.definitionFile !== descriptor.definitions) throw new Error('The source owns a different grant runtime.');
  const command = require(overlay.entry), manifest = JSON.parse(capture('gated-run.json'));
  const plan = require(path.join(overlay.directory, descriptor.plan)).buildPlan();
  if (manifest.schemaVersion !== 1 || manifest.format !== descriptor.format || manifest.planHash !== sha(plan)
    || !isDeepStrictEqual(manifest.plan, plan) || manifest.overlaySha256 !== overlay.manifestSha256
    || owner.jobs !== manifest.jobs || !Number.isInteger(manifest.jobs) || manifest.jobs < 1 || manifest.jobs > 16
    || !/^[a-f0-9]{64}$/.test(manifest.engineSha256 || '')) throw new Error('The source grant engine, ownership or plan identity changed.');
  command.validateOutput(root);
  const profiles = path.join(root, 'profiles'); ordinaryDirectory(profiles);
  const expectedProfiles = plan.groups.flatMap(group => [`${group.id}.ini`, `${group.id}.json`]).sort();
  if (!isDeepStrictEqual(fs.readdirSync(profiles).sort(), expectedProfiles)) throw new Error('The source profiles differ from the frozen declaration.');
  for (const group of plan.groups) {
    if (capture(`profiles/${group.id}.ini`).toString('utf8') !== group.profile.config
      || !isDeepStrictEqual(JSON.parse(capture(`profiles/${group.id}.json`)), { registry: group.registry, profile: group.profile })) throw new Error('A source grant profile changed.');
  }
  capture('games.jsonl', true);
  for (const file of [...overlay.manifest.files.map(row => row.file), '.research-overlay.json']) capture(`${owner.directory}/${file}`);
  const makeRules = require(path.join(overlay.directory, 'scripts/balance/grant-gating.js')).createGatedRules;
  const records = await command.readRecords(root, manifest, makeRules);
  const report = command.summarize(manifest, records);
  const source = { role, runId: manifest.runId, format: manifest.format, planId: plan.id,
    planHash: manifest.planHash, engineSha256: manifest.engineSha256, overlaySha256: overlay.manifestSha256,
    attempts: records.length, scoredGames: report.scoredGames, incompleteTailBytes: records.incompleteTailBytes || 0 };
  const verify = () => {
    assertUnlocked(root); command.validateOutput(root);
    if (!isDeepStrictEqual(fs.readdirSync(profiles).sort(), expectedProfiles)) throw new Error('Source profiles changed during the copy.');
    for (const row of captures) {
      if (row.sha256 === null ? fs.existsSync(row.file) : sha(readOrdinary(row.file)) !== row.sha256) throw new Error('Source changed during the copy; stop workers and create a new snapshot.');
    }
    openResearchOverlay({ directory: overlay.directory, manifestSha256: overlay.manifestSha256 });
  };
  verify();
  return { root, artifacts, manifest, plan, report, source, verify };
}

function basket(group) {
  return group.comparisons.map(row => ({ army: row.boardArmy, cost: row.upgradePoints, kind: row.kind,
    openings: group.schedule.filter(game => game.comparisonId === row.id).map(game => ({
      color: game.aColor, id: game.openingId, moves: game.openingMoves,
    })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  })).sort((a, b) => JSON.stringify(a.army).localeCompare(JSON.stringify(b.army)));
}
function compareSources(parent, followup) {
  if (parent.source.runId === followup.source.runId) throw new Error('Comparison needs distinct original and follow-up runs.');
  if (followup.plan.parent?.id !== parent.plan.id || followup.plan.parent?.hash !== parent.plan.hash) throw new Error('The follow-up names a different original grant declaration.');
  if (parent.source.engineSha256 !== followup.source.engineSha256
    || !isDeepStrictEqual(parent.plan.settings, followup.plan.settings)
    || !isDeepStrictEqual(parent.plan.roster, followup.plan.roster)) throw new Error('Matched grant comparisons require the same engine, settings and board roster priors.');
  const comparisons = followup.plan.groups.map(group => {
    const baseline = parent.plan.groups.find(row => row.grant.id === group.grant.baselineId);
    if (!baseline || baseline.grant.cost !== group.grant.cost || !isDeepStrictEqual(basket(baseline), basket(group))
      || !isDeepStrictEqual(baseline.profile.deployment, group.profile.deployment)) throw new Error('A follow-up grant does not match its declared original basket and deployment policy.');
    const definitions = value => value.registry.definitions.filter(body => body.placement !== 'reserve');
    if (!isDeepStrictEqual(definitions(baseline), definitions(group))) throw new Error('A matched board definition changed.');
    const before = parent.report.groups.find(row => row.id === baseline.id), after = followup.report.groups.find(row => row.id === group.id);
    return { baselineId: baseline.grant.id, baseline: before, candidateId: group.grant.id, candidate: after,
      sameGrantPrior: isDeepStrictEqual(baseline.grant.searchPrior, group.grant.searchPrior) };
  });
  return { schemaVersion: 1, format: FORMAT, sources: [parent.source, followup.source], settings: parent.plan.settings,
    reusedOriginalScoredGames: parent.report.scoredGames, followupScoredGames: followup.report.scoredGames,
    retainedScoredGames: parent.report.scoredGames + followup.report.scoredGames,
    groups: [...parent.report.groups.map(group => ({ source: 'original', ...group })),
      ...followup.report.groups.map(group => ({ source: 'follow-up', ...group }))], comparisons,
    interpretation: 'The original and follow-up retain separate immutable runs and definitions. Only complete same-opening color pairs score. Original games are reused for baseline rows, never replayed as new strength games or appended under new design identities. Matching baskets and search settings do not make four related prefixes independent samples. Grant priors can differ between movements and are reported; results are not material estimates or a universal cross-cost ranking. KN remains recorded at its original cost six; a future cost-seven test is separate.' };
}
function renderReport(report) {
  const lines = ['# Grant design follow-up comparison', '', `${report.reusedOriginalScoredGames} original scored games reused; ${report.followupScoredGames} follow-up scored games; ${report.retainedScoredGames} retained in total.`, '', report.interpretation, '',
    '| Source | Movement | Trial cost | W / D / L | Full score | Available score | Pairs | White | Black | MG / EG |',
    '| --- | --- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const group of report.groups) lines.push(`| ${group.source} | ${md(group.grant.movement)} | ${group.grant.cost} | ${group.wins} / ${group.draws} / ${group.losses} | ${pct(group.score)} | ${pct(group.availableScore)} | ${group.coverage.represented}/${group.coverage.total} | ${pct(group.whiteScore)} | ${pct(group.blackScore)} | ${group.grant.searchPrior.mg} / ${group.grant.searchPrior.eg} |`);
  lines.push('', '## Matched baseline comparisons', '', 'All rows retain the same board opponents, homes, opening cases, physical colors, search settings and engine. Available scores with incomplete coverage are provisional. Differing grant priors mean this tests the declared engine policies as well as the changed movement.', '',
    '| Original | Candidate | Cost | Original full score | Candidate full score | Same grant prior |', '| --- | --- | ---: | ---: | ---: | :--- |');
  for (const row of report.comparisons) lines.push(`| ${md(row.baseline.grant.movement)} | ${md(row.candidate.grant.movement)} | ${row.candidate.grant.cost} | ${pct(row.baseline.score)} | ${pct(row.candidate.score)} | ${row.sameGrantPrior ? 'yes' : 'no'} |`);
  lines.push('', 'Original source and follow-up source keep their recorded trial costs. No original design is silently promoted, repriced or removed.', '');
  return lines.join('\n');
}
function writeReports(root, report) {
  const contents = [JSON.stringify(report, null, 2) + '\n', renderReport(report)];
  REPORTS.forEach((name, index) => {
    const file = path.join(root, name);
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('Refusing a linked comparison report.');
    fs.writeFileSync(file, contents[index]);
  });
  return { report, markdown: path.join(root, 'comparison.md') };
}
async function createArchive({ parent, followup, out }, { load = readSource } = {}) {
  const roots = [parent, followup].map(file => path.resolve(file)), output = path.resolve(out);
  for (const source of roots) if (overlaps(canonical(source), canonical(output))) throw new Error('Use an output outside both grant sources.');
  if (overlaps(canonical(roots[0]), canonical(roots[1]))) throw new Error('Use independent original and follow-up source folders.');
  if (fs.existsSync(output)) { ordinaryDirectory(output); if (fs.readdirSync(output).length) throw new Error('Use a new empty comparison output.'); }
  const first = await load(roots[0], 'parent'), second = await load(roots[1], 'followup');
  const report = compareSources(first, second);
  fs.mkdirSync(output, { recursive: true }); const unlock = acquireLock(output, FORMAT, LOCK);
  try {
    if (fs.readdirSync(output).some(name => name !== LOCK)) throw new Error('Use a new empty comparison output.');
    const files = [];
    for (const [role, input] of [['parent', first], ['followup', second]]) for (const [name, bytes] of input.artifacts) {
      const file = `${role}/${relative(name)}`, target = path.join(output, file);
      fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, bytes, { flag: 'wx' });
      files.push({ file, bytes: bytes.length, sha256: sha(bytes) });
    }
    first.verify(); second.verify();
    const payload = { schemaVersion: 1, format: FORMAT, createdAt: new Date().toISOString(), sources: report.sources,
      files: files.sort((a, b) => a.file.localeCompare(b.file)) };
    fs.writeFileSync(path.join(output, OWNER), JSON.stringify({ ...payload, sha256: sha(payload) }, null, 2) + '\n', { flag: 'wx' });
    return writeReports(output, report);
  } finally { unlock(); }
}
async function reportArchive(directory, { load = readSource } = {}) {
  const root = path.resolve(directory); ordinaryDirectory(root);
  const unlock = acquireLock(root, FORMAT, LOCK);
  try {
    const owner = JSON.parse(readOrdinary(path.join(root, OWNER))), { sha256, ...payload } = owner;
    if (owner.schemaVersion !== 1 || owner.format !== FORMAT || sha256 !== sha(payload) || !Array.isArray(owner.files)) throw new Error('Comparison archive ownership changed.');
    const allowed = new Set([OWNER, LOCK, ...REPORTS]), directories = new Set(['']);
    for (const row of owner.files) {
      relative(row.file);
      if (!/^(parent|followup)\//.test(row.file) || allowed.has(row.file) || !Number.isSafeInteger(row.bytes)
        || !/^[a-f0-9]{64}$/.test(row.sha256)) throw new Error('Invalid comparison evidence inventory.');
      allowed.add(row.file);
      const parts = row.file.split('/'); parts.pop();
      for (let count = 1; count <= parts.length; count++) directories.add(parts.slice(0, count).join('/'));
      const bytes = readOrdinary(path.join(root, row.file));
      if (bytes.length !== row.bytes || sha(bytes) !== row.sha256) throw new Error('Copied comparison evidence changed.');
    }
    function walk(name = '') {
      ordinaryDirectory(path.join(root, name));
      for (const child of fs.readdirSync(path.join(root, name))) {
        const file = name ? `${name}/${child}` : child, stat = fs.lstatSync(path.join(root, file));
        if (stat.isSymbolicLink()) throw new Error('Comparison archives cannot contain symbolic links.');
        if (stat.isDirectory()) { if (!directories.has(file)) throw new Error('Foreign comparison directory.'); walk(file); }
        else if (!allowed.has(file) || !stat.isFile()) throw new Error('Foreign comparison file.');
      }
    }
    walk();
    const parent = await load(path.join(root, 'parent'), 'parent'), followup = await load(path.join(root, 'followup'), 'followup');
    const report = compareSources(parent, followup);
    if (!isDeepStrictEqual(report.sources, owner.sources)) throw new Error('Copied grant source identities changed.');
    return writeReports(root, report);
  } finally { unlock(); }
}

module.exports = { FORMAT, OWNER, REPORTS, SOURCE, readSource, basket, compareSources, renderReport, createArchive, reportArchive };
