'use strict';

// Reuse complete-color-pair aggregation, with board-only labels and no reserve
// deployment statistics. These games test an upgrade package, not a grant.
const common = require('./grant-design-screen-report');
const FORMAT = 'levelup-level9-roster-study-report-001';
const md = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
const pct = value => value === null ? '—' : (100 * value).toFixed(2) + '%';
function firstSearch(value) {
  if (!value) return value;
  const { meanGrantCp, mateForGrant, mateAgainstGrant, ...rest } = value;
  return { ...rest, perspective: 'upgrade-army', meanUpgradeCp: meanGrantCp,
    mateForUpgrade: mateForGrant, mateAgainstUpgrade: mateAgainstGrant,
    interpretation: 'The first actual post-prefix search is normalized to the single-upgrade army. Exact CP scores are averaged; mates, bounds and missing scores are separate. No extra search or adjudication is performed.' };
}
function boardRow(row) {
  const { deployments, meanEntryPly, medianEntryPly, grant, ...rest } = row;
  return { ...rest, ...(grant ? { candidate: grant } : {}), firstSearch: firstSearch(row.firstSearch),
    ...(row.openings ? { openings: row.openings.map(boardRow) } : {}),
    ...(row.comparisons ? { comparisons: row.comparisons.map(boardRow) } : {}),
  };
}
function summarize(manifest, records) {
  const report = common.summarize(manifest, records);
  return { ...report, format: FORMAT, studyKind: 'single-level-nine-board-upgrade',
    source: manifest.plan.sources,
    groups: report.groups.map(boardRow), costs: report.costs.map(boardRow), openings: report.openings.map(boardRow),
    interpretation: 'Each single nominal L9 board upgrade faces five declared three-L3 packages at equal upgrade budget nine. Only complete same-opening physical-color pairs score. The original army keeps its normal number of pieces and an ordinary royal king; there are no reserves or drops. Available scores with incomplete coverage are provisional. Purchase cost is the upgrade delta, not the total material value of the resulting piece. The sixteen related pawn-only prefixes are deliberate contexts, not independent random openings. Fixed automatic movement priors are engine search heuristics, especially uncertain for the quiet-heavy God pawn; outcomes do not establish material values or settled prices.' };
}
function cp(value) { return value === null ? '—' : value.toFixed(1); }
function renderReport(report) {
  const lines = ['# Level-nine board-upgrade screen', '',
    `${report.finalizedGames}/${report.scheduledGames} games finalized; ${report.scoredGames} games in complete same-opening color pairs.`, '',
    report.interpretation, '',
    `${report.settings.nodes.toLocaleString('en-US')} nodes, Skill ${report.settings.skill}, ${report.settings.threads} thread and ${report.settings.hashMb} MiB per worker.`, '',
    'The first actual search after each forced ordinary-pawn prefix supplies the opening evaluation. No additional search is run. Positive values favor the single L9 upgrade army.', '',
    '| Upgrade | Family | W / D / L | Full score | Available score | Pairs | White | Black | MG / EG |',
    '| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const group of report.groups) lines.push(`| ${md(group.candidate.label)} | ${md(group.candidate.family)} | ${group.wins} / ${group.draws} / ${group.losses} | ${pct(group.score)} | ${pct(group.availableScore)} | ${group.coverage.represented}/${group.coverage.total} | ${pct(group.whiteScore)} | ${pct(group.blackScore)} | ${group.candidate.searchPrior.mg} / ${group.candidate.searchPrior.eg} |`);
  lines.push('', `Latest truncated / aborted / error: ${report.latestOutcomes.truncated} / ${report.latestOutcomes.aborted} / ${report.latestOutcomes.error}. Historical error attempts: ${report.historicalErrors}.`, '',
    'Draws count half. Errors, interrupted games, unpaired completions and total-ply truncations are unscored. Full scores require complete declared coverage.', '',
    '## Opening diagnostics', '',
    '| Case | Forced moves | Pairs | Exact CP samples | Mean upgrade CP | Mate for / against | Bounded / unavailable |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |');
  for (const row of report.openings) lines.push(`| ${md(row.id)} | ${row.moves.join(' ')} | ${row.coverage.represented}/${row.coverage.total} | ${row.firstSearch.cpSamples} | ${cp(row.firstSearch.meanUpgradeCp)} | ${row.firstSearch.mateForUpgrade} / ${row.firstSearch.mateAgainstUpgrade} | ${row.firstSearch.boundedScores} / ${row.firstSearch.unavailable} |`);
  for (const group of report.groups) {
    lines.push('', `## ${md(group.candidate.label)}`, '',
      `Movement: \`${group.candidate.movement}\`. Nominal upgrade cost: nine. Frozen movement search prior: ${group.candidate.searchPrior.mg}/${group.candidate.searchPrior.eg}.`, '',
      '| Three-L3 opponent | W / D / L | Full score | Available score | Pairs | White | Black |',
      '| --- | :--- | ---: | ---: | ---: | ---: | ---: |');
    for (const row of group.comparisons) lines.push(`| ${md(row.label)} | ${row.wins} / ${row.draws} / ${row.losses} | ${pct(row.score)} | ${pct(row.availableScore)} | ${row.coverage.represented}/${row.coverage.total} | ${pct(row.whiteScore)} | ${pct(row.blackScore)} |`);
    lines.push('', '| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean upgrade CP |',
      '| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const row of group.openings) lines.push(`| ${md(row.id)} | ${row.wins} / ${row.draws} / ${row.losses} | ${pct(row.score)} | ${pct(row.availableScore)} | ${row.coverage.represented}/${row.coverage.total} | ${pct(row.whiteScore)} | ${pct(row.blackScore)} | ${row.firstSearch.cpSamples} / ${cp(row.firstSearch.meanUpgradeCp)} |`);
  }
  if (report.incompleteTailBytes) lines.push('', `${report.incompleteTailBytes} interrupted trailing journal bytes were excluded from the report. Earlier complete entries remain available.`);
  lines.push('', `Run: ${report.runId}. Plan: ${report.planId} / ${report.planHash}. Engine: ${report.engineSha256}.`, '');
  return lines.join('\n');
}
module.exports = { FORMAT, summarize, renderReport };
