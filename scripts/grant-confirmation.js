#!/usr/bin/env node
'use strict';

// Select a fixed owned entry only when creating/checking a declaration. Saved
// runs route through their original recorded choice, never a new default.
const fs = require('node:fs');
const path = require('node:path');
const { createGatedStudy } = require('./balance/gated-study-runner');
const parseCommon = createGatedStudy().parseArgs;
const HELP = `Confirm the selected nine-grant roster after the level-six focus

  npm.cmd run balance:grants:confirm -- --out NEW_DIRECTORY --rank 0|1|2 [--jobs 3]
  npm.cmd run balance:grants:confirm -- --check --rank 0|1|2
  npm.cmd run balance:grants:confirm -- --resume DIRECTORY
  npm.cmd run balance:grants:confirm -- --report DIRECTORY

Select a rank-grant shape after reviewing the focused test. Zero means
unlimited clear vertical range; one and two mean those maximum ranges.
Each choice has a separate immutable owned runtime and 1,440 scheduled games.
Omit --rank when resuming/reporting: the saved run already owns its choice.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const forwarded = []; let rank;
  for (let index = 0; index < args.length; index++) {
    if (args[index] !== '--rank') { forwarded.push(args[index]); continue; }
    if (rank !== undefined || !/^[012]$/.test(args[index + 1] || '')) throw new Error('Choose --rank 0, 1 or 2 exactly once.');
    rank = Number(args[++index]);
  }
  const options = parseCommon(forwarded);
  if (options.out || options.check) {
    if (rank === undefined) throw new Error('New confirmation studies require --rank 0, 1 or 2 after reviewing the focus.');
  } else if (rank !== undefined) throw new Error('Resume/report use the saved rank choice; omit --rank.');
  return { ...options, ...(rank !== undefined ? { rank } : {}), forwarded };
}
function savedRank(directory) {
  const root = path.resolve(directory), stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Select an ordinary saved confirmation directory.');
  const file = path.join(root, 'gated-runtime.json'), ownerStat = fs.lstatSync(file);
  if (!ownerStat.isFile() || ownerStat.isSymbolicLink()) throw new Error('Saved confirmation ownership is missing or linked.');
  const owner = JSON.parse(fs.readFileSync(file, 'utf8'));
  const match = /^levelup-grant-confirmation-rank([012])-001$/.exec(owner.format || '');
  if (owner.schemaVersion !== 1 || !match) throw new Error('This directory does not own a selected grant confirmation.');
  return Number(match[1]);
}
async function main(args = process.argv.slice(2), { log = console.log, load = rank => require(`./grant-confirmation-rank${rank}`), ...dependencies } = {}) {
  const options = parseArgs(args); if (options.help) { log(HELP); return; }
  const rank = options.rank === undefined ? savedRank(options.resume || options.report) : options.rank;
  return load(rank).main(options.forwarded, { ...dependencies, log });
}
if (require.main === module) main().catch(error => { console.error(`Grant confirmation: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, parseArgs, savedRank, main };
