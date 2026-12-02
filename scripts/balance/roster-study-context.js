'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const FILE = 'experiments/designs/roster-study-001.json';
const SHA256 = '1ae0955c7b16d2263682f5452f22c6461d78c801ad64b16ebd40409f170e42a3';
const sha = value => createHash('sha256').update(value).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
let cached;
function readContext() {
  if (cached) return cached;
  const raw = fs.readFileSync(path.resolve(__dirname, '../..', FILE));
  const expected = SHA256;
  if (sha(raw) !== expected) throw new Error('The frozen roster-study source changed.');
  const data = JSON.parse(raw), trials = [...data.grants, ...data.level9];
  if (data.schemaVersion !== 1 || data.id !== 'roster-study-001' || data.grants.length !== 17
    || data.level9.length !== 5 || sha(data.ini.text) !== data.ini.sha256
    || new Set(trials.map(row => row.id)).size !== 22 || Object.keys(data.priors).length !== 22
    || data.query.rows.length !== 22 || data.openings.length !== 16) throw new Error('Invalid frozen roster-study coverage.');
  for (const trial of trials) {
    const prior = data.priors[trial.id], query = data.query.rows.find(row => row.id === trial.id);
    if (!query || query.movement !== trial.movement || query.letter !== trial.letter
      || !Number.isSafeInteger(prior?.mg) || !Number.isSafeInteger(prior?.eg)
      || prior.mg < 1 || prior.eg < 1 || prior.mg > 10000 || prior.eg > 10000
      || query.white.rawMg !== prior.mg || query.black.rawMg !== prior.mg
      || query.white.rawEg !== prior.eg || query.black.rawEg !== prior.eg) throw new Error('A frozen movement prior is inconsistent.');
  }
  const { Chess } = require('chess.js'), positions = new Set();
  for (const opening of data.openings) {
    const board = new Chess();
    if (!/^[a-z0-9-]+$/.test(opening.id) || ![2, 4].includes(opening.moves.length)) throw new Error('Invalid roster opening case.');
    for (const move of opening.moves) {
      if (!/^[abdefgh][27][abdefgh][3-6]$/.test(move) || move[0] !== move[2]
        || board.get(move.slice(0, 2))?.type !== 'p') throw new Error('Roster prefixes must develop ordinary non-c-file pawns.');
      board.move({ from: move.slice(0, 2), to: move.slice(2, 4) });
      if (board.isCheck() || board.isGameOver()) throw new Error('Roster prefixes must retain a quiet nonterminal position.');
    }
    const position = board.fen().split(' ').slice(0, 4).join(' ');
    if (positions.has(position)) throw new Error('Roster opening positions repeat.');
    positions.add(position);
  }
  cached = freeze({ ...data, source: { file: FILE, sha256: expected, iniSha256: data.ini.sha256 } });
  return cached;
}
module.exports = { FILE, SHA256, readContext };
