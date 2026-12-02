'use strict';

const { buildGrantRevisionPlan } = require('./grant-revision-plan');
const FORMAT = 'levelup-grant-confirmation-plan-001';
const ID = 'grant-confirmation-001';
const cache = new Map();
function buildPlan(rank) {
  if (![0, 1, 2].includes(rank)) throw new Error('Select the rank-grant range with --rank 0, 1 or 2 after reviewing the focus.');
  if (cache.has(rank)) return cache.get(rank);
  const context = require('./roster-revision-context').readContext();
  const { RANK_TRIALS, SELECTED_GRANTS } = require('../../src/balance-designs-roster-revision');
  const selectedRank = RANK_TRIALS.find(row => row.movement === `FvW${rank}sNsC`);
  if (!selectedRank || SELECTED_GRANTS.length !== 8) throw new Error('Choose eight selected grants and exactly one level-six rank design.');
  const trials = [...SELECTED_GRANTS, selectedRank].sort((a, b) => a.level - b.level);
  if (trials.length !== 9
    || new Set(trials.map(row => row.level)).size !== 9) throw new Error('Choose eight selected grants and exactly one level-six rank design.');
  const plan = buildGrantRevisionPlan({ id: `${ID}-rank${rank}`, format: FORMAT,
    question: 'Confirm one selected grant per trial cost on a fresh shared casebook after choosing the rank-grant design.',
    trials, openings: context.confirmationOpenings, context,
    selection: { rank, movement: selectedRank.movement, designId: selectedRank.id,
      policy: 'Explicit user-selected focus survivor; no automatic winner or repricing is inferred from earlier scores.' } });
  if (plan.scheduledGames !== 1440) throw new Error('The selected-roster confirmation must schedule 1,440 games.');
  cache.set(rank, plan); return plan;
}
module.exports = { FORMAT, ID, buildPlan };
