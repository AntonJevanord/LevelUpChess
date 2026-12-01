'use strict';

// Restricted opponent baskets only. This is an analysis view of original
// games, not a new experiment, a simulated release roster, Elo or material fit.
const { createHash } = require('node:crypto');
const roster = require('../../src/release-roster-v19');
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const percent = value => value === null || value === undefined ? '—' : `${(value * 100).toFixed(2)}%`;
const mean = rows => rows.length ? rows.reduce((sum, row) => sum + row, 0) / rows.length : null;
const md = value => String(value).replace(/[\r\n]/g, ' ').replace(/\|/g, '\\|');
const quote = value => /[",\r\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value);
const key = row => JSON.stringify([row.designL1, row.designL2, row.designL3]);

function declaredCells() {
  return roster.tier(1).flatMap(l1 => roster.tier(2).flatMap(l2 => roster.tier(3).map(l3 => ({
    id: 'c' + sha([l1.id, l2.id, l3.id]).slice(0, 20),
    teamKey: 't' + sha([l1.id, l2.id]).slice(0, 20), team: `${l1.label} + ${l2.label}`,
    designL1: l1.id, designL2: l2.id, designL3: l3.id, level3Label: l3.label,
    available: l1.family !== 'queen' || l2.family !== 'queen',
    reason: l1.family === 'queen' && l2.family === 'queen' ? 'A standard army has one queen; two upgrades cannot share it.' : '',
  }))));
}

function aggregate(cells, inverted = false) {
  const represented = cells.filter(cell => cell.games > 0), invert = value => inverted ? 1 - value : value;
  const games = represented.reduce((n, row) => n + row.games, 0);
  const wins = represented.reduce((n, row) => n + (inverted ? row.losses : row.wins), 0);
  const draws = represented.reduce((n, row) => n + row.draws, 0);
  const losses = represented.reduce((n, row) => n + (inverted ? row.wins : row.losses), 0);
  const availableScore = mean(represented.map(row => invert(row.score)));
  const covered = represented.length === cells.length && cells.length > 0;
  return { games, wins, draws, losses, score: covered ? availableScore : null, availableScore,
    gameWeightedScore: games ? (wins + draws / 2) / games : null,
    representedCells: represented.length, totalCells: cells.length,
    whiteScore: mean(represented.map(row => inverted ? 1 - row.blackScore : row.whiteScore).filter(Number.isFinite)),
    blackScore: mean(represented.map(row => inverted ? 1 - row.whiteScore : row.blackScore).filter(Number.isFinite)),
    minimumOpeningCases: represented.length ? Math.min(...represented.map(row => row.openings)) : 0,
    maximumOpeningCases: represented.length ? Math.max(...represented.map(row => row.openings)) : 0 };
}

function reportFromCells(observations, { mode, source, targetOpenings = null, progress = null, comparison = null } = {}) {
  const byKey = new Map();
  for (const row of observations) {
    if (byKey.has(key(row))) throw new Error('The release view repeats a semantic matchup cell.');
    byKey.set(key(row), row);
  }
  const all = declaredCells().map(cell => {
    const row = byKey.get(key(cell));
    if (!cell.available) return { ...cell, games: 0, wins: 0, draws: 0, losses: 0,
      score: null, whiteScore: null, blackScore: null, completePairs: 0, openings: 0 };
    return { ...cell, games: 0, wins: 0, draws: 0, losses: 0, score: null,
      whiteScore: null, blackScore: null, completePairs: 0, openings: 0, ...row, ...cell };
  });
  const cells = all.filter(row => row.available), unavailable = all.filter(row => !row.available);
  const teams = [...new Set(cells.map(row => row.teamKey))].map(teamKey => {
    const selected = cells.filter(row => row.teamKey === teamKey), first = selected[0];
    return { id: teamKey, label: first.team, designL1: first.designL1, designL2: first.designL2, ...aggregate(selected) };
  });
  const level3 = roster.tier(3).map(body => ({ ...body, ...aggregate(cells.filter(row => row.designL3 === body.id), true) }));
  const components = [1, 2].map(level => ({ level, rows: roster.tier(level).map(body => {
    const selected = cells.filter(row => row[level === 1 ? 'designL1' : 'designL2'] === body.id);
    return { ...body, ...aggregate(selected), legalPartners: new Set(selected.map(row => row[level === 1 ? 'designL2' : 'designL1'])).size };
  }) }));
  return { schemaVersion: 1, format: 'levelup-v19-release-roster-report-001', selectionId: roster.ID,
    mode, source, targetOpenings, scheduledGames: targetOpenings ? cells.length * targetOpenings * 2 : null,
    counts: { level1: 5, level2: 5, level3: 5, teams: teams.length, cells: cells.length,
      unavailableTeams: unavailable.length / 5, unavailableCells: unavailable.length },
    progress, overall: { teams: aggregate(cells), level3: aggregate(cells, true) }, teams, level3, components,
    cells, unavailable, comparison,
    notes: [
      'Scores reuse original complete color pairs; draws count half a point. Unpaired, truncated, error and aborted games do not become losses or draws.',
      'Primary scores require coverage of every selected opponent cell. Available scores average represented cells equally; game-weighted scores are separate.',
      'This changes the opponent basket, not the original games, piece rules, engine search priors, opening placements or outcomes.',
      'L1/L2 component rows describe complete teams containing that design; they do not isolate a causal individual piece value.',
      mode === 'csv-preview' ? 'Report-only CSV preview: no game histories, original profiles, attempt journals or opening identities were supplied; no games were copied and shared-opening confidence ranges cannot be reconstructed.'
        : 'The archive retains selected original journal rows and exact source profile/registry/priors, schedules and preflight metadata. It is an analysis archive, not a resumable balance campaign.',
    ] };
}

function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') { if (field) throw new Error('Invalid CSV quoting.'); quoted = true; }
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      row.push(field); if (row.some(value => value !== '')) rows.push(row); row = []; field = '';
    } else field += char;
  }
  if (quoted) throw new Error('The CSV ends inside a quoted field.');
  if (row.length || field) { row.push(field); rows.push(row); }
  if (!rows.length) throw new Error('The cross-cell CSV is empty.');
  const head = rows.shift(); head[0] = head[0].replace(/^\uFEFF/, '');
  const required = ['cell_id', 'team', 'level1_id', 'level2_id', 'level3_id', 'level3_label', 'available',
    'paired_games', 'team_wins', 'draws', 'team_losses', 'team_score', 'team_white_score', 'team_black_score', 'complete_pairs', 'shared_openings'];
  if (new Set(head).size !== head.length || required.some(name => !head.includes(name))) throw new Error('Use the complete cross-cells.csv exported by the cross-level panel.');
  return rows.map(values => {
    if (values.length !== head.length) throw new Error('A cross-cell CSV row has the wrong number of fields.');
    const item = Object.fromEntries(head.map((name, index) => [name, values[index]]));
    const integer = name => {
      const value = Number(item[name]);
      if (!/^\d+$/.test(item[name]) || !Number.isSafeInteger(value)) throw new Error(`Invalid CSV count: ${name}.`);
      return value;
    };
    const probability = name => {
      if (item[name] === '') return null;
      const value = Number(item[name]); if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`Invalid CSV score: ${name}.`); return value;
    };
    if (!['true', 'false'].includes(item.available)) throw new Error('Invalid CSV availability.');
    const games = integer('paired_games'), wins = integer('team_wins'), draws = integer('draws'), losses = integer('team_losses');
    const completePairs = integer('complete_pairs'), openings = integer('shared_openings'), score = probability('team_score');
    const whiteScore = probability('team_white_score'), blackScore = probability('team_black_score');
    if (games !== wins + draws + losses || games !== completePairs * 2 || openings !== completePairs || completePairs > 64
      || games && (score === null || whiteScore === null || blackScore === null || Math.abs(score - (wins + draws / 2) / games) > 1e-10
        || Math.abs(score - (whiteScore + blackScore) / 2) > 1e-10
        || [whiteScore, blackScore].some(value => Math.abs(value * completePairs * 2 - Math.round(value * completePairs * 2)) > 1e-8))
      || !games && [score, whiteScore, blackScore].some(value => value !== null)
      || item.available === 'false' && games) throw new Error('Cross-cell CSV counts and scores disagree.');
    const result = { id: item.cell_id, team: item.team, designL1: item.level1_id, designL2: item.level2_id,
      designL3: item.level3_id, level3Label: item.level3_label, available: item.available === 'true',
      reason: item.reason || '', games, wins, draws, losses, score, whiteScore, blackScore, completePairs, openings };
    if (result.available && result.id !== 'c' + sha([result.designL1, result.designL2, result.designL3]).slice(0, 20)) throw new Error('A cross-cell CSV semantic identity changed.');
    return result;
  });
}

