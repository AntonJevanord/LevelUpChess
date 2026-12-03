#!/usr/bin/env node
'use strict';
// Offline forensic replay. Does not reconstruct or claim the absent original
// runtime manifest: plans come from the declared published code revision.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const zlib = require('node:zlib');
const os = require('node:os');
const root = path.resolve(__dirname, '../../..');
const output = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-rank-audit-')));
const inputs = process.argv.slice(3);
const defaults = ['focus.games.jsonl', 'focus.uploaded-report.md',
  'confirmation.games.jsonl', 'confirmation.uploaded-report.md']
  .map(name => path.join(__dirname, `rank-confirmation-001.${name}.gz`));
if (inputs.length && inputs.length !== 4) throw new Error('Use OUT FOCUS_JOURNAL FOCUS_REPORT CONFIRM_JOURNAL CONFIRM_REPORT');
const files = inputs.length ? inputs : defaults;
const read = file => {
  const bytes = fs.readFileSync(file);
  return file.endsWith('.gz') ? zlib.gunzipSync(bytes) : bytes;
};
const sha = value => createHash('sha256').update(value).digest('hex');
const normalize = value => value.replace(/\r\n/g, '\n');
async function main() {
  fs.mkdirSync(output, { recursive: true });
  const { ensureGatedOverlay } = require(path.join(root, 'scripts/balance/gated-grants-overlay.js'));
  const overlay = ensureGatedOverlay({ root, cacheDirectory:path.join(output,'cache'), name:'rank-grant-study-v19-001', entryFile:'scripts/rank-grant-study.js', definitionFile:'src/balance-designs-roster-revision.js' });
  const reconstructionRoot = overlay.directory;
  const makeRules = require(path.join(reconstructionRoot, 'scripts/balance/grant-gating.js')).createGatedRules;
  const results = [];
  for (const [index, name] of ['focus', 'confirmation'].entries()) {
    const journalSource = path.resolve(files[index * 2]), markdown = path.resolve(files[index * 2 + 1]);
    const bytes = read(journalSource), uploadedReport = read(markdown).toString('utf8');
    const journalRoot = path.join(output, 'source', name);
    fs.mkdirSync(journalRoot, { recursive: true });
    fs.writeFileSync(path.join(journalRoot, 'games.jsonl'), bytes);
    const footer = uploadedReport.match(/Run: ([^.]+)\. Plan: ([^ ]+) \/ ([a-f0-9]{64})\. Engine: ([a-f0-9]{64})\./);
    if (!footer) throw new Error('Missing source report identity footer.');
    const command = require(path.join(reconstructionRoot, 'scripts', index ? 'grant-confirmation-rank1.js' : 'rank-grant-study.js'));
    const plan = require(path.join(reconstructionRoot, 'scripts/balance', index ? 'grant-confirmation-plan.js' : 'rank-grant-study-plan.js')).buildPlan(...(index ? [1] : []));
    const planHash = sha(JSON.stringify(plan));
    if (planHash !== footer[3] || plan.id !== footer[2]) throw new Error('The declared source plan differs from published reconstruction.');
    const manifest = { runId: footer[1], plan, planHash, engineSha256: footer[4] };
    process.stderr.write(`Replaying ${name} journal against ${plan.id}\n`);
    const rows = await command.readRecords(journalRoot, manifest, makeRules);
    const report = command.summarize(manifest, rows);
    const rendered = command.renderReport(report);
    fs.writeFileSync(path.join(output, `${name}.recomputed.json`), JSON.stringify(report, null, 2) + '\n');
    fs.writeFileSync(path.join(output, `${name}.recomputed.md`), rendered);
    const latest = command.latestRecords(rows), unknown = plan.schedule.filter(game => !latest.has(game.id));
    const tailStart = bytes.length && bytes.at(-1) !== 10 ? bytes.lastIndexOf(10) + 1 : bytes.length;
    const tail = bytes.subarray(tailStart);
    let tailRecord = null;
    if (tail.length) { try { tailRecord = JSON.parse(tail.toString('utf8')); } catch {} }
    const entry = { role: name, originalRuntimeManifestUploaded: false,
      reconstruction: 'Published code plans, not the missing original runtime; journals replay against matching profile and registry identities.',
      planId: plan.id, planHash, runId: manifest.runId, engineSha256: manifest.engineSha256,
      source: { journal: { bytes: bytes.length, sha256: sha(bytes) }, report: { bytes: Buffer.byteLength(uploadedReport), sha256: sha(uploadedReport) } },
      validatedRecords: rows.length, replayedPlies: rows.reduce((n, row) => n + row.moves.length, 0),
      distinctIds: latest.size, scheduledGames: plan.schedule.length,
      incompleteTailBytes: rows.incompleteTailBytes, validJsonTail: Boolean(tailRecord), tailIdentity: tailRecord ? { id: tailRecord.id, attempt: tailRecord.attempt, status: tailRecord.status } : null,
      missingScheduledGames: unknown.map(game => ({ id: game.id, groupId: game.groupId, openingId: game.openingId, color: game.aColor,
        comparisonId: game.comparisonId, opponent: plan.groups.find(row => row.id === game.groupId).comparisons.find(row => row.id === game.comparisonId).boardLabel })),
      reportExactAfterNewlineNormalization: normalize(uploadedReport) === normalize(rendered),
      finalizedGames: report.finalizedGames, scoredGames: report.scoredGames, latestOutcomes: report.latestOutcomes,
      historicalErrors: report.historicalErrors, groups: report.groups.map(group => ({id:group.id,movement:group.grant.movement,cost:group.grant.cost,complete:group.complete,
        wins:group.wins,draws:group.draws,losses:group.losses,score:group.score,availableScore:group.availableScore,whiteScore:group.whiteScore,blackScore:group.blackScore,coverage:group.coverage,
        deployments:group.deployments,meanEntryPly:group.meanEntryPly,medianEntryPly:group.medianEntryPly,
        comparisons:group.comparisons.map(row => ({id:row.id,label:row.label,kind:row.kind,complete:row.complete,wins:row.wins,draws:row.draws,losses:row.losses,score:row.score,availableScore:row.availableScore,whiteScore:row.whiteScore,blackScore:row.blackScore,coverage:row.coverage})) })) };
    const selected = report.groups.find(group => group.grant.movement === 'FvW1sNsC');
    const selectedRecords = [...latest.values()].filter(row => row.groupId === selected.id && row.status === 'completed');
    entry.rank1 = { groupId: selected.id, records: selectedRecords.length,
      engineHashes: [...new Set(selectedRecords.map(row => row.engineSha256))],
      profileHashes: [...new Set(selectedRecords.map(row => row.profileHash))],
      registryHashes: [...new Set(selectedRecords.map(row => row.registryHash))],
      startingPositions: [...new Set(selectedRecords.map(row => row.startFen))].sort(),
      openingPositions: selectedRecords.map(row => row.openingDiagnostics.fen.split(' ').slice(0, 4).join(' ')).sort() };
    results.push(entry);
    process.stderr.write(`${name}: ${rows.length} records replayed, ${report.scoredGames} scored, tail ${rows.incompleteTailBytes}, exact report ${entry.reportExactAfterNewlineNormalization}\n`);
  }
  const rankRows = results.map(result => result.groups.find(group => group.movement === 'FvW1sNsC'));
  if (rankRows.some(group => !group.complete)) throw new Error('Do not pool an incomplete Rank 1 cohort.');
  const sum = (rows, field) => rows.reduce((value, row) => value + row[field], 0);
  const pooled = rows => {
    const wins = sum(rows, 'wins'), draws = sum(rows, 'draws'), losses = sum(rows, 'losses');
    return { wins, draws, losses, games: wins + draws + losses, score: (wins + draws / 2) / (wins + draws + losses) };
  };
  const rank1 = { ...pooled(rankRows), comparisons: rankRows[0].comparisons.map(before => {
    const after = rankRows[1].comparisons.find(row => row.label === before.label);
    if (!after || !before.complete || !after.complete) throw new Error('Rank 1 opponent coverage differs.');
    return { label: before.label, focus: before.availableScore, confirmation: after.availableScore, ...pooled([before, after]) };
  }), commonPostPrefixPositions: results[0].rank1.openingPositions.filter(fen => results[1].rank1.openingPositions.includes(fen)).length };
  fs.writeFileSync(path.join(output, 'audit.json'), JSON.stringify({schemaVersion:1,format:'rank-roster-revision-forensic-audit-001',sourceCodeCommit:'531bc8da476ecf255ecd02f3a24434bd01c1be5d',reviewedOn:'2026-12-03',validationScope:['Declared schedule and immutable profile/registry identities','Start/final FEN and exact SAN history replay','Seirawan gate events, remaining rights and reserves','Opening prefix, quiet-position diagnostics and first-search record derivation','Terminal outcome/result/reason','Latest-attempt complete same-opening color-pair scoring'],originalOwnedRuntimeProvenanceVerified:false,rank1,results},null,2)+'\n');
  process.stdout.write(`Offline audit: ${path.join(output, 'audit.json')}\n`);
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
