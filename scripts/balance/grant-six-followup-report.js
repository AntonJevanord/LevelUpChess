'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const common = require('./grant-design-screen-report');
const BASELINE_FILE = 'experiments/designs/grant-six-baseline-001.json';
const BASELINE_SHA = 'ca1858251d711cdb61e03dbe374653fcbfdd54428cf79d9622bdad860f0b1d4d';
const sha = value => createHash('sha256').update(value).digest('hex');
const mean = rows => rows.length ? rows.reduce((sum, value) => sum + value, 0) / rows.length : null;
const point = (row, color) => row.result === '1/2-1/2' ? 0.5 : row.result === (color === 'w' ? '1-0' : '0-1') ? 1 : 0;
const pct = value => value === null ? '—' : (100 * value).toFixed(2) + '%';
const pp = value => value === null ? '—' : (100 * value).toFixed(2);
const md = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}
function validateBaseline(value) {
  if (value?.schemaVersion !== 1 || value.format !== 'levelup-grant-six-baseline-001'
    || value.grant?.movement !== 'FvW1sNsC' || value.grant.cost !== 6
    || value.openings?.length !== 16 || value.opponents?.length !== 5 || value.pairs?.length !== 80
    || !/^[a-f0-9]{64}$/.test(value.source?.engineSha256 || '')) throw new Error('Invalid frozen Rank 1 baseline.');
  const seen = new Set(), scores = [];
  for (const opponent of value.opponents) for (const opening of value.openings) {
    const rows = value.pairs.filter(row => row.opponent === opponent.label && row.openingId === opening.id);
    if (rows.length !== 1) throw new Error('Rank 1 baseline needs every declared opponent/opening pair exactly once.');
    const row = rows[0], key = row.opponent + ':' + row.openingId;
    if (seen.has(key)) throw new Error('Rank 1 baseline repeats a pair.');
    seen.add(key);
    for (const [side, color] of [['white', 'w'], ['black', 'b']]) {
      const record = row[side];
      if (!record || !['1-0', '0-1', '1/2-1/2'].includes(record.result)
        || record.points !== point(record, color)) throw new Error('Rank 1 baseline score differs from its physical-color result.');
      scores.push(record.points);
    }
  }
  const expected = { games: scores.length, wins: scores.filter(value => value === 1).length,
    draws: scores.filter(value => value === 0.5).length, losses: scores.filter(value => value === 0).length, score: mean(scores) };
  if (!isDeepStrictEqual(value.summary, expected)) throw new Error('Rank 1 baseline totals differ from its pairs.');
  return freeze(value);
}
let cached;
function readBaseline() {
  if (cached) return cached;
  const bytes = fs.readFileSync(path.resolve(__dirname, '../..', BASELINE_FILE));
  if (sha(bytes) !== BASELINE_SHA) throw new Error('The frozen Rank 1 outcomes changed.');
  cached = validateBaseline(JSON.parse(bytes)); return cached;
}
function assertMatchedPlan(plan, baseline) {
  const original = require('./grant-confirmation-plan').buildPlan(1);
  const originalGroup = original.groups.find(row => row.grant.movement === baseline.grant.movement);
  if (sha(JSON.stringify(original)) !== baseline.source.planHash || originalGroup?.profile.hash !== baseline.profileHash) {
    throw new Error('Original Rank 1 declaration differs from the archived comparison.');
  }
  const receipt = plan.sources?.find(row => row.file === BASELINE_FILE);
  if (!receipt || receipt.sha256 !== BASELINE_SHA || !isDeepStrictEqual(plan.settings, baseline.settings)
    || !isDeepStrictEqual(plan.openings, baseline.openings)) throw new Error('Follow-up settings or cases differ from the Rank 1 baseline.');
  for (const group of plan.groups) {
    if (!isDeepStrictEqual(group.profile.deployment, baseline.deployment)
      || !isDeepStrictEqual(group.registry.definitions.filter(row => row.placement !== 'reserve'), baseline.boardDefinitions)
      || group.comparisons.length !== baseline.opponents.length) throw new Error('Follow-up board rules or gating differ from the Rank 1 baseline.');
    for (const old of baseline.opponents) {
      const opponent = group.comparisons.find(row => row.boardLabel === old.label);
      if (!opponent || !isDeepStrictEqual(opponent.boardArmy, old.boardArmy)
        || !isDeepStrictEqual(opponent.boardPieces, old.boardPieces)) throw new Error('Follow-up opponent differs from the Rank 1 baseline.');
    }
    for (const body of baseline.boardDefinitions) if (!isDeepStrictEqual(group.profile.evaluation.pieceValues[body.id],
      originalGroup.profile.evaluation.pieceValues[body.id])) throw new Error('Follow-up board search priors differ from the Rank 1 baseline.');
  }
}
function summarize(manifest, records) {
  const baseline = readBaseline(); assertMatchedPlan(manifest.plan, baseline);
  const report = common.summarize(manifest, records), latest = new Map();
  for (const row of records) if (!latest.has(row.id) || latest.get(row.id).attempt < row.attempt) latest.set(row.id, row);
  const sameEngine = manifest.engineSha256 === baseline.source.engineSha256;
  const groups = manifest.plan.groups.map(group => {
    const comparisons = group.comparisons.map(opponent => {
      const candidate = [], historical = [];
      for (const opening of manifest.plan.openings) {
        const scheduled = group.schedule.filter(game => game.comparisonId === opponent.id && game.openingId === opening.id);
        const pair = scheduled.map(game => latest.get(game.id));
        if (scheduled.length !== 2 || scheduled[0].aColor === scheduled[1].aColor
          || pair.some(row => row?.status !== 'completed')) continue;
        const old = baseline.pairs.find(row => row.opponent === opponent.boardLabel && row.openingId === opening.id);
        for (const row of pair) {
          candidate.push(point(row, row.aColor)); historical.push(old[row.aColor === 'w' ? 'white' : 'black'].points);
        }
      }
      const candidateScore = mean(candidate), baselineScore = mean(historical);
      return { label: opponent.boardLabel, completePairs: candidate.length / 2, scheduledPairs: 16,
        candidatePoints: candidate.reduce((sum, value) => sum + value, 0), baselinePoints: historical.reduce((sum, value) => sum + value, 0),
        candidateScore, baselineScore, difference: sameEngine && candidateScore !== null ? candidateScore - baselineScore : null };
    });
    const games = 2 * comparisons.reduce((sum, row) => sum + row.completePairs, 0);
    const candidateScore = games ? comparisons.reduce((sum, row) => sum + row.candidatePoints, 0) / games : null;
    const baselineScore = games ? comparisons.reduce((sum, row) => sum + row.baselinePoints, 0) / games : null;
    return { groupId: group.id, label: group.grant.label, movement: group.grant.movement,
      prior: group.grant.searchPrior, sameGrantPrior: isDeepStrictEqual(group.grant.searchPrior, baseline.grant.searchPrior),
      completePairs: games / 2, scheduledPairs: 80, candidateScore, baselineScore,
      difference: sameEngine && candidateScore !== null ? candidateScore - baselineScore : null, comparisons };
  });
  return { ...report, format: 'levelup-grant-six-followup-report-001', historicalComparison: {
    source: baseline.source, receipt: { file: BASELINE_FILE, sha256: BASELINE_SHA },
    historicalGames: baseline.summary.games, historicalScore: baseline.summary.score, historicalPrior: baseline.grant.searchPrior,
    sameEngine, groups,
    interpretation: 'Historical Rank 1 scores reuse only the same completed opponent/opening/color pairs as each candidate. During incomplete coverage, these subsets can differ between candidates and must not rank designs. Different movement priors are explicit search policies; gains are not isolated movement effects, material or confidence intervals. Engine-mismatched results retain descriptive rows but suppress gains. Historical outcomes are not appended to the new journal or counted as new games.' } };
}
function renderReport(report) {
  const comparison = report.historicalComparison;
  const lines = [common.renderReport(report).replace('# Seirawan grant-design screen', '# Level-six grant follow-up'),
    '## Reused Rank 1 comparison', '',
    `${comparison.historicalGames} archived Rank 1 games; full baseline score ${pct(comparison.historicalScore)}. New collection counts above exclude these historical games.`, '',
    comparison.interpretation, '',
    `Recorded engine matches the baseline: ${comparison.sameEngine ? 'yes' : 'no; gain columns are unavailable'}. Rank 1 MG/EG prior: ${comparison.historicalPrior.mg}/${comparison.historicalPrior.eg}.`, '',
    '| Design | Movement | Matched pairs | Candidate score | Matched Rank 1 score | Difference (pp) | Candidate MG / EG |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |'];
  for (const group of comparison.groups) lines.push(`| ${md(group.label)} | ${md(group.movement)} | ${group.completePairs}/${group.scheduledPairs} | ${pct(group.candidateScore)} | ${pct(group.baselineScore)} | ${pp(group.difference)} | ${group.prior.mg} / ${group.prior.eg} |`);
  lines.push('', '| Design | Opponent | Matched pairs | Candidate score | Matched Rank 1 score | Difference (pp) |',
    '| --- | --- | ---: | ---: | ---: | ---: |');
  for (const group of comparison.groups) for (const row of group.comparisons) lines.push(`| ${md(group.label)} | ${md(row.label)} | ${row.completePairs}/${row.scheduledPairs} | ${pct(row.candidateScore)} | ${pct(row.baselineScore)} | ${pp(row.difference)} |`);
  return lines.join('\n') + '\n';
}
module.exports = { BASELINE_FILE, BASELINE_SHA, readBaseline, validateBaseline, assertMatchedPlan, summarize, renderReport };
