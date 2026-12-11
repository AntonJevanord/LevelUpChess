#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const {
  verifyPracticalMaterial
} = require('./practical-material-verifier');

const {
  resolveEngine
} = require('../generate-puzzles');

const VARIANT = 'levelup-pegasus-test';

const CONFIG =
  `[${VARIANT}:chess]\n` +
  'customPiece1 = f:NAD\n';

const EXAMPLE =
  'r2q1r2/7k/3p1p1f/p1p1p2p/' +
  'RpP1P1P1/1P1PQF2/1P3PPK/R7 b - - 0 1';

function options(argv) {
  const result = {
    fen: EXAMPLE,
    nodes: 250000,
    depth: 14,
    gap: 200,
    gain: 200,
    moves: 2,
    captures: 2,
    captureNodes: 3000
  };

  const names = {
    '--fen': 'fen',
    '--engine': 'engine',
    '--nodes': 'nodes',
    '--depth': 'depth',
    '--gap': 'gap',
    '--gain': 'gain',
    '--moves': 'moves',
    '--captures': 'captures',
    '--capture-nodes': 'captureNodes'
  };

  for (let i = 0; i < argv.length; i++) {
    const key = names[argv[i]];

    if (!key || i + 1 >= argv.length) {
      throw new Error(
        `Unknown or incomplete option: ${argv[i]}`
      );
    }

    result[key] = argv[++i];
  }

  const numeric = [
    'nodes', 'depth', 'gap', 'gain',
    'moves', 'captures', 'captureNodes'
  ];

  for (const key of numeric) {
    result[key] = Number(result[key]);

    if (
      !Number.isSafeInteger(result[key]) ||
      result[key] < 0
    ) {
      throw new Error(`Invalid setting: ${key}`);
    }
  }

  if (
    !result.nodes ||
    !result.depth ||
    !result.moves ||
    !result.gain ||
    !result.captureNodes
  ) {
    throw new Error(
      'Nodes, depth, moves, gain and capture nodes ' +
      'must be positive.'
    );
  }

  if (result.moves > 5 || result.captures > 8) {
    throw new Error('Search bounds are too large.');
  }

  if (result.fen.trim().split(/\s+/).length !== 6) {
    throw new Error('Supply a full six-field FEN.');
  }

  return result;
}

async function loadFfish(config) {
  const entry = require.resolve('ffish-es6');

  const source = fs.readFileSync(entry).toString('base64');

  const { default: Module } = await import(
    'data:text/javascript;base64,' + source
  );

  const ffish = await Module({
    wasmBinary: fs.readFileSync(
      path.join(path.dirname(entry), 'ffish.wasm')
    )
  });

  ffish.loadVariantConfig(config);

  if (!ffish.variants().split(' ').includes(VARIANT)) {
    throw new Error('Pegasus variant was not loaded.');
  }

  return ffish;
}

function rulesFor(ffish) {
  return {
    createBoard(fen) {
      const b = new ffish.Board(VARIANT, fen, false);

      return {
        fen: () => b.fen(),

        turn: () => b.turn() ? 'w' : 'b',

        moves: () =>
          b.legalMoves().split(' ').filter(Boolean),

        push: move => b.push(move),

        san: move => b.sanMove(move),

        isCheck: () => b.isCheck(),

        outcome: () => {
          if (b.numberLegalMoves() === 0) {
            return b.isCheck()
              ? 'checkmate'
              : 'stalemate';
          }

          if (b.halfmoveClock() >= 100) {
            return 'fifty-move';
          }

          return null;
        },

        dispose: () => b.delete()
      };
    }
  };
}

// Pawn=1, Knight=3, Bishop=3, Rook=5,
// Queen=9, Pegasus=6. Values use 100 units/point.
function materialBalance(fen, side) {
  const values = {
    p: 100,
    n: 300,
    b: 300,
    r: 500,
    q: 900,
    k: 0,
    f: 600
  };

  const placement = fen
    .trim()
    .split(/\s+/)[0]
    .replace(/\[[^\]]*\]/g, '');

  let sum = 0;

  for (const char of placement) {
    if (/[1-8/]/.test(char)) continue;

    const value = values[char.toLowerCase()];

    if (value === undefined) {
      throw new Error(
        'Unsupported Pegasus-test piece: ' + char
      );
    }

    const white = char === char.toUpperCase();

    sum += (white ? 1 : -1) * value;
  }

  return side === 'w' ? sum : -sum;
}

