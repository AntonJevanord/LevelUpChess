
'use strict';

// scripts/puzzles/mate-hanger.js
// Replays Pegasus games and discovers potential mating blunders.
// Uses existing collection-run.js and multipv-uci.js.
//
// Discovery only: candidates still need the mate verifier.

const fs = require('node:fs');
const path = require('node:path');

const { MultiPVEngine } = require('./multipv-uci');
const { createRules } = require('./collection-run');

const ROOT = path.resolve(__dirname, '../..');
const SOURCE = path.join(
  ROOT, 'puzzle-results', 'pegasus-source'
);
const DEFAULT_ENGINE = path.join(
  ROOT, 'stockfish', 'fairy-stockfish-levelup_x86-64.exe'
);

function readArgs(argv) {
  const opt = {
    source: SOURCE,
    engine: DEFAULT_ENGINE,
    out: null,
    mode: 'all',
    multipv: 32,
    nodes: 500000,
    depth: 7,
    maxMate: 3,
    games: Infinity,
    skipOpening: true
  };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];

    if (flag === '--include-opening') {
      opt.skipOpening = false;
      continue;
    }

    if (flag === '--help') {
      opt.help = true;
      continue;
    }

    const key = {
      '--source': 'source',
      '--engine': 'engine',
      '--out': 'out',
      '--mode': 'mode',
      '--multipv': 'multipv',
      '--nodes': 'nodes',
      '--depth': 'depth',
      '--max-mate': 'maxMate',
      '--games': 'games'
    }[flag];

    if (!key || i + 1 >= argv.length) {
      throw Error(`Unknown or incomplete option: ${flag}`);
    }

    const value = argv[++i];

    opt[key] = ['multipv', 'nodes', 'depth', 'maxMate', 'games']
      .includes(key) ? Number(value) : value;
  }

  if (opt.help) return opt;

  if (!['all', 'played'].includes(opt.mode)) {
    throw Error('--mode must be all or played');
  }

  for (const key of ['multipv', 'nodes', 'depth', 'maxMate']) {
    if (!Number.isSafeInteger(opt[key]) || opt[key] < 1) {
      throw Error(`Invalid ${key}`);
    }
  }

  if (opt.games !== Infinity &&
      (!Number.isSafeInteger(opt.games) || opt.games < 1)) {
    throw Error('Invalid --games');
  }

  if (opt.maxMate > 3) {
    throw Error('This experiment supports mate in 1–3');
  }

  if (opt.multipv > 500) {
    throw Error('MultiPV exceeds engine maximum of 500');
  }

  opt.source = path.resolve(opt.source);
  opt.engine = path.resolve(opt.engine);
  // A collection is an owned directory with a closed file list. Candidate
  // output inside it would make the source fail validation on the next read.
  opt.out = path.resolve(opt.out || path.join(
    path.dirname(opt.source), `${path.basename(opt.source)}-mate-hanger`, 'candidates.jsonl'
  ));
  const relative = path.relative(opt.source, opt.out);
  if (!relative || relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
    throw Error('Keep mate-hanger output outside the owned source directory.');
  }

  return opt;
}

function readGames(file) {
  return fs.readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw Error(
          `Invalid JSONL line ${index + 1}: ${error.message}`
        );
      }
    });
}

// UCI mate scores are relative to the side to move.
// At the defender's turn, mate -3 means that the
// opponent can force mate in three moves.

function losingMate(score, maxMate) {
  if (
    score?.type !== 'mate' ||
    score.bound ||
    !Number.isInteger(score.value) ||
    score.value >= 0 ||
    -score.value > maxMate
  ) {
    return null;
  }

  return -score.value;
}

function winningMate(score, maxMate) {
  if (
    score?.type !== 'mate' ||
    score.bound ||
    !Number.isInteger(score.value) ||
    score.value <= 0 ||
    score.value > maxMate
  ) {
    return null;
  }

  return score.value;
}

// Keep only a complete, internally consistent MultiPV
// snapshot, rather than mixing different search depths.

function trustworthyLines(search, expected) {
  if (
    !search.complete ||
    !search.bestmoveConsistent ||
    search.lines.length !== expected ||
    search.newerDepthIncomplete
  ) {
    return [];
  }

  const depth = search.depth;

  const lines = [...search.lines].sort(
    (a, b) => a.multipv - b.multipv
  );

  if (lines.some((line, index) =>
    line.multipv !== index + 1 ||
    line.depth !== depth ||
    !line.pv?.[0] ||
    !line.score ||
    line.score.bound
  )) {
    return [];
  }

  return lines;
}

