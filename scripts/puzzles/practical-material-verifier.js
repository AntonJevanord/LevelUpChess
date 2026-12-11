
'use strict';

/**
 * Practical material-puzzle screening (not an exhaustive forcing proof).
 *
 * Adapter contract:
 *   analyze({fen, multipv, nodes, depth, signal}) ->
 *     {complete: true, lines: [
 *       {multipv: 1, depth: 13,
 *        score: {type:'cp', value:225}, pv:['h6g4','h2g1',...]},
 *       {multipv: 2, depth: 13,
 *        score: {type:'cp', value:-38}, pv:['h6f4',...]}
 *     ]}
 *
 * All centipawn scores must be relative to the SIDE TO MOVE at the
 * requested FEN (the convention used by Fairy-Stockfish UCI info scores).
 * The caller supplies the existing project's rules.createBoard() facade and
 * puzzle-data.materialBalance(). The code intentionally does NOT import them,
 * so an old verifier and its reproducible records need not be changed.
 */

const DEFAULTS = Object.freeze({
  maxSolverMoves: 3,
  minGapCp: 200,
  minimumGain: 200,
  searchNodes: 250000,
  searchDepth: 14,
  capturePlies: 2,
  captureNodeLimit: 2000,
  defenderMode: 'pv', // 'pv' or 'research'
});

function normalizedLines(search, requested) {
  if (!search?.complete || !Array.isArray(search.lines)) return null;

  const lines = [...search.lines].sort(
    (a, b) => (a.multipv ?? 1) - (b.multipv ?? 1)
  );

  if (lines.length < requested) return null;

  const selected = lines.slice(0, requested);

  if (selected.some((l, i) =>
    (l.multipv ?? i + 1) !== i + 1 ||
    l.score?.type !== 'cp' ||
    !Number.isFinite(l.score.value) ||
    l.score.bound ||
    l.bound ||
    !Array.isArray(l.pv) ||
    !l.pv[0]
  )) return null;

  // Comparing a shallow first line with a deeper second line
  // is misleading.
  if (selected.some(l =>
    (Number.isInteger(l.depth) && l.depth < 1) ||
    (Number.isInteger(l.depth) &&
      Number.isInteger(selected[0].depth) &&
      l.depth !== selected[0].depth)
  )) return null;

  if (requested === 2 &&
      selected[0].pv[0] === selected[1].pv[0]) return null;

  return selected;
}