function scoutComparison(rows) {
  const ids = ['knight.wazzap@1', 'knight.positional-quiet-queen@1'];
  const selected = rows.filter(row => ids.includes(row.designL1) && roster.includes(row.designL2, 2) && roster.includes(row.designL3, 3));
  const key = row => JSON.stringify([row.designL2, row.designL3]);
  const common = new Set(selected.filter(row => row.designL1 === ids[0] && row.games > 0)
    .map(key).filter(value => selected.some(row => row.designL1 === ids[1] && row.games > 0 && key(row) === value)));
  return { scope: 'Same selected L2 partners and L3 opponents; CSV does not identify matched opening cases.',
    commonCells: common.size, totalCells: 25,
    rows: ids.map((id, index) => ({ id, label: index ? 'Scout' : 'Cavalier', ...aggregate(selected.filter(row => row.designL1 === id && common.has(key(row)))) })) };
}

function csvReport(text, source) {
  const rows = parseCsv(text), selected = rows.filter(roster.selected), seen = new Set();
  for (const row of rows) { const id = key(row); if (seen.has(id)) throw new Error('The CSV repeats a semantic matchup.'); seen.add(id); }
  for (const cell of declaredCells()) {
    const row = selected.find(value => key(value) === key(cell));
    if (!row || row.available !== cell.available) throw new Error('The CSV is missing or changed a declared release matchup.');
  }
  return reportFromCells(selected, { mode: 'csv-preview', source, comparison: scoutComparison(rows) });
}

