'use strict';

const { createHash } = require('node:crypto');
const { buildGrantRevisionPlan } = require('./grant-revision-plan');
const FORMAT = 'levelup-grant-six-followup-plan-001';
const ID = 'grant-six-followup-001';
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
let cached;
function buildPlan() {
  if (cached) return cached;
  const context = require('./grant-six-followup-context').readContext();
  const { TRIALS, followupProbes } = require('../../src/balance-designs-grant-six-followup');
  const base = buildGrantRevisionPlan({ id: ID, format: FORMAT,
    question: 'Compare five level-six grant movement hypotheses on the common confirmation cases and fixed two-L3 packages, with archived Rank 1 as separate comparison evidence.',
    trials: TRIALS, openings: context.openings, context });
  const groups = base.groups.map(group => {
    const extra = followupProbes(group.profile);
    return extra.length ? { ...group, profile: { ...group.profile,
      capabilityProbes: [...group.profile.capabilityProbes, ...extra] } } : group;
  });
  const { hash: ignored, ...declaration } = base;
  const payload = { ...declaration, groups,
    sources: [...base.sources, context.retainedSource, context.baselineSource],
    historicalComparison: { source: context.baselineSource,
      movement: 'FvW1sNsC', games: 160, includedInNewSchedule: false,
      policy: 'The completed Rank 1 confirmation is archived comparison evidence. It is neither replayed nor appended as outcomes for any changed movement. The Rank 2 focus used a different casebook and is not pooled into this follow-up.' } };
  if (groups.length !== 5 || base.scheduledGames !== 800
    || groups.some(group => group.grant.cost !== 6 || group.schedule.length !== 160)) throw new Error('The level-six follow-up must schedule exactly 800 new games.');
  cached = freeze({ ...payload, hash: sha(payload) }); return cached;
}
module.exports = { FORMAT, ID, buildPlan };
