
'use strict';

const assert = require('node:assert/strict');

const {
  verifyPracticalMaterial,
  normalizedLines
} = require('./practical-material-verifier');

function fixture({
  weakGap = false,
  recaptureGain = 300,
  alternativeDefense = false
} = {}) {
  const graph = {
    root: {
      turn: 'w',
      balance: 0,
      moves: [
        ['a1a2', 'first'],
        ['a1a3', 'other']
      ]
    },
    first: {
      turn: 'b',
      balance: 0,
      moves: [['h8h7', 'afterDefense']]
    },
    afterDefense: {
      turn: 'w',
      balance: 0,
      moves: [
        ['a2a4', 'won'],
        ['a2a5', 'miss']
      ]
    },
    won: {
      turn: 'b',
      balance: 800,
      moves: [
        ['f2e3', 'recaptured', 'x'],
        ...(alternativeDefense
          ? [['f2f1', 'otherCapture', 'x']]
          : [])
      ]
    },
    recaptured: {
      turn: 'w',
      balance: recaptureGain,
      moves: []
    },
    otherCapture: {
      turn: 'w',
      balance: 0,
      moves: []
    },
    other: {
      turn: 'b',
      balance: 0,
      moves: []
    },
    miss: {
      turn: 'b',
      balance: 0,
      moves: []
    }
  };

  const rules = {
    createBoard(name) {
      let id = name;

      return {
        fen: () => id,
        turn: () => graph[id].turn,
        outcome: () => null,
        isCheck: () => false,
        moves: () => graph[id].moves.map(([uci]) => uci),

        san: uci =>
          graph[id].moves.find(([m]) => m === uci)?.[2] || uci,

        push(uci) {
          const e = graph[id].moves.find(([m]) => m === uci);

          if (!e) return false;

          id = e[1];
          return true;
        },

        dispose() {}
      };
    }
  };

  const search = {
    root: [
      {
        multipv: 1,
        depth: 12,
        score: {
          type: 'cp',
          value: weakGap ? 120 : 300
        },
        pv: ['a1a2', 'h8h7']
      },
      {
        multipv: 2,
        depth: 12,
        score: {type: 'cp', value: 0},
        pv: ['a1a3']
      }
    ],
    afterDefense: [
      {
        multipv: 1,
        depth: 12,
        score: {type: 'cp', value: 400},
        pv: ['a2a4', 'f2e3']
      },
      {
        multipv: 2,
        depth: 12,
        score: {type: 'cp', value: 100},
        pv: ['a2a5']
      }
    ]
  };

  let queries = 0;

  const analyze = async ({fen, multipv}) => {
    queries++;

    return {
      complete: true,
      lines: (search[fen] || []).slice(0, multipv)
    };
  };

  return {
    rules,
    analyze,
    materialBalance: fen => graph[fen].balance,
    count: () => queries
  };
}

async function main() {
  assert.equal(
    normalizedLines({
      complete: true,
      lines: [
        {
          multipv: 1,
          score: {type: 'cp', value: 6},
          pv: ['x']
        },
        {
          multipv: 2,
          score: {type: 'cp', value: 4},
          pv: ['y']
        }
      ]
    }, 2).length,
    2
  );

  const ok = fixture();

  const result = await verifyPracticalMaterial({
    ...ok,
    fen: 'root',
    solverColor: 'w',
    minGapCp: 200,
    maxSolverMoves: 2,
    capturePlies: 2
  });

  assert.equal(result.status, 'engine-supported');
  assert.equal(result.gain, 300);

  assert.deepEqual(
    result.line,
    ['a1a2', 'h8h7', 'a2a4']
  );

  // MultiPV=2 twice; defender move borrowed from PV.
  assert.equal(ok.count(), 2);

  const gap = await verifyPracticalMaterial({
    ...fixture({weakGap: true}),
    fen: 'root',
    minGapCp: 200,
    maxSolverMoves: 2
  });

  assert.equal(gap.status, 'rejected');

  const recapture = await verifyPracticalMaterial({
    ...fixture({recaptureGain: 100}),
    fen: 'root',
    minGapCp: 200,
    maxSolverMoves: 2
  });

  assert.equal(recapture.status, 'unverified');

  const second = await verifyPracticalMaterial({
    ...fixture({alternativeDefense: true}),
    fen: 'root',
    minGapCp: 200,
    maxSolverMoves: 2
  });

  assert.equal(second.status, 'unverified');

  console.log(
    'All practical material verifier mock tests passed.'
  );
}

main().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
