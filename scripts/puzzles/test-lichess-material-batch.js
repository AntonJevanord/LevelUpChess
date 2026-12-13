
'use strict';

/**
 * Standard-chess material benchmark for the Lichess 600-puzzle dataset.
 * Put this file in scripts/puzzles/ alongside the existing modules.
 *
 * Reuses the local practical-material-verifier.js (including your
 * low-gap immediate-capture extension) and the working StockfishUci
 * implementation exported by test-lichess-mate-batch.js.
 */
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {Chess} = require('chess.js');
const {StockfishUci} = require('./test-lichess-mate-batch');
const {resolveEngine} = require('../generate-puzzles');
const {verifyPracticalMaterial} = require('./practical-material-verifier');

const sha = data => createHash('sha256').update(data).digest('hex');
const WIN = new Set(['engine-supported', 'capture-supported']);
const DEFAULTS = {
  nodes: 250000, depth: 14, gap: 200, gain: 200,
  moves: 3, captures: 2, captureNodes: 3000
};

function readArgs(argv) {
  const o = {
    input: path.resolve('puzzle-results/lichess-600/lichess-600.json'),
    out: null, engine: null, limit: Infinity, ...DEFAULTS
  };
  const nums = new Set(Object.keys(DEFAULTS).concat(['limit']));
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!['--input', '--out', '--engine', ...[...nums].map(k => `--${k}`)].includes(flag) || i + 1 >= argv.length) {
      throw Error(`Unknown or incomplete argument: ${flag}`);
    }
    const value = argv[++i];
    const name = flag.slice(2);
    o[name] = nums.has(name) ? Number(value) : value;
  }
  o.input = path.resolve(o.input);
  o.out = path.resolve(o.out || path.join(path.dirname(o.input), 'material-follow-results.jsonl'));
  for (const name of nums) {
    if (o[name] !== Infinity && (!Number.isSafeInteger(o[name]) || o[name] < (name === 'gap' || name === 'captures' ? 0 : 1))) {
      throw Error(`Invalid --${name}`);
    }
  }
  if (o.moves > 10 || o.captures > 10) throw Error('Excessive search bound');
  return o;
}

function makeRules() {
  return {
    createBoard(fen) {
      const chess = new Chess(fen);
      return {
        fen: () => chess.fen(),
        turn: () => chess.turn(),
        moves: () => chess.moves({verbose: true}).map(m => m.from + m.to + (m.promotion || '')),
        san(uci) {
          return chess.moves({verbose: true}).find(
            m => m.from + m.to + (m.promotion || '') === uci
          )?.san || '';
        },
        push(uci) {
          try {
            return !!chess.move({from: uci.slice(0,2), to: uci.slice(2,4),
              ...(uci.length > 4 ? {promotion: uci[4]} : {})});
          } catch { return false; }
        },
        isCheck: () => chess.isCheck(),
        outcome: () => chess.isGameOver() ? (chess.isCheckmate() ? 'checkmate' : 'draw') : null,
        dispose() {}
      };
    }
  };
}

const PIECE_VALUES = {p:100, n:300, b:300, r:500, q:900, k:0};
function materialBalance(fen, solverColor) {
  const board = fen.split(/\s+/)[0];
  let whiteMinusBlack = 0;
  for (const ch of board) {
    if (ch === '/' || /^[1-8]$/.test(ch)) continue;
    const value = PIECE_VALUES[ch.toLowerCase()];
    if (value === undefined) throw Error('Unsupported standard-chess piece: ' + ch);
    whiteMinusBlack += ch === ch.toUpperCase() ? value : -value;
  }
  return solverColor === 'w' ? whiteMinusBlack : -whiteMinusBlack;
}

function summarize(rows, puzzleCount) {
  const groups = {};
  for (const row of rows) {
    const g = groups[row.category] ||= {
      completed: 0, counts: {}, supported: 0,
      expectedMoveCountMatches: 0, rootMoveMatches: 0,
      sameFullLine: 0, sameSolverLine: 0,
      gainTargetReached: 0, averageEngineSearches: 0, averageElapsedMs: 0
    };
    g.completed++;
    g.counts[row.status] = (g.counts[row.status] || 0) + 1;
    if (WIN.has(row.status)) {
      g.supported++;
      if (row.result.solverMoves === row.expectedSolverMoves) g.expectedMoveCountMatches++;
      if (row.sameRootMove) g.rootMoveMatches++;
      if (row.sameFullLine) g.sameFullLine++;
      if (row.sameSolverLine) g.sameSolverLine++;
      if (row.result.gain >= row.expectedMinimumGain) g.gainTargetReached++;
    }
    g.averageEngineSearches += row.result?.totals?.engineSearches || 0;
    g.averageElapsedMs += row.elapsedMs;
  }
  for (const g of Object.values(groups)) {
    g.averageEngineSearches = +(g.averageEngineSearches / g.completed).toFixed(2);
    g.averageElapsedMs = Math.round(g.averageElapsedMs / g.completed);
  }
  return {totalMaterialPuzzles: puzzleCount, completed: rows.length, remaining: puzzleCount - rows.length, categories: groups};
}

