#!/usr/bin/env node
'use strict';
const controls = require('./puzzles/material-controls-run');
const HELP = `Seven-position material test

  npm.cmd run puzzles:material:controls -- --check
  npm.cmd run puzzles:material:controls -- --out puzzle-results/material-controls-laptop
  npm.cmd run puzzles:material:controls -- --resume puzzle-results/material-controls-laptop

Seven fresh MultiPV 3 screens, followed by bounded full-root proofs,
restricted-first-move diagnostics and ordinary-movement comparisons.
No new games or puzzle pack; archived results and old runs stay unchanged.

  --nodes N         Native TOTAL nodes/position (default 1000000)
  --threads N       Native threads only (default 1); proof stages stay serial
  --proof-nodes N   Verifier work visits/question (default 10000)
  --proof-ms N      Watchdog ms/question (default 60000; 0 = node-only)
  --analysis-only   Save native screens, then pause; normal --resume continues
  --stop-after N    Pause after N new saved stage decisions, including skips
  --engine PATH    Patched native executable, or FAIRY_STOCKFISH_PATH

Resume keeps original source/code/engine/settings and does not retry completed
caps. Ctrl+C preserves completed stages; only interrupted work may repeat.
Node-only skips the legacy check, whose frozen prover requires a watchdog.
Output: controls.json, screens.jsonl, proofs.jsonl, report.json and report.md.
`;
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = controls.parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), abort = () => controller.abort();
  process.on('SIGINT', abort); process.on('SIGTERM', abort);
  try { return await (dependencies.run || controls.run)({ ...options, signal: controller.signal, log }, dependencies); }
  finally { process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort); }
}
if (require.main === module) main().catch(error => { console.error('Material controls:', error.message); process.exitCode = 1; });
module.exports = { HELP, parseArgs: controls.parseArgs, main };
