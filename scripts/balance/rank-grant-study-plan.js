'use strict';

const { buildGrantRevisionPlan } = require('./grant-revision-plan');
const FORMAT = 'levelup-rank-grant-study-plan-001';
const ID = 'rank-grant-study-001';
let cached;
function buildPlan() {
  if (cached) return cached;
  const context = require('./roster-revision-context').readContext();
  const { RANK_TRIALS } = require('../../src/balance-designs-roster-revision');
  if (RANK_TRIALS.length !== 3 || RANK_TRIALS.some(row => row.level !== 6)) throw new Error('The focus requires exactly three cost-six rank grants.');
  const plan = buildGrantRevisionPlan({ id: ID, format: FORMAT,
    question: 'Compare vertical ranges zero/unlimited, one and two on the new rank/camel/knight grant at the same trial cost six.',
    trials: RANK_TRIALS, openings: context.focusOpenings, context });
  if (plan.scheduledGames !== 480) throw new Error('The level-six focus must schedule 480 games.');
  cached = plan; return cached;
}
module.exports = { FORMAT, ID, buildPlan };
