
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
  CONFIG,
  VARIANT,
  loadFfish,
  rulesFor,
  materialBalance,
  UciSearch
} = require('./test-pegasus-position');

const VERSION = 'pegasus-original-vs-null-v1';

const DEFAULTS = {
  searchNodes: 250000,
  searchDepth: 14,
  minGapCp: 200,
  minimumGain: 200,
  maxSolverMoves: 3,
  capturePlies: 2,
  captureNodeLimit: 3000
};

const FLAGS = {
  '--nodes': 'searchNodes',
  '--depth': 'searchDepth',
  '--gap': 'minGapCp',
  '--gain': 'minimumGain',
  '--moves': 'maxSolverMoves',
  '--captures': 'capturePlies',
  '--capture-nodes': 'captureNodeLimit'
};

const SUPPORTED = new Set([
  'engine-supported',
  'capture-supported'
]);

const hash = data =>
  createHash('sha256').update(data).digest('hex');

function readArgs(argv) {
  const args = {
    input: path.resolve(
      'puzzle-results/pegasus-multipv-five-001/wide.json'
    ),
    out: null,
    engine: null,
    limit: Infinity,
    retryErrors: false,
    ...DEFAULTS
  };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];

    if (flag === '--retry-errors') {
      args.retryErrors = true;
      continue;
    }

    if (!flag.startsWith('--') || i + 1 >= argv.length) {
      throw new Error(
        `Missing value or unknown option: ${flag}`
      );
    }

    const value = argv[++i];

    if (flag === '--input') {
      args.input = path.resolve(value);
    } else if (flag === '--out') {
      args.out = path.resolve(value);
    } else if (flag === '--engine') {
      args.engine = value;
    } else if (flag === '--limit') {
      args.limit = Number(value);
    } else if (FLAGS[flag]) {
      args[FLAGS[flag]] = Number(value);
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  for (const key of Object.keys(DEFAULTS)) {
    if (
      !Number.isSafeInteger(args[key]) ||
      args[key] < 0
    ) {
      throw new Error(`Invalid setting: ${key}`);
    }
  }

  if (
    args.searchNodes < 1 ||
    args.searchDepth < 1 ||
    args.minimumGain < 1 ||
    args.maxSolverMoves < 1 ||
    args.maxSolverMoves > 5 ||
    args.capturePlies > 8 ||
    args.captureNodeLimit < 1
  ) {
    throw new Error('Invalid search settings.');
  }

  if (
    args.limit !== Infinity &&
    (
      !Number.isSafeInteger(args.limit) ||
      args.limit < 1
    )
  ) {
    throw new Error(
      '--limit must be a positive integer.'
    );
  }

  args.out ||= path.join(
    path.dirname(args.input),
    'practical-null-results.jsonl'
  );

  return args;
}

/**
 * Construct a hypothetical null-move position.
 *
 * The CURRENT player passes.
 * The OTHER player becomes the puzzle solver.
 *
 * A null move is illegal in check.
 * En passant rights disappear.
 * Castling rights remain unchanged.
 */
function makeNullCandidate(rules, fen) {
  const before = rules.createBoard(fen);

  try {
    if (before.isCheck()) {
      return { skipReason: 'pass-in-check' };
    }

    if (before.outcome()) {
      return { skipReason: 'source-terminal' };
    }

    const parts = before.fen().trim().split(/\s+/);

    if (parts.length !== 6) {
      throw new Error('Unexpected six-field FEN.');
    }

    const passedColor = before.turn();

    if (parts[1] !== passedColor) {
      throw new Error('FEN turn mismatch.');
    }

    // Reverse the side to move.
    parts[1] = passedColor === 'w' ? 'b' : 'w';

    // Passing expires en passant rights.
    parts[3] = '-';

    // A null move is a non-pawn, non-capture move.
    parts[4] = String(Number(parts[4]) + 1);

    // Black's pass completes the move number.
    if (passedColor === 'b') {
      parts[5] = String(Number(parts[5]) + 1);
    }

    const after = rules.createBoard(
      parts.join(' ')
    );

    try {
      if (after.turn() !== parts[1]) {
        throw new Error(
          'Synthetic FEN turn mismatch.'
        );
      }

      if (after.outcome()) {
        return { skipReason: 'null-terminal' };
      }

      return {
        fen: after.fen(),
        passedColor,
        solverColor: after.turn()
      };
    } finally {
      after.dispose();
    }
  } finally {
    before.dispose();
  }
}