async function verifyPracticalMaterial({
  rules,
  profile,
  fen,
  solverColor,
  analyze,
  materialBalance,
  signal,
  ...options
} = {}) {
  const settings = {...DEFAULTS, ...options};

  if (
    !rules?.createBoard ||
    !fen ||
    typeof analyze !== 'function' ||
    typeof materialBalance !== 'function' ||
    !Number.isInteger(settings.maxSolverMoves) ||
    settings.maxSolverMoves < 1 ||
    !Number.isInteger(settings.searchNodes) ||
    settings.searchNodes < 1 ||
    !Number.isInteger(settings.searchDepth) ||
    settings.searchDepth < 1 ||
    !Number.isInteger(settings.capturePlies) ||
    settings.capturePlies < 0 ||
    !Number.isInteger(settings.captureNodeLimit) ||
    settings.captureNodeLimit < 1 ||
    !['pv', 'research'].includes(settings.defenderMode) ||
    !Number.isFinite(settings.minGapCp) ||
    settings.minGapCp < 0 ||
    !Number.isFinite(settings.minimumGain) ||
    settings.minimumGain < 1
  ) {
    throw new Error(
      'Invalid practical material verifier settings or adapters.'
    );
  }

  if (signal?.aborted) throw new Error('Analysis aborted.');

  const root = rules.createBoard(fen);

  try {
    solverColor ??= root.turn();

    if (
      !['w', 'b'].includes(solverColor) ||
      root.turn() !== solverColor ||
      root.outcome()
    ) {
      throw new Error(
        'Root must be a nonterminal position with the solver to move.'
      );
    }

    const baseline = materialBalance(root.fen(), solverColor, profile);

    const materialGain = board =>
      materialBalance(board.fen(), solverColor, profile) - baseline;

    const trace = [];
    const totals = {
      engineSearches: 0,
      captureVisits: 0,
      boards: 1
    };

    function copyAndPlay(board, move) {
      const child = rules.createBoard(board.fen());
      totals.boards++;

      if (!child.moves().includes(move) || !child.push(move)) {
        child.dispose();
        throw new Error(
          `Engine suggested illegal move ${move} at ${board.fen()}`
        );
      }

      return child;
    }

    async function search(board, multipv) {
      if (signal?.aborted) throw new Error('Analysis aborted.');

      totals.engineSearches++;

      return normalizedLines(
        await analyze({
          fen: board.fen(),
          multipv,
          nodes: settings.searchNodes,
          depth: settings.searchDepth,
          signal
        }),
        multipv
      );
    }

    /**
     * Miniature capture-only minimax.
     *
     * This is a MATERIAL stability screen, NOT a full tactical proof
     * and NOT Stockfish's internal quiescence search.
     *
     * In-check positions enumerate ALL evasions; no fictitious stand-pat.
     * Outside check we allow standing pat and enumerate captures/promotions.
     *
     * A null return means the bounded audit could not settle the question.
     */
    function auditCaptureTree(board, remaining) {
      totals.captureVisits++;

      if (
        totals.captureVisits > settings.captureNodeLimit ||
        signal?.aborted
      ) return null;

      if (board.outcome()) return null;

      const current = materialGain(board);
      const checking = board.isCheck();

      if (checking && remaining === 0) return null;
      if (remaining === 0) return current;

      const legal = board.moves();

      const tactical = checking
        ? legal
        : legal.filter(m => {
            // SAN supplies capture/promotion semantics,
            // including fairy pieces.
            const s = board.san(m);
            return s.includes('x') || s.includes('=');
          });

      if (!tactical.length) return current;

      const solverTurn = board.turn() === solverColor;

      let best = checking
        ? (solverTurn ? -Infinity : Infinity)
        : current;

      for (const move of tactical) {
        const child = copyAndPlay(board, move);
        let value;

        try {
          value = auditCaptureTree(child, remaining - 1);
        } finally {
          child.dispose();
        }

        if (value === null) return null;

        best = solverTurn
          ? Math.max(best, value)
          : Math.min(best, value);
      }

      return Number.isFinite(best) ? best : null;
    }

    function findImmediateMaterialCapture(board, step, gapCp) {
    const candidates = [];

    // Find all legal captures and promotions.
    for (const move of board.moves()) {
        const san = board.san(move);

        if (!san.includes('x') && !san.includes('=')) {
        continue;
        }

        const child = copyAndPlay(board, move);

        try {
        const immediateGain = materialGain(child);

        // Ignore captures that don't reach our target.
        if (immediateGain >= settings.minimumGain) {
            candidates.push({
            move,
            immediateGain
            });
        }
        } finally {
        child.dispose();
        }
    }

    // Try the largest material gains first.
    candidates.sort(
        (a, b) => b.immediateGain - a.immediateGain
    );

    for (const candidate of candidates) {
        const child = copyAndPlay(board, candidate.move);

        try {
        // Reuse our existing capture minimax.
        const stableGain = auditCaptureTree(
            child,
            settings.capturePlies
        );

        if (
            stableGain !== null &&
            stableGain >= settings.minimumGain
        ) {
            const completedTrace = [
            ...trace,
            {
                role: 'solver',
                step,
                move: candidate.move,
                gapCp,
                captureCheck: true,
                fen: child.fen()
            },
            {
                role: 'audit',
                immediateGain: candidate.immediateGain,
                worstCaptureGain: stableGain
            }
            ];

            return {
            status: 'capture-supported',
            reason: 'low-gap-immediate-material-capture',
            solverMoves: step,
            gain: stableGain,
            firstMove: completedTrace.find(
                x => x.role === 'solver'
            ).move,
            line: completedTrace
                .filter(x => x.move)
                .map(x => x.move),
            trace: completedTrace,
            totals,
            settings,
            scope:
                'Material capture passed a bounded capture audit. ' +
                'The capture was not necessarily Stockfish’s top move, ' +
                'and alternative quiet defenses were not exhaustively proved.'
            };
        }
        } finally {
        child.dispose();
        }
    }

    return null;
    }

    let board = rules.createBoard(fen);
    totals.boards++;

    try {
      for (
        let step = 1;
        step <= settings.maxSolverMoves;
        step++
      ) {
        // Explicitly only MultiPV 2.
        const choices = await search(board, 2);

        if (!choices) {
          return {
            status: 'unverified',
            reason: 'incomplete-or-non-cp-multipv',
            trace,
            totals,
            settings
          };
        }

        const [first, second] = choices;
        const gapCp = first.score.value - second.score.value;

                
        if (gapCp < settings.minGapCp) {

            // Preserve the clear first-move requirement.
            // Allow multiple good continuations after that.
            if (step > 1) {
                const captureResult = findImmediateMaterialCapture(
                board,
                step,
                gapCp
                );

                if (captureResult) {
                return captureResult;
                }
            }

            return {
                status: 'rejected',
                reason: 'no-clear-move-or-material-capture',
                gapCp,
                step,
                trace,
                totals,
                settings
            };
        }


        const selected = first.pv[0];
        const afterAttack = copyAndPlay(board, selected);

        trace.push({
          role: 'solver',
          step,
          move: selected,
          gapCp,
          topCp: first.score.value,
          secondCp: second.score.value,
          fen: afterAttack.fen()
        });

        board.dispose();
        board = afterAttack;

        if (board.outcome()) {
          return {
            status: 'unverified',
            reason: 'terminal-not-material',
            trace,
            totals,
            settings
          };
        }

        /**
         * Check actual material, not centipawn evaluation.
         *
         * If enough material has ALREADY been won,
         * test immediate exchanges before making more solver moves.
         * This includes the defender's possible recapture.
         */
        if (materialGain(board) >= settings.minimumGain) {
          const lowerBound = auditCaptureTree(
            board,
            settings.capturePlies
          );

          trace.push({
            role: 'audit',
            immediateGain: materialGain(board),
            worstCaptureGain: lowerBound
          });

          if (
            lowerBound !== null &&
            lowerBound >= settings.minimumGain
          ) {
            return {
              status: 'engine-supported',
              reason: 'multipv-gap-and-bounded-capture-audit',
              solverMoves: step,
              gain: lowerBound,
              firstMove: trace[0].move,
              line: trace.filter(x => x.move).map(x => x.move),
              trace,
              totals,
              settings,
              scope:
                'Not an exhaustive proof against all quiet defenses ' +
                'or longer tactical replies.'
            };
          }
        }

        if (step === settings.maxSolverMoves) break;

        /**
         * Use the best PV's next move unless an extra
         * defender re-search was requested.
         *
         * It is a strong sampled defense,
         * not EVERY legal defense.
         */
        let reply = settings.defenderMode === 'pv'
          ? first.pv[1]
          : undefined;

        if (!reply || !board.moves().includes(reply)) {
          const defense = await search(board, 1);

          if (!defense) {
            return {
              status: 'unverified',
              reason: 'defender-search-incomplete',
              trace,
              totals,
              settings
            };
          }

          reply = defense[0].pv[0];
        }

        const afterDefense = copyAndPlay(board, reply);

        trace.push({
          role: 'defender',
          move: reply,
          fen: afterDefense.fen()
        });

        board.dispose();
        board = afterDefense;

        if (board.outcome()) {
          return {
            status: 'unverified',
            reason: 'terminal-after-defense',
            trace,
            totals,
            settings
          };
        }
      }

      return {
        status: 'unverified',
        reason: 'material-target-not-stably-met-within-bound',
        trace,
        totals,
        settings
      };
    } finally {
      board.dispose();
    }
  } finally {
    root.dispose();
  }
}

module.exports = {
  DEFAULTS,
  normalizedLines,
  verifyPracticalMaterial
};