async function scanGame(game, {
  rules,
  engine,
  options,
  onCandidate
}) {
  if (!Array.isArray(game.moves) || !game.startFen) {
    throw Error(`Invalid game: ${game.id}`);
  }

  const board = rules.createBoard(game.startFen);

  const stats = {
    scans: 0,
    incomplete: 0,
    candidates: 0,
    played: 0,
    synthetic: 0
  };

  try {
    for (let ply = 0; ply < game.moves.length; ply++) {
      if (ply % 10 === 0) {
        console.log(
          `[hanger] ${game.id}: ply ${ply}/${game.moves.length}, ` +
          `${stats.scans} searches, ${stats.candidates} candidates`
        );
      }
      if (board.outcome()) {
        throw Error(`${game.id}: game ended before ply ${ply}`);
      }

      const fen = board.fen();
      const defender = board.turn();
      const legal = board.moves();
      const actual = game.moves[ply];

      if (!legal.includes(actual)) {
        throw Error(
          `${game.id}: illegal move ${actual} at ply ${ply}`
        );
      }

      const eligible = !options.skipOpening ||
        ply >= (game.openingMoves?.length || 0);

      // ALL MODE:
      // Search the position before the defender moves.
      // Negative mate scores identify potential blunders.

      if (eligible &&
          options.mode === 'all' &&
          legal.length >= 2) {

        const count = Math.min(
          options.multipv, legal.length
        );

        const search = await engine.searchMultiPV({
          fen,
          moves: [],
          nodes: options.nodes,
          depth: options.depth,
          multipv: count,
          legalMoveCount: legal.length
        });

        stats.scans++;

        const lines = trustworthyLines(search, count);

        if (!lines.length) {
          stats.incomplete++;
        } else {
          // We require at least one apparently non-losing
          // alternative, so the position looks avoidable.
          const escape = lines.some(line =>
            line.score.type === 'cp' ||
            (
              line.score.type === 'mate' &&
              line.score.value >= 0
            )
          );

          if (escape) {
            for (const line of lines) {
              const mateMoves = losingMate(
                line.score, options.maxMate
              );

              if (!mateMoves) continue;

              const blunder = line.pv[0];

              if (!legal.includes(blunder)) continue;

              const source = blunder === actual
                ? 'played'
                : 'synthetic';

              const candidate = {
                format: 'levelup-mate-hanger-candidate-v1',
                gameId: game.id,
                ply,

                // Lichess-style starting position.
                FEN: fen,
                setupMove: blunder,
                Moves: [blunder, ...line.pv.slice(1)],

                solverColor: defender === 'w'
                  ? 'b'
                  : 'w',

                mateMoves,
                source,
                observedMove: actual,
                multipvRank: line.multipv,

                depth: search.depth,
                nodesLimit: options.nodes,
                pv: line.pv,

                verified: false
              };

              await onCandidate(candidate);

              stats.candidates++;
              stats[source]++;
            }
          }
        }
      }

      // Continue replaying the actual recorded game.
      if (!board.push(actual)) {
        throw Error(
          `${game.id}: failed to replay ${actual}`
        );
      }

      // PLAYED MODE:
      // Only search the position after the actual move.
      // This is cheaper, but doesn't establish that the
      // opponent could have avoided the mate.

      if (eligible &&
          options.mode === 'played' &&
          !board.outcome()) {

        const after = board.fen();
        const replies = board.moves();

        if (!replies.length) continue;

        const count = Math.min(2, replies.length);

        const search = await engine.searchMultiPV({
          fen: after,
          moves: [],
          nodes: options.nodes,
          depth: options.depth,
          multipv: count,
          legalMoveCount: replies.length
        });

        stats.scans++;

        const lines = trustworthyLines(search, count);

        if (!lines.length) {
          stats.incomplete++;
          continue;
        }

        const first = lines[0];

        const mateMoves = winningMate(
          first.score, options.maxMate
        );

        if (
          !mateMoves ||
          !replies.includes(first.pv[0])
        ) {
          continue;
        }

        const candidate = {
          format: 'levelup-mate-hanger-candidate-v1',
          gameId: game.id,
          ply,

          FEN: fen,
          setupMove: actual,
          Moves: [actual, ...first.pv],

          solverColor: board.turn(),
          mateMoves,

          source: 'played',
          observedMove: actual,
          multipvRank: 1,

          depth: search.depth,
          nodesLimit: options.nodes,
          pv: first.pv,

          verified: false
        };

        await onCandidate(candidate);

        stats.candidates++;
        stats.played++;
      }
    }

    if (game.finalFen && board.fen() !== game.finalFen) {
      throw Error(
        `${game.id}: final FEN does not match recorded game`
      );
    }

    return stats;

  } finally {
    board.dispose();
  }
}

