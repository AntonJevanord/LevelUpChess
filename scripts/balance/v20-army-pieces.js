'use strict';

// Observational summaries of equal-budget army outcomes. A purchase's score
// belongs to every army containing it; it is not a causal piece valuation.
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-8;
const pct = score => score === null ? '—' : (100 * score).toFixed(2) + '%';
const text = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
const cell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
const empty = () => ({ games: 0, wins: 0, draws: 0, losses: 0, whitePoints: 0, blackPoints: 0,
  armies: new Set(), opponents: new Set() });
function add(target, side, army, opponent) {
  for (const key of ['games', 'wins', 'draws', 'losses', 'whitePoints', 'blackPoints']) target[key] += side[key];
  target.armies.add(army); target.opponents.add(opponent);
}
function summarize(value) {
  const { armies, opponents, ...counts } = value;
  return { ...counts, completePairs: counts.games / 2,
    score: counts.games ? (counts.wins + counts.draws / 2) / counts.games : null,
    whiteScore: counts.games ? counts.whitePoints / (counts.games / 2) : null,
    blackScore: counts.games ? counts.blackPoints / (counts.games / 2) : null,
    armyRecipes: armies.size, opponentRecipes: opponents.size };
}
function analyzePieces(report, plan, { minPartnerPairs = 8, topPartners = 3 } = {}) {
  if (!Number.isSafeInteger(minPartnerPairs) || minPartnerPairs < 1
    || !Number.isSafeInteger(topPartners) || topPartners < 1 || topPartners > 20) throw new Error('Choose valid partner coverage and display bounds.');
  if (!Array.isArray(plan?.armies) || !Array.isArray(plan?.pairs) || !Array.isArray(report?.matchups)
    || report.matchups.length !== plan.pairs.length || report.armies?.length !== plan.armies.length) throw new Error('Army/piece report dimensions changed.');
  const pieces = new Map(), partners = new Map(), armies = plan.armies.map((army, index) => {
    if (army.index !== index || !Array.isArray(army.purchases)) throw new Error('Army purchase identities changed.');
    const ids = new Set();
    for (const body of army.purchases) {
      if (typeof body.id !== 'string' || typeof body.label !== 'string' || typeof body.family !== 'string'
        || !Number.isInteger(body.level) || body.level < 1) throw new Error('Invalid purchase identity.');
      const existing = pieces.get(body.id);
      if (existing && ['label', 'family', 'level'].some(key => existing[key] !== body[key])) throw new Error('Conflicting piece identities.');
      if (!existing) pieces.set(body.id, { id: body.id, label: body.label, family: body.family, level: body.level,
        included: empty(), withoutOpponentCopy: empty() });
      ids.add(body.id);
    }
    return { ids, total: empty() };
  });
  let scoredGames = 0;
  for (let index = 0; index < plan.pairs.length; index++) {
    const pair = plan.pairs[index], row = report.matchups[index];
    if (pair.index !== index || row.pairIndex !== index || row.a !== pair.a || row.b !== pair.b
      || !armies[pair.a] || !armies[pair.b] || pair.a >= pair.b
      || !['games', 'wins', 'draws', 'losses'].every(key => Number.isSafeInteger(row[key]) && row[key] >= 0)
      || row.games % 2 || row.games > report.targetOpenings * 2
      || row.completePairs !== row.games / 2 || row.scheduledPairs !== report.targetOpenings
      || row.wins + row.draws + row.losses !== row.games) throw new Error('Invalid paired matchup outcome.');
    if (!row.games) {
      if ([row.availableScore, row.whiteScore, row.blackScore].some(value => value !== null)) throw new Error('Unplayed matchup has a score.');
      continue;
    }
    if (![row.availableScore, row.whiteScore, row.blackScore].every(value => Number.isFinite(value) && value >= 0 && value <= 1)
      || !close(row.availableScore, (row.wins + row.draws / 2) / row.games)
      || !close(row.availableScore, (row.whiteScore + row.blackScore) / 2)) throw new Error('Matchup score differs from its outcomes.');
    scoredGames += row.games;
    const a = { games: row.games, wins: row.wins, draws: row.draws, losses: row.losses,
      whitePoints: row.whiteScore * row.games / 2, blackPoints: row.blackScore * row.games / 2 };
    const b = { games: row.games, wins: row.losses, draws: row.draws, losses: row.wins,
      whitePoints: (1 - row.blackScore) * row.games / 2, blackPoints: (1 - row.whiteScore) * row.games / 2 };
    for (const [own, opposing, side] of [[pair.a, pair.b, a], [pair.b, pair.a, b]]) {
      const ids = [...armies[own].ids].sort(), opposite = armies[opposing].ids;
      add(armies[own].total, side, own, opposing);
      for (const id of ids) {
        add(pieces.get(id).included, side, own, opposing);
        if (!opposite.has(id)) add(pieces.get(id).withoutOpponentCopy, side, own, opposing);
      }
      for (let first = 0; first < ids.length; first++) for (let second = first + 1; second < ids.length; second++) {
        const idsPair = [ids[first], ids[second]], key = JSON.stringify(idsPair);
        if (!partners.has(key)) partners.set(key, { ids: idsPair, included: empty(), withoutOpponentPair: empty() });
        const duo = partners.get(key); add(duo.included, side, own, opposing);
        if (!idsPair.every(id => opposite.has(id))) add(duo.withoutOpponentPair, side, own, opposing);
      }
    }
  }
  if (scoredGames !== report.scoredGames) throw new Error('Paired games differ from the report total.');
  for (const [index, value] of armies.entries()) {
    const row = report.armies[index], total = summarize(value.total);
    if (row.index !== index || row.key !== plan.armies[index].key || row.label !== plan.armies[index].label
      || ['games', 'wins', 'draws', 'losses'].some(key => row[key] !== total[key])
      || !close(row.points, total.wins + total.draws / 2)) throw new Error('Army totals differ from paired matchup evidence.');
  }
  const partnerRows = [...partners.values()].map(row => ({ ids: row.ids,
    pieces: row.ids.map(id => ({ id, label: pieces.get(id).label, level: pieces.get(id).level })),
    included: summarize(row.included), withoutOpponentPair: summarize(row.withoutOpponentPair),
    eligible: row.withoutOpponentPair.games / 2 >= minPartnerPairs }));
  const pieceRows = [...pieces.values()].map(({ included, withoutOpponentCopy, ...identity }) => {
    const options = partnerRows.filter(row => row.eligible && row.ids.includes(identity.id)).map(row => {
      const partner = row.pieces.find(body => body.id !== identity.id);
      return { partner, included: row.included, withoutOpponentPair: row.withoutOpponentPair };
    }).sort((a, b) => b.withoutOpponentPair.score - a.withoutOpponentPair.score
      || b.withoutOpponentPair.games - a.withoutOpponentPair.games || a.partner.label.localeCompare(b.partner.label));
    return { ...identity, included: summarize(included), withoutOpponentCopy: summarize(withoutOpponentCopy),
      eligiblePartners: options.length, bestPartners: options.slice(0, topPartners) };
  }).sort((a, b) => a.level - b.level || a.family.localeCompare(b.family) || a.label.localeCompare(b.label));
  return { format: 'levelup-v20-piece-associations-001', minPartnerPairs, topPartners, scoredGames,
    interpretation: 'Scores belong to complete army/color pairs and count draws as half. A game contributes to each included piece and partner pair. These rows overlap, and armies buy different numbers of pieces, so their average need not be 50%. These are observed team associations, not isolated piece strengths, causal synergy, material values or Elo. Partners can have different third pieces, placements and opponents; current coverage is incomplete.',
    pieces: pieceRows, partners: partnerRows };
}
function renderPiecesMarkdown(analysis) {
  const lines = ['', '## Pieces in their tested armies', '', analysis.interpretation, '',
    'Included totals count one result per army; when both armies buy a piece, both sides contribute. “Without opposing copy” excludes those shared-piece matches, which otherwise tend toward 50% and can hide contrasts.', '',
    '| Piece | Cost | W / D / L | Included score | Without opposing copy | Pairs | Army recipes | Opponent recipes | White | Black |',
    '| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const row of analysis.pieces) {
    const v = row.included, contrast = row.withoutOpponentCopy;
    lines.push(`| ${text(row.label)} | ${row.level} | ${v.wins} / ${v.draws} / ${v.losses} | ${pct(v.score)} | ${pct(contrast.score)} (${contrast.completePairs} pairs) | ${v.completePairs} | ${v.armyRecipes} | ${v.opponentRecipes} | ${pct(v.whiteScore)} | ${pct(v.blackScore)} |`);
  }
  lines.push('', '## Observed partner leaderboard', '',
    `Up to ${analysis.topPartners} partners per piece, ranked by the score of armies containing both against opponents without that same pair. Require at least ${analysis.minPartnerPairs} complete color pairs; shared-pair matches do not count toward that threshold. Pair-containing armies may have a third purchase; this is not a two-piece-only matchup.`, '',
    '| Piece | Partner | Team score | W / D / L | Pairs | Army recipes | Opponent recipes | White | Black |',
    '| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |');
  for (const row of analysis.pieces) {
    if (!row.bestPartners.length) { lines.push(`| ${text(row.label)} | No partner meets the coverage threshold | — | — | — | — | — | — | — |`); continue; }
    for (const partner of row.bestPartners) {
      const v = partner.withoutOpponentPair;
      lines.push(`| ${text(row.label)} | ${text(partner.partner.label)} | ${pct(v.score)} | ${v.wins} / ${v.draws} / ${v.losses} | ${v.completePairs} | ${v.armyRecipes} | ${v.opponentRecipes} | ${pct(v.whiteScore)} | ${pct(v.blackScore)} |`);
    }
  }
  return lines.join('\n') + '\n';
}
function renderPiecesCSV(analysis) {
  return ['id,piece,cost,games,wins,draws,losses,score,withoutOpponentCopyScore,withoutOpponentCopyGames,armyRecipes,opponentRecipes,whiteScore,blackScore',
    ...analysis.pieces.map(row => [row.id, row.label, row.level, row.included.games, row.included.wins, row.included.draws,
      row.included.losses, row.included.score, row.withoutOpponentCopy.score, row.withoutOpponentCopy.games,
      row.included.armyRecipes, row.included.opponentRecipes, row.included.whiteScore, row.included.blackScore].map(cell).join(','))].join('\n') + '\n';
}
function renderPartnersCSV(analysis) {
  return ['pieceA,pieceB,games,wins,draws,losses,score,eligible,armyRecipes,opponentRecipes,whiteScore,blackScore,includedGames,includedScore',
    ...analysis.partners.map(row => [row.pieces[0].label, row.pieces[1].label, row.withoutOpponentPair.games, row.withoutOpponentPair.wins,
      row.withoutOpponentPair.draws, row.withoutOpponentPair.losses, row.withoutOpponentPair.score, row.eligible, row.withoutOpponentPair.armyRecipes,
      row.withoutOpponentPair.opponentRecipes, row.withoutOpponentPair.whiteScore, row.withoutOpponentPair.blackScore,
      row.included.games, row.included.score].map(cell).join(','))].join('\n') + '\n';
}
module.exports = { analyzePieces, renderPiecesMarkdown, renderPiecesCSV, renderPartnersCSV };