async function main() {
  const a = readArgs(process.argv.slice(2));
  const bytes = fs.readFileSync(a.input);
  const data = JSON.parse(bytes.toString('utf8'));
  if (data.format !== 'levelup-lichess-benchmark-001' || !Array.isArray(data.puzzles)) {
    throw Error('Unexpected Lichess benchmark JSON format');
  }
  const puzzles = data.puzzles.filter(p => /^material_[123]$/.test(p.category));
  const settings = {
    searchNodes: a.nodes, searchDepth: a.depth,
    minGapCp: a.gap, minimumGain: a.gain,
    maxSolverMoves: a.moves, capturePlies: a.captures,
    captureNodeLimit: a.captureNodes
  };
  const runKey = sha(JSON.stringify({
    version: 'lichess-material-follow-v1', source: sha(bytes), settings,
    engine: a.engine || 'default',
    verifier: sha(fs.readFileSync(require.resolve('./practical-material-verifier'))),
    runner: sha(fs.readFileSync(__filename))
  }));
  fs.mkdirSync(path.dirname(a.out), {recursive: true});
  const completed = new Map();
  if (fs.existsSync(a.out)) {
    for (const line of fs.readFileSync(a.out,'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      if (row.runKey !== runKey) throw Error('Previous output uses other settings/code; choose another --out.');
      completed.set(row.id, row);
    }
  }
  const engine = new StockfishUci(resolveEngine(a.engine));
  const rules = makeRules();
  let interrupted = false;
  process.on('SIGINT', () => {
    interrupted = true;
    try { engine.send('stop'); } catch {}
  });
  try {
    await engine.start();
    console.log(`Material puzzles: ${puzzles.length}; already completed: ${completed.size}`);
    let used = 0;
    for (let i = 0; i < puzzles.length && !interrupted; i++) {
      const p = puzzles[i];
      if (completed.has(p.id)) continue;
      if (used >= a.limit) break;
      used++;
      const start = Date.now();
      let result = null, error = null;
      try {
        engine.send('ucinewgame');
        await engine.ready();
        result = await verifyPracticalMaterial({
          rules, fen: p.fen, solverColor: p.solverColor,
          analyze: q => engine.analyze(q), materialBalance, ...settings
        });
      } catch (e) { error = String(e?.stack || e); }
      if (interrupted) break;
      const line = result?.line || [];
      const expected = p.solution || [];
      const sameFullLine = WIN.has(result?.status) && line.length === expected.length &&
        line.every((m,i) => m === expected[i]);
      const chosenSolver = line.filter((_,i) => i%2 === 0);
      const expectedSolver = expected.filter((_,i) => i%2 === 0);
      const sameSolverLine = WIN.has(result?.status) &&
        chosenSolver.length === expectedSolver.length &&
        chosenSolver.every((m,i) => m === expectedSolver[i]);
      const row = {
        runKey, id:p.id, category:p.category, rating:p.rating,
        fen:p.fen, expectedSolverMoves:p.solverMoves,
        expectedMinimumGain:a.gain, expectedLichessGain:p.materialGainCpAlongSolution,
        expectedSolution:expected,
        status:result?.status || 'error', result, error,
        sameRootMove: WIN.has(result?.status) && line[0] === expected[0],
        sameFullLine, sameSolverLine,
        elapsedMs:Date.now()-start
      };
      fs.appendFileSync(a.out, JSON.stringify(row)+'\n');
      completed.set(p.id,row);
      console.log(`${i+1}/${puzzles.length} ${p.category.padEnd(12)} ${row.status.padEnd(18)} `+
        `gain=${result?.gain ?? '-'} line=${line.join(' ') || '-'} `+
        `rootMatch=${row.sameRootMove ? 'yes':'no'} ${p.id}`);
    }
  } finally { engine.close(); }
  const summary = {
    format:'levelup-lichess-material-benchmark-v1', runKey,
    input:a.input, output:a.out, settings,
    ...summarize([...completed.values()], puzzles.length)
  };
  const file = a.out.replace(/\.jsonl$/i, '') + '-summary.json';
  fs.writeFileSync(file,JSON.stringify(summary,null,2)+'\n');
  console.log('\nSummary:',file,'\nResults:',a.out);
  console.log(JSON.stringify(summary.categories,null,2));
}

if (require.main === module) main().catch(e => {
  console.error(e?.stack || e);
  process.exitCode = 1;
});
module.exports = {readArgs,makeRules,materialBalance,summarize};