class UciSearch {
  constructor(binary) {
    this.child = spawn(binary, [], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    this.pending = [];
    this.buffer = '';
    this.onInfo = null;
    this.stderr = '';

    this.child.stderr.setEncoding('utf8');

    this.child.stderr.on('data', s => {
      this.stderr = (this.stderr + s).slice(-4000);
    });

    this.child.stdout.setEncoding('utf8');

    this.child.stdout.on('data', text => {
      this.buffer += text;

      let cut;

      while ((cut = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, cut).trim();

        this.buffer = this.buffer.slice(cut + 1);

        this.onInfo?.(line);

        for (const w of [...this.pending]) {
          if (w.test(line)) {
            this.pending.splice(
              this.pending.indexOf(w), 1
            );

            clearTimeout(w.timer);
            w.resolve(line);
          }
        }
      }
    });

    this.child.on(
      'error',
      e => this.rejectAll(e)
    );

    this.child.on('exit', code => {
      this.rejectAll(
        new Error(
          `Engine exited (${code}). ${this.stderr}`
        )
      );
    });
  }

  rejectAll(error) {
    for (const w of this.pending.splice(0)) {
      clearTimeout(w.timer);
      w.reject(error);
    }
  }

  send(s) {
    this.child.stdin.write(s + '\n');
  }

  wait(test, ms = 90000) {
    return new Promise((resolve, reject) => {
      const w = {
        test,
        resolve,
        reject,
        timer: null
      };

      w.timer = setTimeout(() => {
        this.pending = this.pending.filter(
          x => x !== w
        );

        reject(
          new Error(
            'Engine response timed out. ' +
            this.stderr
          )
        );
      }, ms);

      this.pending.push(w);
    });
  }

  async ready() {
    const p = this.wait(
      line => line === 'readyok'
    );

    this.send('isready');
    await p;
  }

  async start(ini) {
    const p = this.wait(
      line => line === 'uciok'
    );

    this.send('uci');
    await p;

    this.send(
      'setoption name VariantPath value ' + ini
    );

    this.send(
      'setoption name UCI_Variant value ' +
      VARIANT
    );

    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 32');

    this.send(
      'setoption name UCI_LimitStrength value false'
    );

    await this.ready();
  }

  async analyze({ fen, multipv, nodes, depth }) {
    this.send(
      'setoption name MultiPV value ' + multipv
    );

    await this.ready();

    const atDepth = new Map();

    this.onInfo = line => {
      if (
        !line.startsWith('info ') ||
        !line.includes(' pv ')
      ) return;

      const d = /\bdepth (\d+)/.exec(line);
      const m = /\bmultipv (\d+)/.exec(line);

      const s =
        /\bscore (cp|mate) (-?\d+)(?:\s+(lowerbound|upperbound))?/
          .exec(line);

      const p = /\bpv (.*)$/.exec(line);

      if (!d || !s || !p) return;

      const pv = p[1].trim().split(/\s+/);

      const searchDepth = Number(d[1]);
      const rank = Number(m?.[1] || 1);

      if (!atDepth.has(searchDepth)) {
        atDepth.set(searchDepth, new Map());
      }

      atDepth.get(searchDepth).set(rank, {
        multipv: rank,
        depth: searchDepth,
        score: {
          type: s[1],
          value: Number(s[2]),
          bound: Boolean(s[3])
        },
        pv
      });
    };

    try {
      const done = this.wait(
        line => /^bestmove\b/.test(line),
        180000
      );

      this.send('position fen ' + fen);

      this.send(
        `go depth ${depth} nodes ${nodes}`
      );

      await done;
    } finally {
      this.onInfo = null;
    }

    // Select the deepest completed MultiPV pair.
    const completeDepths = [...atDepth.entries()]
      .filter(([, set]) =>
        Array.from(
          { length: multipv },
          (_, i) => set.get(i + 1)
        ).every(Boolean)
      );

    completeDepths.sort(
      (a, b) => b[0] - a[0]
    );

    const final = completeDepths[0];

    return {
      complete: Boolean(final),

      lines: final
        ? Array.from(
            { length: multipv },
            (_, i) => final[1].get(i + 1)
          )
        : []
    };
  }

  close() {
    try {
      this.send('quit');
    } catch {}

    this.child.kill();
  }
}

async function main() {
  const arg = options(process.argv.slice(2));

  const folder = fs.mkdtempSync(
    path.join(os.tmpdir(), 'levelup-pegasus-')
  );

  const ini = path.join(folder, 'pegasus.ini');

  fs.writeFileSync(ini, CONFIG);

  let engine;

  try {
    const ffish = await loadFfish(CONFIG);
    const rules = rulesFor(ffish);

    const testBoard = rules.createBoard(arg.fen);

    try {
      console.log(
        'Variant:', VARIANT,
        '| Pegasus F/f = 6 material points'
      );

      console.log('FEN:', testBoard.fen());

      console.log(
        'Side to move:', testBoard.turn(),
        '| Legal moves:', testBoard.moves().length
      );
    } finally {
      testBoard.dispose();
    }

    const binary = resolveEngine(arg.engine);

    engine = new UciSearch(binary);

    await engine.start(ini);

    const result = await verifyPracticalMaterial({
      rules,
      fen: arg.fen,
      solverColor: arg.fen.split(' ')[1],

      materialBalance,

      analyze: input => engine.analyze(input),

      maxSolverMoves: arg.moves,
      searchNodes: arg.nodes,
      searchDepth: arg.depth,

      minGapCp: arg.gap,
      minimumGain: arg.gain,

      capturePlies: arg.captures,
      captureNodeLimit: arg.captureNodes
    });

    console.log(
      JSON.stringify(result, null, 2)
    );
  } finally {
    engine?.close();

    fs.rmSync(folder, {
      recursive: true,
      force: true
    });
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(
      'Pegasus test failed:',
      err.stack || err.message
    );

    process.exitCode = 1;
  });
}

module.exports = {
  CONFIG,
  VARIANT,
  loadFfish,
  rulesFor,
  materialBalance,
  UciSearch
};