function loadPrevious(out, runKey) {
  const rows = new Map();

  if (!fs.existsSync(out)) {
    return rows;
  }

  const lines = fs.readFileSync(out, 'utf8')
    .split(/\r?\n/);

  for (const line of lines) {
    if (!line.trim()) continue;

    const row = JSON.parse(line);

    if (row.runKey !== runKey) {
      throw new Error(
        'Output uses different inputs/code/settings. ' +
        'Choose another --out.'
      );
    }

    rows.set(row.candidateId, row);
  }

  return rows;
}

function buildSummary(
  positions,
  rows,
  settings,
  input,
  out,
  runKey
) {
  const arms = {};
  const supported = [];

  for (const arm of ['original', 'null']) {
    const candidates = [...rows.values()]
      .filter(r => r.arm === arm);

    const counts = {};

    for (const c of candidates) {
      counts[c.status] =
        (counts[c.status] || 0) + 1;

      if (SUPPORTED.has(c.status)) {
        supported.push({
          arm,
          positionId: c.positionId,
          gameId: c.gameId,
          fen: c.fen,
          solverColor: c.solverColor,
          status: c.status,
          gain: c.result.gain,
          moves: c.result.line,
          solverMoves: c.result.solverMoves
        });
      }
    }

    arms[arm] = {
      completed: candidates.length,
      remaining: positions.length - candidates.length,
      counts,
      supportedCount: candidates.filter(
        r => SUPPORTED.has(r.status)
      ).length
    };
  }

  let bothSupported = 0;
  let onlyOriginal = 0;
  let onlyNull = 0;
  let neither = 0;
  let completedPairs = 0;

  for (const p of positions) {
    const a = rows.get(`${p.id}:original`);
    const b = rows.get(`${p.id}:null`);

    if (!a || !b) continue;

    completedPairs++;

    const x = SUPPORTED.has(a.status);
    const y = SUPPORTED.has(b.status);

    if (x && y) {
      bothSupported++;
    } else if (x) {
      onlyOriginal++;
    } else if (y) {
      onlyNull++;
    } else {
      neither++;
    }
  }

  return {
    format: VERSION,
    runKey,
    input,
    output: out,
    totalPositions: positions.length,
    completedPairs,
    settings,
    arms,
    pairs: {
      bothSupported,
      onlyOriginal,
      onlyNull,
      neither
    },
    supported
  };
}

