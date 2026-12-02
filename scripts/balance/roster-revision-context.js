'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const FILE = 'experiments/designs/roster-revision-001.json';
const SHA256 = 'c549998e689011b42a58878bf714a0f47b43a187b70aefb6c659d9d39fbdc483';
const sha = value => createHash('sha256').update(value).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
let cached;
function readContext() {
  if (cached) return cached;
  const raw = fs.readFileSync(path.resolve(__dirname, '../..', FILE));
  if (sha(raw) !== SHA256) throw new Error('The frozen roster revision source changed.');
  const data = JSON.parse(raw), trials = [...data.selectedGrants, ...data.rankTrials, ...data.goldTrials];
  if (data.schemaVersion !== 1 || data.selectedGrants.length !== 8 || data.rankTrials.length !== 3
    || data.goldTrials.length !== 5 || trials.length !== 16 || new Set(trials.map(row => row.id)).size !== 16
    || Object.keys(data.priors).length !== 16 || sha(data.ini.text) !== data.ini.sha256) throw new Error('Invalid roster revision coverage.');
  const previousBytes = fs.readFileSync(path.resolve(__dirname, '../..', data.retainedPriorSource.file));
  if (sha(previousBytes) !== data.retainedPriorSource.sha256) throw new Error('The retained grant priors changed.');
  const previous = JSON.parse(previousBytes);
  for (const trial of trials) {
    const prior = data.priors[trial.id];
    if (!Number.isSafeInteger(prior?.mg) || !Number.isSafeInteger(prior?.eg)
      || prior.mg < 1 || prior.eg < 1 || prior.mg > 10000 || prior.eg > 10000) throw new Error('Invalid revision search prior.');
    const query = data.query.rows.find(row => row.movement === trial.movement);
    if (query) {
      if (query.white.rawMg !== prior.mg || query.black.rawMg !== prior.mg
        || query.white.rawEg !== prior.eg || query.black.rawEg !== prior.eg) throw new Error('Revision prior differs from its static query.');
    } else if (!trial.baselineId || JSON.stringify(previous.priors[trial.baselineId]) !== JSON.stringify(prior)) throw new Error('Selected grant prior differs from its baseline.');
  }
  const { Chess } = require('chess.js'), earlier = new Set();
  for (const [name, openings] of [['focus', data.focusOpenings], ['confirmation', data.confirmationOpenings]]) {
    if (openings.length !== 16 || new Set(openings.map(row => row.id)).size !== 16) throw new Error('Each revision casebook needs sixteen named cases.');
    const seen = new Set();
    for (const opening of openings) {
      const board = new Chess();
      if (![2, 4, 6].includes(opening.moves.length)) throw new Error('Invalid revision prefix length.');
      for (const move of opening.moves) {
        if (!/^[abdefgh][27][abdefgh][3-6]$/.test(move) || move[0] !== move[2]
          || board.get(move.slice(0, 2))?.type !== 'p') throw new Error('Revision prefixes move ordinary non-c-file pawns only.');
        board.move({ from: move.slice(0, 2), to: move.slice(2, 4) });
        if (board.isCheck() || board.isGameOver()) throw new Error('A revision prefix gives check or ends the game.');
      }
      const position = board.fen().split(' ').slice(0, 4).join(' ');
      if (seen.has(position) || name === 'confirmation' && earlier.has(position)) throw new Error('Revision case positions repeat.');
      seen.add(position);
    }
    if (name === 'focus') for (const position of seen) earlier.add(position);
  }
  cached = freeze({ ...data, source: { file: FILE, sha256: SHA256, iniSha256: data.ini.sha256 } }); return cached;
}
module.exports = { FILE, SHA256, readContext };