async function main() {
  const options = readArgs(process.argv.slice(2));
  console.log('[hanger] Started');
  if (options.help) {
    console.log(`
Mate hanger

--mode all|played
--multipv 32
--nodes 500000
--depth 7
--max-mate 3
--games 2
--source DIRECTORY
--engine EXECUTABLE
--out FILE (default: a sibling folder outside the source)
--include-opening
`);
    return;
  }

  const source = options.source;

  const gameFile = path.join(source, 'games.jsonl');
  const profileFile = path.join(source, 'profile.json');
  const variantPath = path.join(source, 'profile.ini');

  for (const file of [
    gameFile,
    profileFile,
    variantPath,
    options.engine
  ]) {
    if (!fs.existsSync(file)) {
      throw Error(`Required file not found: ${file}`);
    }
  }

  const profile = JSON.parse(
    fs.readFileSync(profileFile, 'utf8')
  );

  // Same variant-aware rules used by collection-run.js.
  const rules = await createRules(profile);

  const records = readGames(gameFile);

  // Keep the latest attempt for each game.
  const latest = new Map();

  for (const game of records) {
    const previous = latest.get(game.id);

    if (!previous || game.attempt > previous.attempt) {
      latest.set(game.id, game);
    }
  }

  const games = [...latest.values()]
    .filter(game => game.status === 'completed')
    .slice(0, options.games);

  if (fs.existsSync(options.out)) {
    throw Error(
      `Output already exists: ${options.out}. ` +
      `Use --out with a different filename.`
    );
  }

  fs.mkdirSync(
    path.dirname(options.out),
    { recursive: true }
  );

  const engine = new MultiPVEngine({
    path: options.engine,
    variantPath,
    variant: profile.variant,
    options: {
      skill: 20,
      threads: 1,
      hash: 32
    }
  });

  const totals = {
    games: 0,
    plies: 0,
    scans: 0,
    incomplete: 0,
    candidates: 0,
    played: 0,
    synthetic: 0,
    byMate: {
      '1': 0,
      '2': 0,
      '3': 0
    }
  };

  const output = fs.openSync(options.out, 'wx');

  try {
    const metadata = await engine.start();

    const maximum = metadata.options?.MultiPV?.max;

    if (maximum && options.multipv > maximum) {
      throw Error(
        `Engine only supports MultiPV ${maximum}`
      );
    }

    await engine.newGame();

    for (const game of games) {
      const stats = await scanGame(game, {
        rules,
        engine,
        options,

        onCandidate: async candidate => {
          fs.writeSync(
            output,
            JSON.stringify(candidate) + '\n'
          );

          totals.byMate[
            String(candidate.mateMoves)
          ]++;
        }
      });

      totals.games++;
      totals.plies += game.moves.length;

      for (const key of [
        'scans',
        'incomplete',
        'candidates',
        'played',
        'synthetic'
      ]) {
        totals[key] += stats[key];
      }

      console.log(
        `${totals.games}/${games.length} ` +
        `${game.id}: ` +
        `${stats.candidates} candidates, ` +
        `${stats.incomplete}/${stats.scans} ` +
        `incomplete searches`
      );
    }
  } finally {
    fs.closeSync(output);
    await engine.close();
  }

  console.log(JSON.stringify({
    mode: options.mode,
    multipv: options.multipv,
    nodes: options.nodes,
    ...totals
  }, null, 2));

  console.log('Candidates:', options.out);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.stack || error);
    process.exitCode = 1;
  });
}

module.exports = {
  readArgs,
  readGames,
  losingMate,
  winningMate,
  trustworthyLines,
  scanGame
};
