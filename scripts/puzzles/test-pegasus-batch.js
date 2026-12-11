#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const {
  verifyPracticalMaterial
} = require('./practical-material-verifier');

const { resolveEngine } = require('../generate-puzzles');

const {
  CONFIG, VARIANT, loadFfish, rulesFor,
  materialBalance, UciSearch
} = require('./test-pegasus-position');

const defaults = {
  searchNodes: 250000,
  searchDepth: 14,
  minGapCp: 200,
  minimumGain: 200,
  maxSolverMoves: 3,
  capturePlies: 2,
  captureNodeLimit: 3000
};

const flags = {
  '--nodes': 'searchNodes',
  '--depth': 'searchDepth',
  '--gap': 'minGapCp',
  '--gain': 'minimumGain',
  '--moves': 'maxSolverMoves',
  '--captures': 'capturePlies',
  '--capture-nodes': 'captureNodeLimit'
};

const hash = x =>
  createHash('sha256').update(x).digest('hex');

function argumentsFor(argv) {
  const result = {
    input: path.resolve(
      'puzzle-results/pegasus-multipv-five-001/wide.json'
    ),
    out: null,
    engine: null,
    limit: Infinity,
    retryErrors: false,
    ...defaults
  };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];

    if (flag === '--retry-errors') {
      result.retryErrors = true;
      continue;
    }

    if (i + 1 >= argv.length) {
      throw new Error(`Missing value for ${flag}`);
    }

    const value = argv[++i];

    if (flag === '--input') {
      result.input = path.resolve(value);
    } else if (flag === '--out') {
      result.out = path.resolve(value);
    } else if (flag === '--engine') {
      result.engine = value;
    } else if (flag === '--limit') {
      result.limit = Number(value);
    } else if (flags[flag]) {
      result[flags[flag]] = Number(value);
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  for (const key of Object.values(flags)) {
    if (!Number.isSafeInteger(result[key]) ||
        result[key] < 0) {
      throw new Error(`Invalid ${key}`);
    }
  }

  if (
    result.searchNodes < 1 ||
    result.searchDepth < 1 ||
    result.minimumGain < 1 ||
    result.maxSolverMoves < 1 ||
    result.maxSolverMoves > 5 ||
    result.capturePlies > 8 ||
    result.captureNodeLimit < 1
  ) {
    throw new Error('Invalid search settings.');
  }

  if (
    result.limit !== Infinity &&
    (!Number.isSafeInteger(result.limit) ||
     result.limit < 1)
  ) {
    throw new Error(
      '--limit must be a positive integer.'
    );
  }

  result.out ||= path.join(
    path.dirname(result.input),
    'practical-results.jsonl'
  );

  return result;
}

function previousResults(out, runKey) {
  const recorded = new Map();

  if (!fs.existsSync(out)) return recorded;

  const lines = fs.readFileSync(out, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean);

  for (const line of lines) {
    const row = JSON.parse(line);

    if (row.runKey !== runKey) {
      throw new Error(
        'Output belongs to different inputs/settings. ' +
        'Use a new --out path.'
      );
    }

    recorded.set(row.positionId, row);
  }

  return recorded;
}

