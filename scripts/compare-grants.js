#!/usr/bin/env node
'use strict';

const comparison = require('./balance/grant-comparison');
const HELP = `Reuse original grant games alongside the new follow-up, without engines.

  npm.cmd run balance:grants:compare -- --parent ORIGINAL_RUN --followup FOLLOWUP_RUN --out NEW_ARCHIVE
  npm.cmd run balance:grants:compare -- --report ARCHIVE

Stop both source runs cleanly first. The sources stay read only; this command
copies their journals, profiles, manifests and owned runtimes into a separate
portable analysis archive. Existing games retain their identities and costs.
No matches or searches run. Full scores require complete same-opening pairs.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (!['--parent', '--followup', '--out', '--report'].includes(flag) || Object.hasOwn(options, flag.slice(2))) throw new Error('Choose --parent OLD --followup NEW --out ARCHIVE, or --report ARCHIVE.');
    const value = args[++index]; if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value.`);
    options[flag.slice(2)] = value;
  }
  if (options.report ? Object.keys(options).length !== 1 : !options.parent || !options.followup || !options.out) throw new Error('Choose two sources and a new archive, or --report alone.');
  return options;
}
async function main(args = process.argv.slice(2), { log = console.log } = {}) {
  const options = parseArgs(args); if (options.help) { log(HELP); return; }
  const result = options.report ? await comparison.reportArchive(options.report) : await comparison.createArchive(options);
  log(`Grant comparison: ${result.markdown}`); return result;
}
if (require.main === module) main().catch(error => { console.error(`Grant comparison: ${error.message}`); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
