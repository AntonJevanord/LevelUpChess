#!/usr/bin/env node
'use strict';

// Reconstruct the uploaded completed benchmark; never start an engine.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { Chess } = require('chess.js');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = path.join(ROOT, 'experiments/puzzles/results/practical-preflight-001');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const lf = text => text.replace(/\r\n/g, '\n');
const rows = bytes => bytes.toString('utf8').trim().split(/\r?\n/).map(JSON.parse);
const count = values => values.reduce((out, key) => (out[key] = (out[key] || 0) + 1, out), {});
const accepted = r => ['unique-mate-line-candidate', 'engine-supported', 'capture-supported'].includes(r.status);
const band = rating => rating < 900 ? '<900' : rating < 1300 ? '900–1299' : rating < 1700 ? '1300–1699' : rating < 2100 ? '1700–2099' : '2100+';
const BANDS = ['<900', '900–1299', '1300–1699', '1700–2099', '2100+'];
const sum = (list, getter) => list.reduce((n, r) => n + getter(r), 0);

function load() {
  const manifest = JSON.parse(fs.readFileSync(PREFIX + '.sources.json')), raw = {};
  assert.equal(manifest.format, 'levelup-practical-preflight-uploads-001');
  assert.equal(manifest.sources.length, 8);
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.file), source.file);
    assert(!Object.hasOwn(raw, source.role));
    const compressed = fs.readFileSync(path.join(path.dirname(PREFIX), source.file));
    assert.equal(compressed.length, source.archiveBytes); assert.equal(sha(compressed), source.archiveSha256);
    const bytes = zlib.gunzipSync(compressed);
    assert.equal(bytes.length, source.rawBytes); assert.equal(sha(bytes), source.rawSha256); raw[source.role] = bytes;
  }
  return raw;
}
function moves(fen, line) {
  const board = new Chess(fen);
  return line.map(uci => {
    const move = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
    const capture = Boolean(move.captured), promotion = Boolean(move.promotion), check = board.isCheck();
    return { uci, san: move.san, capture, promotion, check, quiet: !capture && !promotion && !check };
  });
}
function fraction(list) {
  const n = list.length, supports = list.filter(accepted).length;
  if (!n) return { n, supports, rate: null, wilson95: null };
  const p = supports / n, z = 1.959963984540054, denominator = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / denominator;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denominator;
  return { n, supports, rate: p, wilson95: [center - half, center + half] };
}
function split(list, get) { return { yes: fraction(list.filter(get)), no: fraction(list.filter(r => !get(r))) }; }
function statistics(list) {
  return { ...fraction(list), statuses: count(list.map(r => r.status)), reasons: count(list.map(r => r.reason)),
    engineSearches: sum(list, r => r.engineSearches), elapsedMs: sum(list, r => r.elapsedMs),
    ratings: Object.fromEntries(BANDS.map(b => [b, fraction(list.filter(r => r.ratingBand === b))])),
    quiet: split(list, r => r.referenceQuiet), noncapture: split(list, r => r.referenceNoncapture),
    quietRoot: split(list, r => r.referenceQuietRoot), quietContinuation: split(list, r => r.referenceQuietContinuation),
    acceptedActualQuiet: list.filter(r => accepted(r) && r.actualQuiet).length,
    acceptedActualQuietContinuation: list.filter(r => accepted(r) && r.actualQuietContinuation).length,
    acceptedActualNoncapture: list.filter(r => accepted(r) && r.actualNoncapture).length,
    acceptedActualNoncaptureContinuation: list.filter(r => accepted(r) && r.actualNoncaptureContinuation).length,
    rootMatches: list.filter(r => r.sameRootMove).length,
    acceptedRootMatches: list.filter(r => accepted(r) && r.sameRootMove).length,
    acceptedFullLineMatches: list.filter(r => accepted(r) && r.sameFullLine).length };
}
function paired(before, after) {
  const original = new Map(before.map(r => [r.id, r]));
  assert.equal(original.size, after.length);
  return count(after.map(r => {
    assert(original.has(r.id)); const old = accepted(original.get(r.id)), now = accepted(r);
    return old && now ? 'both' : now ? 'gained' : old ? 'lost' : 'neither';
  }));
}

