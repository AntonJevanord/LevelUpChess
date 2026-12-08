#!/usr/bin/env node
'use strict';

// Saved telemetry only. No engines, proof searches, source repairs or exports.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const comparison = require('./puzzles/compare-mining');
const CAPS = Object.freeze([50000, 100000, 250000, 500000, 1000000]);
const HELP = `Audit saved puzzle proof costs and source cohorts

  node scripts/analyze-puzzle-cost.js --run INACTIVE_STUDY --out reports/puzzle-cost.md

Repeat --run for separate v2 mining/v3 study runs. --caps accepts ascending
positive visit caps, e.g. 50000,100000,250000,1000000. Output is Markdown plus
a JSON sidecar outside every source run. Sources must be stopped, with their
mining.json, complete candidates.jsonl and any original pack/sampling files.
No engine, new verification, rerun or source mutation is performed. Proof
visits and summed proof milliseconds are not native Stockfish nodes or total
wall time. Cap coverage describes recorded accepted-bank costs, not predicted
yield. Source skill is recognized only from documented full-family game IDs.
`;
const sha = value => createHash('sha256').update(value).digest('hex');
const count = (map, key) => { map[key] = (map[key] || 0) + 1; };
const numeric = value => Number.isSafeInteger(value) && value >= 0;
const esc = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { runs: [], caps: [...CAPS] }, seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (!['--run', '--out', '--caps'].includes(flag) || seen.has(flag) && flag !== '--run') throw new Error('Invalid or repeated option; see --help.');
    seen.add(flag); const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value.`);
    if (flag === '--run') options.runs.push(value);
    else if (flag === '--out') options.out = value;
    else {
      if (!/^\d+(,\d+)*$/.test(value)) throw new Error('Use comma-separated positive visit caps.');
      options.caps = value.split(',').map(Number);
      if (options.caps.length > 16 || options.caps.some((n, j) => !Number.isSafeInteger(n) || n < 1 || n > 10000000 || j && n <= options.caps[j - 1])) throw new Error('Caps must increase, between 1 and 10000000.');
    }
  }
  if (!options.runs.length || !options.out || !/\.md$/i.test(options.out)) throw new Error('Choose --run and --out FILE.md.');
  return options;
}
function snapshot(root) {
  if (['.puzzle-mining.lock', '.puzzle-mining.lock.reclaim'].some(file => fs.existsSync(path.join(root, file)))) throw new Error('Stop mining before cost analysis; no lock is removed.');
  return ['mining.json', 'candidates.jsonl', 'puzzles.json', 'sampling.jsonl'].map(file => {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) return [file, null];
    const s = fs.lstatSync(full); if (!s.isFile() || s.isSymbolicLink()) throw new Error('Use ordinary source files.');
    return [file, s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs];
  });
}
function cohort(row) {
  const p = row.provenance || row.puzzle?.provenance || {};
  const match = p.cohort === 'puzzle-only-full-family' && p.stageKey === 'full-family'
    && /^(equal-(?:4|8|12|16|20)|mixed-(?:4|8|12|16)-20)_[a-z0-9-]+_[wb]$/.exec(p.gameId || '');
  return match ? match[1] : `unmapped / ${p.cohort || 'unknown'}`;
}
function group() {
  return { candidates: 0, accepted: 0, mainProofs: 0, mainNodes: 0, mainMs: 0, mainMissingNodes: 0, mainMissingTime: 0,
    relevanceProofs: 0, relevanceNodes: 0, relevanceMs: 0, relevanceMissingNodes: 0, relevanceMissingTime: 0,
    decisions: Object.create(null), proofOutcomes: Object.create(null), games: new Set() };
}
function add(g, row) {
  g.candidates++; if (row.status === 'verified') g.accepted++;
  count(g.decisions, row.reason || row.status);
  const p = row.provenance || row.puzzle?.provenance;
  if (p?.gameId) g.games.add(JSON.stringify([p.runId || null, p.stageKey || null, p.gameId, p.attempt || null]));
  for (const [kind, proof] of [['main', row.proof], ['relevance', row.relevance?.proof || row.puzzle?.relevance?.proof]]) {
    if (!proof) continue;
    g[kind + 'Proofs']++; count(g.proofOutcomes, `${kind} / ${proof.reason || proof.status}`);
    if (numeric(proof.nodes)) g[kind + 'Nodes'] += proof.nodes; else g[kind + 'MissingNodes']++;
    if (Number.isFinite(proof.elapsedMs) && proof.elapsedMs >= 0) g[kind + 'Ms'] += proof.elapsedMs; else g[kind + 'MissingTime']++;
  }
}
function finish(g) { const { games, ...rest } = g; return { ...rest, observedGames: games.size }; }
function acceptedCost(row) {
  const relevance = row.relevance || row.puzzle?.relevance;
  let r = relevance?.proof?.nodes;
  if (!relevance?.proof && relevance?.classification === 'ordinary'
    && ['recorded-mating-tree-survives-demotion', 'no-changed-custom-movement-in-position'].includes(relevance.reason)) r = 0;
  return { main: numeric(row.proof?.nodes) ? row.proof.nodes : null, relevance: numeric(r) ? r : null };
}
async function auditRun(directory, caps = CAPS, { loadRun = comparison.loadRun } = {}) {
  const root = path.resolve(directory), before = snapshot(root), loaded = loadRun(root);
  if (!fs.existsSync(path.join(root, 'candidates.jsonl'))) throw new Error('Full candidates.jsonl is required for a bank/rejection cost audit.');
  const owner = JSON.parse(fs.readFileSync(path.join(root, 'mining.json')));
  if (!['levelup-puzzle-mining-v2', 'levelup-puzzle-mining-v3'].includes(owner.identity.format) || owner.hash !== loaded.ownerHash) throw new Error('Expected the same v2/v3 ownership receipt.');
  const total = group(), stages = Object.create(null), cohorts = Object.create(null), histograms = { main: {}, relevance: {} };
  const coverage = caps.map(cap => ({ cap, accepted: loaded.verified, mainFit: 0, bothFit: 0, unknownMain: 0, unknownBoth: 0, goals: {} }));
  let nodeLimited = 0, nodeLimitedVisits = 0, minimumLimitedVisits = 0, boundedWithoutLimit = 0;
  const stream = fs.createReadStream(path.join(root, 'candidates.jsonl'));
  const input = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try { for await (const line of input) {
    const row = JSON.parse(line), p = row.provenance || {};
    if (owner.identity.format.endsWith('v3')) {
      const { hash, ...body } = row;
      if (row.studyOwnerHash !== owner.hash || hash !== sha(JSON.stringify(body))) throw new Error('A v3 decision checksum or owner binding changed.');
    }
    add(total, row); const stage = p.kind || 'recorded', source = cohort(row);
    stages[stage] ||= group(); cohorts[source] ||= group(); add(stages[stage], row); add(cohorts[source], row);
    for (const [kind, proof] of [['main', row.proof], ['relevance', row.relevance?.proof || row.puzzle?.relevance?.proof]]) {
      if (!proof) continue;
      const bucket = !numeric(proof.nodes) ? 'missing nodes' : (caps.find(cap => proof.nodes <= cap) || null);
      const label = bucket === null ? `>${caps.at(-1)}` : bucket;
      histograms[kind][label] ||= { proofs: 0, nodes: 0, elapsedMs: 0, missingTime: 0 };
      const h = histograms[kind][label]; h.proofs++; h.nodes += proof.nodes || 0;
      if (Number.isFinite(proof.elapsedMs)) h.elapsedMs += proof.elapsedMs; else h.missingTime++;
    }
    if (row.proof?.reason === 'proof-node-limit') {
      nodeLimited++; if (numeric(row.proof.nodes)) nodeLimitedVisits += row.proof.nodes;
      const limit = row.proof.limits?.nodes ?? owner.settings.proofNodes;
      if (numeric(limit) && limit > 0) minimumLimitedVisits += limit; else boundedWithoutLimit++;
    }
    if (row.status === 'verified') for (const c of coverage) {
      const cost = acceptedCost(row);
      if (cost.main === null) c.unknownMain++; else if (cost.main <= c.cap) c.mainFit++;
      if (cost.main === null || cost.relevance === null) c.unknownBoth++;
      else if (cost.main <= c.cap && cost.relevance <= c.cap) { c.bothFit++; count(c.goals, `${row.puzzle.goal.type}/${row.puzzle.goal.moves}`); }
    }
  } } finally { input.close(); stream.destroy(); }
  if (!isDeepStrictEqual(before, snapshot(root)) || total.candidates !== loaded.candidates || total.accepted !== loaded.verified) throw new Error('Source snapshot changed during analysis.');
  return { directory: root, ownerHash: loaded.ownerHash, settings: loaded.settings, engineSha256: loaded.engineSha256,
    sourceFingerprint: loaded.sourceFingerprint, exported: loaded.exported, totals: finish(total),
    byStage: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, finish(v)])),
    byCohort: Object.fromEntries(Object.entries(cohorts).map(([k, v]) => [k, finish(v)])), histograms, acceptedCapCoverage: coverage,
    nodeLimited: { candidates: nodeLimited, recordedVisits: nodeLimitedVisits, minimumDeclaredVisits: minimumLimitedVisits,
      missingDeclaredLimit: boundedWithoutLimit, recordedVisitShare: total.mainNodes ? nodeLimitedVisits / total.mainNodes : null },
    snapshot: before };
}
function render(report) {
  const lines = ['# Saved puzzle proof costs', '', 'Read-only telemetry audit. No engine searches or puzzle re-verification.', ''];
  for (const run of report.runs) {
    lines.push(`## ${esc(path.basename(run.directory))}`, '',
      `${run.totals.candidates} decisions; ${run.totals.accepted} verified bank puzzles; ${run.exported ?? 'unknown'} exports.`, '',
      '| Stage | Decisions | Bank | Observed games | Main seconds | Relevance seconds | Main visits |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const [name, g] of Object.entries(run.byStage)) lines.push(`| ${esc(name)} | ${g.candidates} | ${g.accepted} | ${g.observedGames} | ${(g.mainMs / 1000).toFixed(3)} | ${(g.relevanceMs / 1000).toFixed(3)} | ${g.mainNodes} |`);
    lines.push('', '| Source cohort | Decisions | Bank | Observed games | Main seconds | Relevance seconds |', '| --- | ---: | ---: | ---: | ---: | ---: |');
    for (const [name, g] of Object.entries(run.byCohort)) lines.push(`| ${esc(name)} | ${g.candidates} | ${g.accepted} | ${g.observedGames} | ${(g.mainMs / 1000).toFixed(3)} | ${(g.relevanceMs / 1000).toFixed(3)} |`);
    lines.push('', '| Visit cap per proof | Accepted main fits | Accepted main + relevance fit | Costs unknown | Goals within both caps |', '| ---: | ---: | ---: | ---: | --- |');
    for (const c of run.acceptedCapCoverage) lines.push(`| ${c.cap} | ${c.mainFit}/${c.accepted} | ${c.bothFit}/${c.accepted} | ${c.unknownBoth} | ${esc(JSON.stringify(c.goals))} |`);
    lines.push('', '| Proof / visit bucket | Proofs | Visits | Summed seconds | Missing time |', '| --- | ---: | ---: | ---: | ---: |');
    for (const [kind, buckets] of Object.entries(run.histograms)) for (const [bucket, h] of Object.entries(buckets)) {
      lines.push(`| ${kind} / ${/^\d+$/.test(bucket) ? '<=' + bucket : bucket} | ${h.proofs} | ${h.nodes} | ${(h.elapsedMs / 1000).toFixed(3)} | ${h.missingTime} |`);
    }
    lines.push('', `${run.nodeLimited.candidates} main proofs reached a node limit; ${run.nodeLimited.recordedVisits} recorded visits (${run.nodeLimited.recordedVisitShare === null ? 'unknown' : (100 * run.nodeLimited.recordedVisitShare).toFixed(2) + '%'}) occurred in those proofs.`, '',
      `Missing main node/time fields: ${run.totals.mainMissingNodes}/${run.totals.mainMissingTime}; missing relevance node/time fields: ${run.totals.relevanceMissingNodes}/${run.totals.relevanceMissingTime}.`, '');
  }
  lines.push('## Interpretation', '', ...report.caveats.map(text => '- ' + text), ''); return lines.join('\n');
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args); if (options.help) { (dependencies.log || console.log)(HELP); return { help: true }; }
  const roots = options.runs.map(root => fs.realpathSync(root));
  if (new Set(roots).size !== roots.length) throw new Error('Choose distinct run directories.');
  const runs = []; for (const root of roots) runs.push(await auditRun(root, options.caps, dependencies));
  const report = { schemaVersion: 1, format: 'levelup-puzzle-cost-audit-001', caps: options.caps, runs,
    caveats: ['Proof visits are verifier-specific work checks, not distinct positions or native Stockfish search nodes.',
      'Summed proof elapsed time excludes screening/setup/other overhead and is not total wall time, especially across parallel workers.',
      'Only saved receipts are summed; unrecorded attempts or phases cannot be reconstructed from this audit.',
      'Cap fit is retrospective coverage of recorded accepted-bank costs, not predicted total yield or a new proof. Missing costs remain unknown.',
      'Cohorts describe observed sampled games only; source games with no selected candidates are absent. PV selection, goals and caps confound comparisons.',
      'Only documented full-family game IDs map to skill cohorts; other provenance remains unmapped. No difficulty or quality rating is inferred.',
      'A higher-budget follow-up restarts an unresolved proof; 100k + 250k + 1m can cost 1.35m visits. Conclusive answers need no rerun.',
      'Owner and available decision checksums are validated; original game histories, certificates and native source receipts are not replayed.'] };
  const out = comparison.writeOutsideRuns(runs, options.out, render(report));
  const json = comparison.writeOutsideRuns(runs, options.out.replace(/\.md$/i, '.json'), JSON.stringify(report, null, 2) + '\n');
  (dependencies.log || console.log)(`Saved read-only puzzle cost audit: ${out}`); return { out, json, report };
}
if (require.main === module) main().catch(error => { console.error(`Puzzle cost audit: ${error.message}`); process.exitCode = 1; });
module.exports = { CAPS, HELP, parseArgs, cohort, acceptedCost, auditRun, render, main };
