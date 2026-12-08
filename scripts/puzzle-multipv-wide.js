#!/usr/bin/env node
'use strict';
const path = require('node:path');
const wide = require('./puzzles/multipv-wide');
const { resolveEngine } = require('./generate-puzzles');
const HELP = `Five-line screening of the SAME saved MultiPV probe roots

  npm.cmd run puzzles:multipv:wide -- --probe puzzle-results/pegasus-multipv-broad-001 --check
  npm.cmd run puzzles:multipv:wide -- --probe puzzle-results/pegasus-multipv-broad-001 --out puzzle-results/pegasus-multipv-five-001
  npm.cmd run puzzles:multipv:wide -- --probe puzzle-results/pegasus-multipv-broad-001 --resume puzzle-results/pegasus-multipv-five-001

The original inactive probe needs probe.json and report.json. No new games or
single-line arm: each saved root receives one MultiPV 5 search, default 160k
TOTAL nodes shared by its five lines. Skill 20/one thread/32 MiB; cleared hash.
All five scores and continuations are retained. Ranks 2–5 can nominate mistakes
at least 100 exact engine cp worse than rank 1; every nomination still needs
proof. More lines plus more total nodes do not guarantee greater depth.

  --nodes N        New run: 1,000–1,000,000 total nodes per root (default 160000)
  --stop-after N   Stop after 1–128 NEW completed roots this invocation
  --engine PATH   Compatible native engine; or FAIRY_STOCKFISH_PATH

--check replays evidence but starts no engine and writes no output. Ctrl+C
aborts the current search, preserving completed results. Resume keeps the
source, engine, code, roots and original node budget. The old probe is unchanged.
Outputs: wide.json, positions.jsonl, report.json, report.md. Screening only.
`;
function parseArgs(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { settings: { ...wide.DEFAULTS } }, seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i]?.startsWith('--') ? args[i].slice(2) : '';
    if (!['probe', 'out', 'resume', 'check', 'nodes', 'stop-after', 'engine'].includes(key) || seen.has(key)) throw new Error('Unknown or repeated wider option; see --help.');
    seen.add(key); if (key === 'check') { options.check = true; continue; }
    const value = args[++i]; if (!value || value.startsWith('--')) throw new Error(`--${key} needs a value.`);
    if (['nodes', 'stop-after'].includes(key)) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Invalid --${key}.`);
      if (key === 'nodes') options.settings.nodes = Number(value); else options.stopAfter = Number(value);
    } else options[key] = path.resolve(value);
  }
  wide.validateSettings(options.settings);
  if (!options.probe || [options.out, options.resume, options.check].filter(Boolean).length !== 1) throw new Error('Choose --probe and exactly one of --out, --resume or --check.');
  if (options.resume && seen.has('nodes')) throw new Error('Resume keeps the original node budget.');
  if (options.stopAfter !== undefined && (options.stopAfter < 1 || options.stopAfter > 128)) throw new Error('--stop-after must be 1–128.');
  if (options.check && (options.engine || options.stopAfter !== undefined)) throw new Error('--check starts no engine or output; omit --engine and --stop-after.');
  return options;
}
async function main(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args), log = dependencies.log || console.log;
  if (options.help) { log(HELP); return { help: true }; }
  const controller = new AbortController(), abort = () => controller.abort(); process.on('SIGINT', abort);
  try { return await (dependencies.run || wide.run)({ ...options, out: options.out || options.resume, resume: Boolean(options.resume),
    enginePath: options.check ? undefined : dependencies.enginePath || resolveEngine(options.engine), signal: controller.signal, log }, dependencies); }
  finally { process.removeListener('SIGINT', abort); }
}
if (require.main === module) main().catch(error => { console.error('Five-line MultiPV:', error.message); process.exitCode = 1; });
module.exports = { HELP, parseArgs, main };