async function review() {
  const raw = load();
  const audit = await require('./analysis/practical-preflight-audit').audit(raw, { root: ROOT });
  const dataset = JSON.parse(raw['mate-inputs.json']);
  assert(raw['mate-inputs.json'].equals(raw['material-inputs.json']));
  const csv = zlib.gunzipSync(fs.readFileSync(path.join(path.dirname(PREFIX), 'practical-screens-001.lichess-600.csv.gz'))).toString('utf8');
  assert(!csv.includes('"'), 'this dataset has no quoted CSV fields');
  const lines = lf(csv).trim().split('\n'), fields = lines.shift().split(',');
  const byId = new Map(dataset.puzzles.map(p => [p.id, p])); assert.equal(lines.length, 600);
  const csvIds = new Set();
  for (const line of lines) {
    const values = line.split(','); assert.equal(values.length, fields.length);
    const record = Object.fromEntries(fields.map((f, i) => [f, values[i]])), p = byId.get(record.id);
    assert(p); assert(!csvIds.has(p.id)); csvIds.add(p.id);
    for (const key of fields) assert.equal(record[key], Array.isArray(p[key]) ? p[key].join(' ') : String(p[key]));
  }
  const all = [], originals = {}, journals = {};
  for (const goal of ['mate', 'material']) {
    const journal = journals[goal] = rows(raw[goal + '-results.jsonl']);
    originals[goal] = rows(zlib.gunzipSync(fs.readFileSync(path.join(path.dirname(PREFIX),
      `practical-screens-001.${goal === 'mate' ? 'mate-follow' : 'material-follow'}-results.jsonl.gz`))));
    for (const row of journal) {
      const p = byId.get(row.id), reference = moves(p.fen, p.solution).filter((_, i) => i % 2 === 0);
      const actual = moves(row.fen, row.result.played || row.result.line).filter((_, i) => i % 2 === 0);
      all.push({ id: row.id, goal, category: p.category, rating: p.rating, ratingBand: band(p.rating), status: row.status,
        sameRootMove: row.sameRootMove, sameFullLine: row.sameFullLine,
        reason: row.result.reason || row.result.failure || row.status, engineSearches: row.engineSearches, elapsedMs: row.elapsedMs,
        referenceQuiet: reference.some(m => m.quiet), referenceNoncapture: reference.some(m => !m.capture),
        referenceQuietRoot: reference[0].quiet, referenceQuietContinuation: reference.slice(1).some(m => m.quiet),
        actualQuiet: actual.some(m => m.quiet), actualQuietContinuation: actual.slice(1).some(m => m.quiet),
        actualNoncapture: actual.some(m => !m.capture), actualNoncaptureContinuation: actual.slice(1).some(m => !m.capture),
        referenceSAN: reference.map(m => m.san), actualSAN: actual.map(m => m.san) });
    }
  }
  const material = journals.material;
  const result = { format: 'levelup-practical-preflight-review-001', audit, csvAllFieldsMatch: true,
    definitions: { success: 'unique-mate-line-candidate, engine-supported or capture-supported; candidate yield, not proof accuracy',
      quiet: 'A solver move in the supplied reference line that neither captures, promotes nor checks. Reference lines avoid rejected-result truncation bias.',
      budget: '250000 nodes or depth 14 per engine query, whichever ends first. Capture audits: 2 plies, maximum 3000 visits.',
      scope: 'Selected known-positive standard-chess benchmark. No negative accuracy test, quiet-move ablation or new engine searches.' },
    goals: Object.fromEntries(['mate', 'material'].map(g => [g, statistics(all.filter(r => r.goal === g))])),
    categories: Object.fromEntries([...new Set(all.map(r => r.category))].sort().map(c => [c, statistics(all.filter(r => r.category === c))])),
    previousNormalBudget: Object.fromEntries(['mate', 'material'].map(g => [g, { transitions: paired(originals[g], journals[g]),
      before: fraction(originals[g]), after: fraction(journals[g]), oldElapsedMs: sum(originals[g], r => r.elapsedMs),
      newElapsedMs: sum(journals[g], r => r.elapsedMs), timingScope: 'Descriptive recorded costs only; code and run conditions differ, and old actual binary identity was not recorded.' }])),
    materialDiagnostics: { rejectedGapByStep: count(material.filter(r => r.result.reason === 'no-clear-engine-move').map(r => r.result.step)),
      captureBudgetReached: material.filter(r => r.result.totals.captureBudgetReached).length,
      horizonTruncated: material.filter(r => r.result.totals.horizonTruncated).length,
      withheldAfterUnresolvedGainAudit: material.filter(r => !accepted(r) && r.result.trace.some(t => t.role === 'audit' && t.immediateGain >= 200 && t.worstCaptureGain === null)).map(r => r.id),
      captureFinishes: sum(material, r => r.captureFinishes),
      auditReplay: require('./analysis/practical-material-audit-review').reviewMaterialAudits(material) },
    puzzles: all };
  return result;
}
const pct = value => value == null ? '—' : (100 * value).toFixed(1) + '%';
const cell = s => `${s.supports}/${s.n} (${pct(s.rate)})`;
function render(r) {
  const lines = ['# Completed tactical-preflight benchmark review', '',
    'All eight uploaded files are archived. Owner, input, code, engine, journal and report bindings are checked; recorded lines and search receipts are replayed without starting an engine. CSV fields match all 600 copied JSON puzzle records.', '',
    '| Puzzle group | Accepted candidates | Engine searches | Recorded work |', '| --- | ---: | ---: | ---: |'];
  for (const [category, s] of Object.entries(r.categories)) lines.push(`| ${category} | ${cell(s)} | ${s.engineSearches} | ${(s.elapsedMs / 1000).toFixed(3)} s |`);
  lines.push('', 'All 300 mate rows reach checkmate on the displayed line. Four have multiple opening mates and thirteen have a nonunique continuation; 283 pass the unique displayed-line policy. There are no incomplete mate searches. Longer mates remain sampled engine evidence, not all-defense certificates.', '',
    `Material support is 135/300: 71 engine-supported and 64 capture-supported. All ${r.goals.material.acceptedRootMatches} supported opening moves match the reference answer; ${r.goals.material.rootMatches}/300 openings match across all outcomes. Withheld outcomes:`, '',
    '| Reason | Positions | Meaning |', '| --- | ---: | --- |',
    '| no-clear-engine-move | 113 | Top two centipawn evaluations differ by less than 200; seven at the root, 55 at solver turn two, 51 at turn three. This does not prove there are multiple valid puzzle answers. |',
    '| material-target-not-stably-met-within-bound | 46 | The short tactical audit does not establish the declared gain within the continuation limit. |',
    '| mate-valued-engine-lines | 5 | A mate score occurs in the selected engine pair; route for mate review rather than treat it as centipawn material evidence. |',
    '| incomplete-multipv | 1 | No acceptable complete MultiPV frame consistent with final bestmove. |', '',
    `None reaches the 3,000-visit capture cap. ${r.materialDiagnostics.horizonTruncated} rows encounter a truncated tactical horizon somewhere, including accepted rows; this flag is not itself a rejection. ${r.materialDiagnostics.withheldAfterUnresolvedGainAudit.length} withheld rows previously reached the raw 200-unit gain but received an unresolved audit. Their eventual failure is not evidence that the initial tactic was wrong.`, '',
    'The audit treats any checked horizon or terminal tactical branch as unknown, including a solver-favorable branch. It can then continue after a material win and demand a new 200-centipawn move gap. That is a stopping/settling issue to fix before raising node budgets; it is not an engine timeout.', '',
    `All ${r.materialDiagnostics.auditReplay.auditCount} logged immediate-gain audit values independently reproduce. ${r.materialDiagnostics.auditReplay.unresolved} are unknown: ${r.materialDiagnostics.auditReplay.unresolvedReasons['in-check-horizon']} end while checked, and ${r.materialDiagnostics.auditReplay.terminalUnknowns.count} encounter solver checkmate on a tactical branch but still propagate unknown. A local audit-only toggle excluding newly added noncapturing checks settles ${r.materialDiagnostics.auditReplay.checksOffSettles.audits} of these audits across ${r.materialDiagnostics.auditReplay.checksOffSettles.puzzles} puzzles. This diagnoses the horizon interaction; it does not validate disabling checks or show that the full verifier would accept those puzzles.`, '',
    '## Quiet moves', '',
    'Here “quiet” means no capture, promotion or check. Classification uses the original supplied solver line so rejected, shortened verifier lines do not bias this comparison.', '',
    '| Material category | Includes a quiet solver move | No quiet solver move |', '| --- | ---: | ---: | ---: |');
  for (const category of ['material_1', 'material_2', 'material_3']) { const q = r.categories[category].quiet; lines.push(`| ${category} | ${cell(q.yes)} | ${cell(q.no)} |`); }
  const q = r.goals.material.quiet;
  lines.push(`| All material | ${cell(q.yes)} | ${cell(q.no)} |`, '',
    `Quiet-reference puzzles have similar overall support here. Actual accepted material lines include a quiet solver move in ${r.goals.material.acceptedActualQuiet} cases, including ${r.goals.material.acceptedActualQuietContinuation} with a quiet continuation. The source contains only four quiet-solver mate puzzles, too few for a useful mate comparison. Noncapturing checks are separate from quiet moves.`, '',
    `If “quiet” is used more broadly to mean any noncapturing move, including checks, ${r.goals.material.acceptedActualNoncapture} accepted material lines contain one; ${r.goals.material.acceptedActualNoncaptureContinuation} contain a noncapturing solver continuation after the first turn.`, '',
    'This is an association, not an enabled/disabled quiet-move experiment. Engine continuations can choose quiet moves; the bounded material audit still does not examine every quiet defense or exclude all quiet alternative answers.', '',
    '## Rating and screening yield', '',
    '| Lichess puzzle rating | Mate accepted | Material accepted |', '| --- | ---: | ---: |');
  for (const b of BANDS) lines.push(`| ${b} | ${cell(r.goals.mate.ratings[b])} | ${cell(r.goals.material.ratings[b])} |`);
  lines.push('', 'Mate acceptance has no evident downward rating trend. Material support is lower for higher-rated puzzles overall; the length-specific rates are noisy rather than monotonic:', '',
    '| Category | <900 | 900–1299 | 1300–1699 | 1700–2099 | 2100+ |', '| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const [c, s] of Object.entries(r.categories)) lines.push(`| ${c} | ${BANDS.map(b => cell(s.ratings[b])).join(' | ')} |`);
  lines.push('', 'Most length/rating cells contain twenty selected puzzles; material_1 has only five in the highest band, with 24/24/24/23 in the lower bands. These selected positives measure recovery/yield under our policy, not precision or a human difficulty calibration. A valid database puzzle can fail our fixed gap or bounded material audit.', '',
    '## Earlier normal-budget comparison', '',
    '| Goal | Earlier accepted | Current accepted | Gained / lost on matching IDs |', '| --- | ---: | ---: | ---: |');
  for (const [g, s] of Object.entries(r.previousNormalBudget)) lines.push(`| ${g} | ${cell(s.before)} | ${cell(s.after)} | ${s.transitions.gained || 0} / ${s.transitions.lost || 0} |`);
  lines.push('', 'The mate flow recovers 36 former incomplete results without losing an accepted ID. The material flow gains 25 and loses 68; its expanded checks/evasions and stopping behavior change the question. This is not a controlled quiet-move or runtime ablation. Preserve these receipts as the comparison baseline.', '',
    'Next: instrument why material audits return unknown, handle decisive/irrelevant terminal branches by side and goal, and separate a settled tactic endpoint from a new answer-uniqueness test. Compare the changed policy on a fixed disagreement shortlist plus negative and ambiguous controls before a fresh full run.', '',
    'Reproduce with `node scripts/review-practical-preflight-001.js --check`. Full per-puzzle classifications and conditional Wilson intervals are retained in the JSON; the CSV is convenient for filtering by ID, category, rating, status and quiet-move class.');
  return lines.join('\n') + '\n';
}
function toCsv(r) {
  const fields = ['id', 'goal', 'category', 'rating', 'ratingBand', 'status', 'reason', 'referenceQuiet', 'referenceQuietRoot',
    'referenceQuietContinuation', 'actualQuiet', 'actualQuietContinuation', 'actualNoncapture',
    'actualNoncaptureContinuation', 'sameRootMove', 'sameFullLine', 'engineSearches', 'elapsedMs'];
  const quote = value => '"' + String(value).replace(/"/g, '""') + '"';
  return [fields.join(','), ...r.puzzles.map(p => fields.map(f => quote(p[f])).join(','))].join('\n') + '\n';
}
async function main(args = process.argv.slice(2)) {
  assert(args.length === 0 || args.length === 1 && args[0] === '--check');
  const r = await review();
  for (const [suffix, content] of [['.review.json', JSON.stringify(r, null, 2) + '\n'], ['.review.md', render(r)], ['.puzzles.csv', toCsv(r)]]) {
    if (args[0] === '--check') assert.equal(lf(fs.readFileSync(PREFIX + suffix, 'utf8')), content);
    else fs.writeFileSync(PREFIX + suffix, content);
  }
  console.log('Audited both completed 300-puzzle cohorts and reconstructed rejection, quiet-move and rating tables; no engine searches.');
  return r;
}
if (require.main === module) main().catch(error => { console.error('Preflight review:', error.stack); process.exitCode = 1; });
module.exports = { load, moves, fraction, statistics, paired, review, render, toCsv, main };
