'use strict';

// Descriptive reports for one frozen grant-design screen. Every score requires
// both physical colors for the same opponent and opening; no material fitting.
const FORMAT = 'levelup-grant-design-screen-report-001';
const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const point = row => row.result === '1/2-1/2' ? 0.5 : row.result === (row.aColor === 'w' ? '1-0' : '0-1') ? 1 : 0;
const pct = value => value === null ? '—' : (100 * value).toFixed(2) + '%';
const md = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
const finished = row => row && ['completed', 'truncated'].includes(row.status);
function tally(rows) {
  const wins = rows.filter(row => point(row) === 1).length, draws = rows.filter(row => point(row) === 0.5).length;
  return { wins, draws, losses: rows.length - wins - draws, pairedGames: rows.length, availableScore: mean(rows.map(point)) };
}
function evaluations(rows) {
  const values = rows.filter(finished).map(row => ({ row, value: row.openingEvaluation }));
  const cp = values.filter(({ value }) => value?.available && value.score.type === 'cp' && !value.score.bound);
  const mates = values.filter(({ value }) => value?.available && value.score.type === 'mate' && !value.score.bound);
  const grantValue = ({ row, value }) => value.score.value * (row.aColor === 'w' ? 1 : -1);
  return { source: 'first-post-opening-search', perspective: 'grant', recordedGames: values.length,
    cpSamples: cp.length, meanGrantCp: mean(cp.map(grantValue)),
    mateForGrant: mates.filter(value => grantValue(value) > 0).length,
    mateAgainstGrant: mates.filter(value => grantValue(value) < 0).length,
    boundedScores: values.filter(({ value }) => value?.available && value.score.bound).length,
    unavailable: values.filter(({ value }) => !value?.available).length,
    interpretation: 'The first actual post-prefix search supplies this diagnostic, without another engine search. Only exact centipawn scores are averaged. Mates, bounds and unavailable scores remain separate. Search values do not adjudicate games or measure intrinsic material.' };
}
function caseSummary(expected, latest) {
  const pairs = new Map();
  for (const game of expected) {
    if (!pairs.has(game.pairId)) pairs.set(game.pairId, []);
    pairs.get(game.pairId).push(game);
  }
  const rows = expected.map(game => latest.get(game.id)).filter(Boolean), scored = [];
  for (const games of pairs.values()) {
    const pair = games.map(game => latest.get(game.id));
    if (games.length === 2 && games[0].aColor !== games[1].aColor && pair.every(row => row?.status === 'completed')) scored.push(...pair);
  }
  const counts = tally(scored), completePairs = scored.length / 2, complete = completePairs === pairs.size;
  const entryPlies = scored.flatMap(row => (row.gateEvents || []).filter(event => event.color === row.aColor).map(event => event.ply)).sort((a, b) => a - b);
  return { ...counts, score: complete ? counts.availableScore : null, complete,
    coverage: { represented: completePairs, total: pairs.size },
    whiteScore: mean(scored.filter(row => row.aColor === 'w').map(point)), blackScore: mean(scored.filter(row => row.aColor === 'b').map(point)),
    deployments: scored.filter(row => row.gateEvents?.some(event => event.color === row.aColor)).length,
    meanEntryPly: mean(entryPlies), medianEntryPly: entryPlies.length ? (entryPlies[Math.floor((entryPlies.length - 1) / 2)] + entryPlies[Math.floor(entryPlies.length / 2)]) / 2 : null,
    firstSearch: evaluations(rows), finalizedGames: rows.filter(finished).length, scheduledGames: expected.length };
}
function summarize(manifest, records) {
  const latest = new Map();
  for (const record of records) if (!latest.has(record.id) || latest.get(record.id).attempt < record.attempt) latest.set(record.id, record);
  const groups = manifest.plan.groups.map(group => {
    const comparisons = group.comparisons.map(comparison => ({ id: comparison.id, label: comparison.boardLabel || comparison.label,
      kind: comparison.kind, ...caseSummary(group.schedule.filter(game => game.comparisonId === comparison.id), latest),
      openings: [...new Set(group.schedule.map(game => game.openingId))].map(id => ({ id,
        ...caseSummary(group.schedule.filter(game => game.comparisonId === comparison.id && game.openingId === id), latest) })) }));
    const openings = [...new Set(group.schedule.map(game => game.openingId))].map(id => ({ id,
      moves: group.schedule.find(game => game.openingId === id).openingMoves,
      ...caseSummary(group.schedule.filter(game => game.openingId === id), latest) }));
    return { id: group.id, grant: group.grant, ...caseSummary(group.schedule, latest), comparisons, openings };
  });
  const costs = [...new Set(groups.map(group => group.grant.cost))].sort((a, b) => a - b).map(cost => {
    const designs = groups.filter(group => group.grant.cost === cost), ids = new Set(designs.map(group => group.id));
    return { cost, designs: designs.length, completedDesigns: designs.filter(group => group.complete).length,
      ...caseSummary(manifest.plan.schedule.filter(game => ids.has(game.groupId)), latest) };
  });
  const openings = [...new Set(manifest.plan.schedule.map(game => game.openingId))].map(id => ({ id,
    moves: manifest.plan.schedule.find(game => game.openingId === id).openingMoves,
    ...caseSummary(manifest.plan.schedule.filter(game => game.openingId === id), latest) }));
  const outcomes = { completed: 0, truncated: 0, aborted: 0, error: 0 };
  for (const row of latest.values()) outcomes[row.status]++;
  return { schemaVersion: 1, format: FORMAT, runId: manifest.runId, settings: manifest.plan.settings,
    planId: manifest.plan.id, planHash: manifest.planHash, engineSha256: manifest.engineSha256, overlaySha256: manifest.overlaySha256,
    scheduledGames: manifest.plan.schedule.length, attempts: records.length, finalizedGames: outcomes.completed + outcomes.truncated,
    scoredGames: groups.reduce((sum, group) => sum + group.pairedGames, 0), latestOutcomes: outcomes,
    historicalErrors: records.filter(row => row.status === 'error').length,
    incompleteTailBytes: records.incompleteTailBytes || 0, tailRecovered: Boolean(records.tailRecovered),
    complete: groups.every(group => group.complete), groups, costs, openings,
    interpretation: 'Scores describe a design against its declared equal-cost opponent basket under one frozen engine protocol. Only complete same-opening color pairs score. Available scores from incomplete coverage are provisional and must not rank designs. Cost rows combine different designs and opponent baskets; they are diagnostics, not grant prices, piece Elo or a cross-cost ranking. Related pawn prefixes are not independent opening samples.' };
}
function renderReport(report) {
  const lines = ['# Seirawan grant-design screen', '', `${report.finalizedGames}/${report.scheduledGames} games finalized; ${report.scoredGames} games in complete same-opening color pairs.`, '', report.interpretation, '',
    `${report.settings.nodes.toLocaleString('en-US')} nodes, Skill ${report.settings.skill}, ${report.settings.threads} thread and ${report.settings.hashMb} MiB per worker. The ordinary royal king remains; grants are finite nonroyal reserves using optional development gates.`, '',
    'Pawn-only prefixes retain the original back-rank gate rights and reserves. Entry plies include the forced prefix. Opening evaluations come from the first actual search after that prefix; no additional search is run.', '',
    '| Design | Cost | W / D / L | Full score | Available score | Pairs | White | Black | Deployed / scored | Mean / median entry ply |',
    '| --- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const group of report.groups) lines.push(`| ${md(group.grant.label)} | ${group.grant.cost} | ${group.wins} / ${group.draws} / ${group.losses} | ${pct(group.score)} | ${pct(group.availableScore)} | ${group.coverage.represented}/${group.coverage.total} | ${pct(group.whiteScore)} | ${pct(group.blackScore)} | ${group.deployments}/${group.pairedGames} | ${group.meanEntryPly === null ? '—' : group.meanEntryPly.toFixed(1) + ' / ' + group.medianEntryPly.toFixed(1)} |`);
  lines.push('', `Latest truncated / aborted / error: ${report.latestOutcomes.truncated} / ${report.latestOutcomes.aborted} / ${report.latestOutcomes.error}. Historical error attempts: ${report.historicalErrors}.`, '',
    'A win is one point and a draw half from the grant army’s perspective. Errors, aborted games, unpaired completions and total-ply truncations are unscored. Full scores require complete declared coverage. Read opening and opponent rows before choosing a design; this screen does not fit material values or produce confidence intervals.', '',
    '## Cost coverage', '', 'Each row pools that cost’s selected designs; it does not rank costs or establish their prices.', '',
    '| Cost | Designs complete | Pairs | W / D / L | Available score |', '| ---: | ---: | ---: | :--- | ---: |');
  for (const row of report.costs) lines.push(`| ${row.cost} | ${row.completedDesigns}/${row.designs} | ${row.coverage.represented}/${row.coverage.total} | ${row.wins} / ${row.draws} / ${row.losses} | ${pct(row.availableScore)} |`);
  lines.push('', '## Opening diagnostics', '', 'Exact centipawn values below are normalized to the grant side. Mate scores, bounds and missing scores are counted separately; evaluations never replace game results. These mixtures span different designs and costs.', '',
    '| Case | Forced moves | Pairs | Exact CP samples | Mean grant CP | Mate for / against | Bounded / unavailable |', '| --- | --- | ---: | ---: | ---: | ---: | ---: |');
  for (const row of report.openings) lines.push(`| ${md(row.id)} | ${row.moves.join(' ') || '(none)'} | ${row.coverage.represented}/${row.coverage.total} | ${row.firstSearch.cpSamples} | ${row.firstSearch.meanGrantCp === null ? '—' : row.firstSearch.meanGrantCp.toFixed(1)} | ${row.firstSearch.mateForGrant} / ${row.firstSearch.mateAgainstGrant} | ${row.firstSearch.boundedScores} / ${row.firstSearch.unavailable} |`);
  if (report.incompleteTailBytes) lines.push('', `${report.incompleteTailBytes} bytes from an interrupted final journal entry were ${report.tailRecovered ? 'preserved in a recovery backup before repair' : 'ignored for this offline report; resume preserves a backup before repair'}. Earlier complete entries remain available.`);
  for (const group of report.groups) {
    lines.push('', `## ${md(group.grant.label)} — cost ${group.grant.cost}`, '', `Movement: \`${group.grant.movement}\`. Search prior status: ${md(group.grant.priorStatus)}.`, '',
      '| Board opponent | Kind | W / D / L | Full score | Available score | Pairs | White | Black |', '| --- | --- | :--- | ---: | ---: | ---: | ---: | ---: |');
    for (const row of group.comparisons) lines.push(`| ${md(row.label)} | ${md(row.kind)} | ${row.wins} / ${row.draws} / ${row.losses} | ${pct(row.score)} | ${pct(row.availableScore)} | ${row.coverage.represented}/${row.coverage.total} | ${pct(row.whiteScore)} | ${pct(row.blackScore)} |`);
    lines.push('', '| Opening | W / D / L | Full score | Available score | Pairs | White | Black | Exact CP samples / mean grant CP |', '| --- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const row of group.openings) lines.push(`| ${md(row.id)} | ${row.wins} / ${row.draws} / ${row.losses} | ${pct(row.score)} | ${pct(row.availableScore)} | ${row.coverage.represented}/${row.coverage.total} | ${pct(row.whiteScore)} | ${pct(row.blackScore)} | ${row.firstSearch.cpSamples} / ${row.firstSearch.meanGrantCp === null ? '—' : row.firstSearch.meanGrantCp.toFixed(1)} |`);
  }
  lines.push('', `Run: ${report.runId}. Plan: ${report.planId} / ${report.planHash}. Engine: ${report.engineSha256}.`, '');
  return lines.join('\n');
}
module.exports = { FORMAT, summarize, renderReport };