function renderReport(report) {
  const rows = values => ['| Army/design | Paired games | W / D / L | Equal-cell score | Available score | White score | Black score | Cells represented |',
    '| --- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |',
    ...values.map(row => `| ${md(row.label)} | ${row.games} | ${row.wins} / ${row.draws} / ${row.losses} | ${percent(row.score)} | ${percent(row.availableScore)} | ${percent(row.whiteScore)} | ${percent(row.blackScore)} | ${row.representedCells}/${row.totalCells} |`)];
  return ['# Proposed release roster: restricted cross-level results', '',
    `${report.counts.teams} eligible L1+L2 teams × 5 L3 opponents = ${report.counts.cells} cells. One queen+queen team is unavailable (five cells).`, '',
    report.mode === 'csv-preview' ? '**Report-only CSV preview. No games were copied.**' : '**Copied original game evidence. No new games were played.**', '',
    `L1+L2 available-cell score: **${percent(report.overall.teams.availableScore)}**; ${report.overall.teams.games} paired games from ${report.overall.teams.representedCells}/${report.overall.teams.totalCells} represented cells.`, '',
    ...(report.progress ? [`Latest selected outcomes: ${report.progress.completed} completed, ${report.progress.truncated} truncated, ${report.progress.error} errors, ${report.progress.aborted} aborted; ${report.progress.unpairedCompleted} completed games lack a scored partner.`, ''] : []),
    '## L1+L2 teams', '', ...rows(report.teams), '', '## L3 opponents', '', ...rows(report.level3), '',
    ...report.components.flatMap(group => [`## Teams containing each L${group.level} design`, '', 'Descriptive whole-team performance, not an isolated piece contribution.', '', ...rows(group.rows), '']),
    ...(report.comparison ? ['## Cavalier and Scout: same available opponent basket', '', report.comparison.scope,
      ` ${report.comparison.commonCells}/${report.comparison.totalCells} partner/opponent cells are represented for both.`, '', ...rows(report.comparison.rows), ''] : []),
    '## Interpretation', '', ...report.notes.map(note => `- ${note}`), ''].join('\n');
}
function renderMatrix(report) {
  return ['# Restricted release matchup matrix', '', 'Cells show the L1+L2 team score; draws count half.', '',
    '| Team | ' + report.level3.map(row => md(row.label)).join(' | ') + ' | Overall |',
    '| --- | ' + report.level3.map(() => '---:').join(' | ') + ' | ---: |',
    ...report.teams.map(team => `| ${md(team.label)} | ` + report.level3.map(opponent => percent(report.cells.find(cell => cell.teamKey === team.id && cell.designL3 === opponent.id)?.score)).join(' | ') + ` | ${percent(team.score)} |`),
    '| Duchess + Matriarch | ' + report.level3.map(() => 'unavailable').join(' | ') + ' | unavailable |', ''].join('\n');
}
function renderCsv(report) {
  return [['cell_id','team','level1_id','level2_id','level3_id','level3_label','available','paired_games','team_wins','draws','team_losses','team_score','team_white_score','team_black_score','complete_pairs','shared_openings'],
    ...[...report.cells, ...report.unavailable].map(row => [row.id,row.team,row.designL1,row.designL2,row.designL3,row.level3Label,row.available,row.games,row.wins,row.draws,row.losses,row.score ?? '',row.whiteScore ?? '',row.blackScore ?? '',row.completePairs,row.openings])]
    .map(row => row.map(quote).join(',')).join('\r\n') + '\r\n';
}
module.exports = { declaredCells, aggregate, reportFromCells, parseCsv, csvReport, renderReport, renderMatrix, renderCsv };