async function main() {
  const args = argumentsFor(
    process.argv.slice(2)
  );

  const inputBytes = fs.readFileSync(args.input);
  const wide = JSON.parse(inputBytes.toString('utf8'));

  const positions =
    wide?.source?.owner?.identity?.declaration
      ?.positions;

  if (
    wide.format !== 'levelup-puzzle-multipv-wide-001' ||
    !Array.isArray(positions) ||
    !positions.length ||
    positions.some(p =>
      !p.id ||
      typeof p.fen !== 'string' ||
      !['w', 'b'].includes(p.solverColor)
    )
  ) {
    throw new Error('Unexpected wide.json structure.');
  }

  const params = Object.fromEntries(
    Object.keys(defaults).map(
      key => [key, args[key]]
    )
  );

  const runKey = hash(JSON.stringify({
    inputHash: hash(inputBytes),
    params,
    variant: VARIANT
  }));

  fs.mkdirSync(path.dirname(args.out), {
    recursive: true
  });

  const previous = previousResults(
    args.out,
    runKey
  );

  const reference = new Map(
    (wide.source.report.positions || [])
      .map(p => [p.id, p])
  );

  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), 'pegasus-batch-')
  );

  const ini = path.join(
    temporary,
    'pegasus.ini'
  );

  fs.writeFileSync(ini, CONFIG);

  let engine;
  let interrupted = false;

  process.on('SIGINT', () => {
    interrupted = true;

    try {
      engine?.send('stop');
    } catch {}

    console.error(
      '\nStopping. Completed results are saved.'
    );
  });

  try {
    const ffish = await loadFfish(CONFIG);
    const rules = rulesFor(ffish);

    engine = new UciSearch(
      resolveEngine(args.engine)
    );

    await engine.start(ini);

    console.log(
      `Loaded ${positions.length} positions. ` +
      `Previously completed: ${previous.size}.`
    );

    let processed = 0;

    for (
      let index = 0;
      index < positions.length && !interrupted;
      index++
    ) {
      const p = positions[index];

      if (
        previous.has(p.id) &&
        !(
          args.retryErrors &&
          previous.get(p.id).status === 'error'
        )
      ) continue;

      if (processed >= args.limit) break;

      processed++;

      const begun = Date.now();

      let result;
      let status;
      let error;

      try {
        // One engine for all positions, but reset
        // its search state between unrelated games.
        engine.send('ucinewgame');
        await engine.ready();

        result = await verifyPracticalMaterial({
          rules,
          fen: p.fen,
          solverColor: p.solverColor,
          materialBalance,
          analyze: q => engine.analyze(q),
          ...params
        });

        status = result.status;
      } catch (e) {
        status = 'error';
        error = String(e?.stack || e);
      }

      // Do not save an interrupted search.
      if (interrupted) break;

      const archived = reference.get(p.id)
        ?.results
        ?.find(r => r.multipv === 3)
        ?.search
        ?.lines;

      const historicalGap =
        archived?.length >= 2 &&
        archived[0].score?.type === 'cp' &&
        archived[1].score?.type === 'cp'
          ? archived[0].score.value -
            archived[1].score.value
          : null;

      const row = {
        runKey,
        index,
        positionId: p.id,
        gameId: p.gameId,
        cohort: p.cohort,
        ply: p.ply,
        fen: p.fen,
        solverColor: p.solverColor,
        historicalGapCp: historicalGap,
        status,
        elapsedMs: Date.now() - begun,
        ...(result ? {result} : {}),
        ...(error ? {error} : {})
      };

      fs.appendFileSync(
        args.out,
        JSON.stringify(row) + '\n',
        'utf8'
      );

      previous.set(p.id, row);

      console.log(
        `${String(index + 1).padStart(3)}/` +
        `${positions.length} ` +
        `${status.padEnd(17)} ` +
        `${p.gameId} ` +
        `${result?.line?.join(' ') || ''} ` +
        `gain=${result?.gain ?? '—'} ` +
        `time=${(row.elapsedMs / 1000).toFixed(1)}s`
      );
    }
  } finally {
    try {
      engine?.close();
    } finally {
      fs.rmSync(temporary, {
        recursive: true,
        force: true
      });
    }
  }

  const rows = [...previous.values()].sort(
    (a, b) => a.index - b.index
  );

  const counts = {};

  for (const row of rows) {
    counts[row.status] =
      (counts[row.status] || 0) + 1;
  }

  const supported = rows
    .filter(r =>
      ['engine-supported', 'capture-supported']
        .includes(r.status)
    )
    .map(r => ({
      id: r.positionId,
      gameId: r.gameId,
      fen: r.fen,
      status: r.status,
      gain: r.result.gain,
      moves: r.result.line,
      solverMoves: r.result.solverMoves
    }));

  const summary = {
    format: 'pegasus-practical-batch-v1',
    runKey,
    input: args.input,
    output: args.out,
    total: positions.length,
    completed: previous.size,
    remaining: positions.length - previous.size,
    settings: params,
    counts,
    supported
  };

  const summaryPath =
    args.out.replace(/\.jsonl$/i, '') +
    '-summary.json';

  fs.writeFileSync(
    summaryPath,
    JSON.stringify(summary, null, 2) + '\n'
  );

  console.log(
    '\nSummary:',
    JSON.stringify(counts)
  );

  console.log('Results:', args.out);
  console.log('Summary:', summaryPath);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.stack || error);
    process.exitCode = 1;
  });
}
