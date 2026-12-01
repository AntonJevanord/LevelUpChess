'use strict';

// New identities for the requested movement changes. The old eighteen remain
// available only to reconstruct their frozen context in this private overlay.
const original = require('./balance-designs-grant-screen');
const TRIALS = Object.freeze([
  ['ferz-initial-double', 1, 'Diagonal steps with home-rank quiet forward two', 'FimfnD', 'ferz'],
  ['ferz-initial-range', 1, 'Diagonal steps with home-rank quiet forward one or two', 'FimfW2', 'ferz'],
  ['starfish', 1, 'Half-knight with forward two-square jump', 'fsNbNfD', 'half-knight'],
  ['forward-knight-ferz', 2, 'Forward knight jumps and forward diagonal steps', 'fhNfF', 'forward-knight-back-ferz'],
  ['back-knight-forward-range', 4, 'Backward knight jumps and forward two-square king lines', 'bhNfK2', 'forward-knight-back-king-range'],
].map(([key, level, label, movement, baselineKey]) => Object.freeze({ key, level, label, movement,
  id: `king.grant-followup-${key}@1`, baselineId: original.TRIALS.find(trial => trial.key === baselineKey).id })));

const ADDED_DEFINITIONS = Object.freeze(TRIALS.map(trial => {
  const baseline = original.NEW_DEFINITIONS.find(body => body.id === trial.baselineId);
  return Object.freeze({ ...baseline, id: trial.id, level: trial.level, movement: trial.movement });
}));
const NEW_DEFINITIONS = Object.freeze([...original.NEW_DEFINITIONS, ...ADDED_DEFINITIONS]);

function revisionProbes(profile) {
  const { placementFromMap } = require('./profile-fen');
  const trials = new Map(TRIALS.map(trial => [trial.id, trial]));
  // Reuse the original generic grant frames without changing their old IDs or
  // fixtures. Only the local frame-generator view uses the baseline identity.
  const view = Object.fromEntries(Object.entries(profile.definitionsByLetter || {}).map(([letter, body]) =>
    [letter, trials.has(body.id) ? { ...body, id: trials.get(body.id).baselineId } : body]));
  const probes = original.revisionProbes({ ...profile, definitionsByLetter: view }).map(probe => {
    const trial = TRIALS.find(row => probe.name.startsWith(row.baselineId + ':')
      && Object.values(profile.definitionsByLetter).some(body => body.id === row.id));
    return trial ? { ...probe, name: probe.name.replace(trial.baselineId, trial.id) } : probe;
  });
  const reflect = square => square[0] + (9 - Number(square[1]));
  const swap = piece => piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase();
  for (const [letter, body] of Object.entries(profile.definitionsByLetter || {})) {
    if (!trials.has(body.id) || !body.movement.includes('i')) continue;
    for (const rank of [1, 2, 3]) {
      const source = 'd' + rank, forward = 'd' + (rank + 1), two = 'd' + (rank + 2);
      const frames = [
        ['clear forward path', {}], ['blocked intermediate square', { [forward]: 'P' }],
        ['quiet forward move cannot capture', { [forward]: 'p', [two]: 'p' }],
      ];
      for (const [name, extra] of frames) for (const black of [false, true]) {
        const pieces = { a1: 'K', h8: 'k', [source]: letter.toUpperCase(), ...extra };
        const map = new Map(Object.entries(pieces).map(([square, piece]) => black
          ? [reflect(square), swap(piece)] : [square, piece]));
        probes.push({ name: `${body.id}: ${black ? 'Black' : 'White'} rank ${rank} ${name}`,
          fen: `${placementFromMap(map)} ${black ? 'b' : 'w'} - - 0 1` });
      }
    }
  }
  return probes;
}

module.exports = { TRIALS, ADDED_DEFINITIONS, NEW_DEFINITIONS, revisionProbes };