async function main() {
  const args = readArgs(process.argv.slice(2));

  const inputBytes = fs.readFileSync(args.input);

  const wide = JSON.parse(
    inputBytes.toString('utf8')
  );

  const positions =
    wide?.source?.owner?.identity?.declaration
      ?.positions;

  if (
    wide.format !== 'levelup-puzzle-multipv-wide-001' ||
    !Array.isArray(positions) ||
    positions.length === 0 ||
    positions.some(p =>
      !p.id ||
      typeof p.fen !== 'string' ||
      !['w', 'b'].includes(p.solverColor)
    )
  ) {
    throw new Error(
      'Unexpected wide.json data format.'
    );
  }

  const settings = Object.fromEntries(
    Object.keys(DEFAULTS).map(
      k => [k, args[k]]
    )
  );

  // Changing the runner, verifier or settings
  // invalidates previous resumable results.
  const runKey = hash(JSON.stringify({
    version: VERSION,
    input: hash(inputBytes),
    runner: hash(fs.readFileSync(__filename)),
    verifier: hash(
      fs.readFileSync(
        require.resolve(
          './practical-material-verifier'
        )
      )
    ),
    profile: hash(CONFIG),
    settings,
    variant: VARIANT,
    engine: args.engine || 'default'
  }));

  fs.mkdirSync(path.dirname(args.out), {
    recursive: true
  });

  const rows = loadPrevious(
    args.out,
    runKey
  );

  const temp = fs.mkdtempSync(
    path.join(os.tmpdir(), 'pegasus-null-')
  );

  const ini = path.join(
    temp,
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
      '\nInterrupted. Completed rows are already saved.'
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
      `Loaded ${positions.length} base positions. ` +
      `Previous rows: ${rows.size}.`
    );

    let selected = 0;

    for (
      let index = 0;
      index < positions.length && !interrupted;
      index++
    ) {
      const p = positions[index];

      const todo = ['original', 'null']
        .filter(arm => {
          const old = rows.get(
            `${p.id}:${arm}`
          );

          return (
            !old ||
            (
              args.retryErrors &&
              old.status === 'error'
            )
          );
        });

      if (!todo.length) continue;

      if (selected >= args.limit) break;

      // --limit counts source positions,
      // not individual engine searches.
      selected++;

      for (const arm of todo) {
        if (interrupted) break;

        const started = Date.now();

        let fen = p.fen;
        let solverColor = p.solverColor;
        let passedColor = null;

        let result;
        let status;
        let skipReason;
        let error;

        try {
          if (arm === 'null') {
            const candidate = makeNullCandidate(
              rules,
              p.fen
            );

            if (candidate.skipReason) {
              status = 'skipped';
              skipReason = candidate.skipReason;
            } else {
              ({
                fen,
                solverColor,
                passedColor
              } = candidate);
            }
          }

          if (!status) {
            // Reset native search state between
            // unrelated candidate positions.
            engine.send('ucinewgame');

            await engine.ready();

            result = await verifyPracticalMaterial({
              rules,
              fen,
              solverColor,
              materialBalance,
              analyze: query =>
                engine.analyze(query),
              ...settings
            });

            status = result.status;
          }
        } catch (e) {
          status = 'error';
          error = String(
            e?.stack || e
          );
        }

        // Do not save interrupted searches.
        if (interrupted) break;

        const row = {
          runKey,
          candidateId: `${p.id}:${arm}`,
          positionId: p.id,
          index,
          arm,
          gameId: p.gameId,
          cohort: p.cohort,
          ply: p.ply,
          sourceFen: p.fen,
          fen,
          solverColor,
          passedColor,
          status,
          elapsedMs: Date.now() - started,

          ...(skipReason ? { skipReason } : {}),
          ...(result ? { result } : {}),
          ...(error ? { error } : {})
        };

        fs.appendFileSync(
          args.out,
          JSON.stringify(row) + '\n',
          'utf8'
        );

        rows.set(
          row.candidateId,
          row
        );

        console.log(
          `${String(index + 1).padStart(3)}/` +
          `${positions.length} ` +
          `${arm.padEnd(8)} ` +
          `${status.padEnd(17)} ` +
          `${p.gameId} ` +
          `${result?.line?.join(' ') || skipReason || ''} ` +
          `gain=${result?.gain ?? '-'} ` +
          `time=${(row.elapsedMs / 1000).toFixed(1)}s`
        );
      }
    }
  } finally {
    try {
      engine?.close();
    } finally {
      fs.rmSync(temp, {
        recursive: true,
        force: true
      });
    }

    const summary = buildSummary(
      positions,
      rows,
      settings,
      args.input,
      args.out,
      runKey
    );

    const summaryFile =
      args.out.replace(/\.jsonl$/i, '') +
      '-summary.json';

    fs.writeFileSync(
      summaryFile,
      JSON.stringify(summary, null, 2) + '\n'
    );

    console.log(
      '\nOriginal:',
      JSON.stringify(
        summary.arms.original.counts
      )
    );

    console.log(
      'Null:    ',
      JSON.stringify(
        summary.arms.null.counts
      )
    );

    console.log(
      'Pairs:   ',
      JSON.stringify(
        summary.pairs
      )
    );

    console.log('Results:', args.out);
    console.log('Summary:', summaryFile);
  }
}

if (require.main === module) {
  main().catch(e => {
    console.error(
      e?.stack || e
    );

    process.exitCode = 1;
  });
}

module.exports = {
  readArgs,
  makeNullCandidate,
  buildSummary
};
