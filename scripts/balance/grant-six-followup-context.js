'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const FILE = 'experiments/designs/grant-six-followup-001.json';
const SHA256 = '781ae91c91f0312c6705b5e2ce421732d09196f219a06a16b7aa173a3c124b02';
const sha = value => createHash('sha256').update(value).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
let cached;
function readContext() {
  if (cached) return cached;
  const raw = fs.readFileSync(path.resolve(__dirname, '../..', FILE));
  if (sha(raw) !== SHA256) throw new Error('The frozen level-six follow-up source changed.');
  const data = JSON.parse(raw), previous = require('./roster-revision-context').readContext();
  const movements = ['NHW', 'KfBbR', 'FsWvNvC', 'FvWsNsCsH', 'FvW2sNsC'];
  if (data.schemaVersion !== 1 || !Array.isArray(data.trials) || data.trials.length !== 5
    || new Set(data.trials.map(row => row.id)).size !== 5
    || !isDeepStrictEqual(data.trials.map(row => row.movement), movements)
    || data.trials.some(row => row.family !== 'king' || row.level !== 6)
    || !isDeepStrictEqual(data.settings, previous.settings)
    || !isDeepStrictEqual(data.retainedSource, previous.source && { file: previous.source.file, sha256: previous.source.sha256 })
    || Object.keys(data.priors).length !== 5 || sha(data.query.config) !== data.query.configSha256
    || !isDeepStrictEqual(data.query.rows.map(row => row.movement), movements)) throw new Error('Invalid level-six follow-up declaration.');
  for (const trial of data.trials) {
    const prior = data.priors[trial.id], query = data.query.rows.find(row => row.movement === trial.movement);
    if (!Number.isSafeInteger(prior?.mg) || !Number.isSafeInteger(prior?.eg)
      || prior.mg < 1 || prior.eg < 1 || prior.mg !== query.rawMg || prior.eg !== query.rawEg) throw new Error('A level-six movement search prior changed.');
  }
  const rank2 = previous.rankTrials.find(row => row.rankRange === 2);
  if (!isDeepStrictEqual(data.trials[4], rank2)
    || !isDeepStrictEqual(data.priors[rank2.id], previous.priors[rank2.id])) throw new Error('The retained Rank 2 definition or search prior changed.');
  if (data.baselineSource?.file !== 'experiments/designs/grant-six-baseline-001.json'
    || sha(fs.readFileSync(path.resolve(__dirname, '../..', data.baselineSource.file))) !== data.baselineSource.sha256) throw new Error('The archived Rank 1 comparison source changed.');
  cached = freeze({ ...data, openings: previous.confirmationOpenings,
    source: { file: FILE, sha256: SHA256 } }); return cached;
}
module.exports = { FILE, SHA256, readContext };
