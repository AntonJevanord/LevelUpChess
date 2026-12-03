'use strict';

const { createHash } = require('node:crypto');
const CODES = { completed: 1, truncated: 2, aborted: 3, error: 4 };
const pct = x => x === null ? '—' : (x * 100).toFixed(2) + '%';
const csv = x => '"' + String(x ?? '').replace(/"/g, '""') + '"';
const md = x => String(x).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
function createStatistics(plan, initialTarget = 1) {
  const count = plan.pairs.length, max = plan.openings.length * count * 2;
  const status = new Uint8Array(max), points = new Uint8Array(max), attempts = new Uint32Array(max);
  const fingerprints = Array.from({ length: 4 }, () => new Uint32Array(max));
  const outcomes = [0, 0, 0, 0, 0], pairGames = new Uint32Array(count), pairPoints = new Float64Array(count);
  const pairWins = new Uint32Array(count), pairDraws = new Uint32Array(count), pairWhite = new Float64Array(count), pairBlack = new Float64Array(count);
  const armies = plan.armies.map(() => ({ games: 0, points: 0, wins: 0, draws: 0, losses: 0, whitePoints: 0, blackPoints: 0 }));
  let target = initialTarget, scoredGames = 0, historicalErrors = 0;
  const allowed = plan.openingTargets || [1, 8, 16, 32, 64];
  if (!allowed.includes(target) || target > plan.openings.length) throw new Error('Choose a declared opening target.');
  const index = (pair, opening, color) => {
    if (!Number.isInteger(pair) || pair < 0 || pair >= count || !Number.isInteger(opening)
      || opening < 0 || opening >= target || !['w', 'b'].includes(color)) throw new Error('Invalid army statistics identity.');
    return (opening * count + pair) * 2 + Number(color === 'b');
  };
  function contribution(pairIndex, first, direction) {
    if (status[first] !== 1 || status[first + 1] !== 1) return;
    const pair = plan.pairs[pairIndex], a = armies[pair.a], b = armies[pair.b];
    const values = [points[first] / 2, points[first + 1] / 2], total = values[0] + values[1];
    const wins = values.filter(x => x === 1).length, draws = values.filter(x => x === 0.5).length;
    pairGames[pairIndex] += direction * 2; pairPoints[pairIndex] += direction * total;
    pairWins[pairIndex] += direction * wins; pairDraws[pairIndex] += direction * draws;
    pairWhite[pairIndex] += direction * values[0]; pairBlack[pairIndex] += direction * values[1];
    scoredGames += direction * 2;
    for (const [row, score, w, l, white, black] of [[a, total, wins, 2 - wins - draws, values[0], values[1]],
      [b, 2 - total, 2 - wins - draws, wins, 1 - values[1], 1 - values[0]]]) {
      row.games += direction * 2; row.points += direction * score;
      row.wins += direction * w; row.draws += direction * draws; row.losses += direction * l;
      row.whitePoints += direction * white; row.blackPoints += direction * black;
    }
  }
  return {
    apply(record) {
      const code = Object.hasOwn(CODES, record.status) ? CODES[record.status] : 0, at = index(record.pairIndex, record.caseIndex, record.aColor);
      if (!code || !Number.isInteger(record.attempt) || record.attempt < 1 || record.attempt > 0xffffffff
        || !['1-0', '0-1', '1/2-1/2', '*'].includes(record.result)
        || (code === 1 ? record.result === '*' : record.result !== '*')) throw new Error('Invalid army outcome.');
      if (record.attempt < attempts[at]) return false;
      const hash = createHash('sha256').update(JSON.stringify(record)).digest();
      if (record.attempt === attempts[at]) {
        if (!fingerprints.every((values, i) => values[at] === hash.readUInt32LE(i * 4))) throw new Error('Conflicting duplicate army attempt.');
        return false;
      }
      const first = at - Number(record.aColor === 'b'); contribution(record.pairIndex, first, -1);
      if (status[at]) outcomes[status[at]]--;
      status[at] = code; outcomes[code]++; attempts[at] = record.attempt;
      fingerprints.forEach((values, i) => { values[at] = hash.readUInt32LE(i * 4); });
      points[at] = record.result === '1/2-1/2' ? 1 : record.result === (record.aColor === 'w' ? '1-0' : '0-1') ? 2 : 0;
      if (code === 4) historicalErrors++;
      contribution(record.pairIndex, first, 1); return true;
    },
    setTarget(next) {
      if (!allowed.includes(next) || next < target || next > plan.openings.length) throw new Error('Only extend to a declared total opening target.');
      target = next;
    },
    isFinal(pair, opening, color) { return [1, 2].includes(status[index(pair, opening, color)]); },
    attempt(pair, opening, color) { return attempts[index(pair, opening, color)]; },
    progress() { return { targetOpenings: target, scheduledGames: count * target * 2,
      finalizedGames: outcomes[1] + outcomes[2], scoredGames,
      latestOutcomes: { completed: outcomes[1], truncated: outcomes[2], aborted: outcomes[3], error: outcomes[4] }, historicalErrors }; },
    report() {
      return { schemaVersion: 1, format: 'levelup-v20-army-report-001', ...this.progress(), settings: plan.settings,
        interpretation: 'Army outcomes at equal six-point purchase budgets. Only complete same-case physical-color pairs score; draws count half. Partial available scores have unequal opponent/case coverage and do not rank armies reliably. Reciprocal cells reuse the same games. These are neither material values nor individual piece Elo.',
        armies: plan.armies.map((army, i) => ({ index: i, key: army.key, label: army.label, ...armies[i],
          completePairs: armies[i].games / 2, scheduledPairs: (plan.armies.length - 1) * target,
          score: armies[i].games === (plan.armies.length - 1) * target * 2 ? armies[i].points / armies[i].games : null,
          availableScore: armies[i].games ? armies[i].points / armies[i].games : null,
          whiteScore: armies[i].games ? armies[i].whitePoints / (armies[i].games / 2) : null,
          blackScore: armies[i].games ? armies[i].blackPoints / (armies[i].games / 2) : null })),
        matchups: plan.pairs.map(pair => ({ pairIndex: pair.index, a: pair.a, b: pair.b,
          games: pairGames[pair.index], completePairs: pairGames[pair.index] / 2, scheduledPairs: target,
          wins: pairWins[pair.index], draws: pairDraws[pair.index], losses: pairGames[pair.index] - pairWins[pair.index] - pairDraws[pair.index],
          score: pairGames[pair.index] === target * 2 ? pairPoints[pair.index] / pairGames[pair.index] : null,
          availableScore: pairGames[pair.index] ? pairPoints[pair.index] / pairGames[pair.index] : null,
          whiteScore: pairGames[pair.index] ? pairWhite[pair.index] / (pairGames[pair.index] / 2) : null,
          blackScore: pairGames[pair.index] ? pairBlack[pair.index] / (pairGames[pair.index] / 2) : null })) };
    },
  };
}
function renderMarkdown(report) {
  const rows = [...report.armies].sort((a, b) => Number(b.games > 0) - Number(a.games > 0)
    || (b.availableScore ?? -1) - (a.availableScore ?? -1)
    || b.completePairs - a.completePairs || a.label.localeCompare(b.label));
  const played = rows.filter(row => row.games > 0).length;
  const appearances = rows.reduce((sum, row) => sum + row.games, 0);
  const points = rows.reduce((sum, row) => sum + row.points, 0);
  const overall = appearances ? points / appearances : null;
  const lines = ['# Six-point army panel', '', `${report.finalizedGames}/${report.scheduledGames} finalized; ${report.scoredGames} scored games; ${report.targetOpenings} shared cases.`, '', report.interpretation, '',
    `All ${rows.length} armies are listed: ${played} with scored color pairs; ${rows.length - played} without a scored pair.`, '',
    `Weighted overall army score: **${pct(overall)}**${overall === null ? ' (no scored pairs yet).' : '. This is 50% by construction: every scored game contributes one point across its two armies; it is an accounting check, not evidence of balance.'}`, '',
    'Armies with scored pairs appear first. Their available scores use the opponents played so far; differing coverage prevents a reliable strength ranking. No middle or losing armies are hidden. The CSV matrix contains every reciprocal matchup.', '',
    '| Army | W / D / L | Available score | Complete pairs | White | Black |', '| --- | --- | ---: | ---: | ---: | ---: |'];
  for (const row of rows) lines.push(`| ${md(row.label)} | ${row.wins} / ${row.draws} / ${row.losses} | ${pct(row.availableScore)} | ${row.completePairs}/${row.scheduledPairs} | ${pct(row.whiteScore)} | ${pct(row.blackScore)} |`);
  return lines.join('\n') + '\n';
}
function renderCSV(report) {
  const matrix = report.armies.map(() => report.armies.map(() => ''));
  for (const row of report.matchups) if (row.availableScore !== null) {
    matrix[row.a][row.b] = row.availableScore; matrix[row.b][row.a] = 1 - row.availableScore;
  }
  return [[csv('Army'), ...report.armies.map(row => csv(row.label))].join(','), ...report.armies.map((row, i) =>
    [csv(row.label), ...matrix[i].map(csv)].join(','))].join('\n') + '\n';
}
function renderCellsCSV(report) {
  return ['armyA,armyB,pairedGames,wins,draws,losses,availableScore,whiteScore,blackScore,completePairs,scheduledPairs', ...report.matchups.map(row =>
    [report.armies[row.a].label, report.armies[row.b].label, row.games, row.wins, row.draws, row.losses,
      row.availableScore, row.whiteScore, row.blackScore, row.completePairs, row.scheduledPairs].map(csv).join(','))].join('\n') + '\n';
}
module.exports = { createStatistics, renderMarkdown, renderCSV, renderCellsCSV };
