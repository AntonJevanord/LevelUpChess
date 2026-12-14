import { Chess } from 'chess.js';
import { VariantGame, initVariantRules } from './variant-game';
import puzzleData from './puzzle-tactics-data';
import puzzleFinishers from './puzzle-finishers';
import { validatePuzzleSetup } from './puzzle-setup';

const { validatePuzzlePack, derivePuzzlePieces, createPuzzleGame, playUci, uciOf, validatePlayedLine, goalLabel } = puzzleData;
const { tryMatingFinisher } = puzzleFinishers;

export async function puzzleGameFactory(fen, variant) {
  if (variant === 'chess') return new Chess(fen);
  await initVariantRules(variant);
  return new VariantGame(fen, variant);
}

function depth(node) { return node ? 1 + Math.max(0, ...node.replies.map(reply => reply.next ? depth(reply.next) : 0)) : 0; }

/** A puzzle has its own game. Keeping the live game outside this session lets
 * the application leave puzzles without replacing or saving over that game. */
export async function createPuzzleSession(pack, puzzleId, { createGame = puzzleGameFactory } = {}) {
  validatePuzzleSetup(validatePuzzlePack(pack));
  const puzzle = pack.puzzles.find(row => row.id === puzzleId);
  if (!puzzle) throw new Error('That puzzle is not in this library.');
  // Validate the response selection before allocating a game, so a malformed
  // new-policy puzzle cannot replace the application's existing session.
  const displayLine = validatePlayedLine(puzzle);
  const derived = await derivePuzzlePieces(puzzle, { createGame });
  for (const key of ['present', 'moved', 'involved', 'stationary']) {
    if (JSON.stringify([...derived[key]].sort()) !== JSON.stringify([...puzzle.pieces[key]].sort())) throw new Error('This puzzle has inconsistent piece participation tags.');
  }
  function beforeSetup(root) {
    if (!puzzle.setupMove) return root;
    const move = root.undo();
    if (!move || uciOf(move) !== puzzle.setupMove) {
      root.dispose?.();
      throw new Error('Puzzle pack: setup move does not match the replayed history.');
    }
    return root;
  }
  let game = beforeSetup(await createPuzzleGame(puzzle, createGame)), node = puzzle.solution;
  let status = puzzle.setupMove ? 'intro' : 'playing', solverMovesPlayed = 0, shownHint = '', played = [], playedPlies = 0, disposed = false, revision = 0, retrying = false;
  const ensure = () => { if (disposed) throw new Error('The puzzle session is closed.'); };
  const state = () => ({ id: puzzle.id, title: puzzle.title, variant: puzzle.variant,
    solverColor: puzzle.solverColor, goal: { ...puzzle.goal }, goalLabel: goalLabel(puzzle), status,
    solverMovesPlayed, solverMovesTotal: puzzle.goal.moves, hint: shownHint,
    setupPending: status === 'intro',
    solution: [...played], pieces: puzzle.pieces, provenance: puzzle.provenance,
    canMove: !disposed && !retrying && status === 'playing' && game.turn() === puzzle.solverColor });
  function advance() {
    if (displayLine && displayLine[playedPlies] !== node.move) throw new Error('The puzzle no longer matches its displayed line.');
    const moves = [], solver = playUci(game, node.move);
    moves.push(solver); played.push(solver.san); playedPlies++; solverMovesPlayed++; shownHint = '';
    if (puzzle.goal.type === 'rescue') { status = 'solved'; return moves; }
    if (game.isCheckmate()) { status = 'solved'; return moves; }
    // A displayed-line proof guarantees unique solver moves only on its
    // selected response path. Legacy packs keep the longest defense and stable
    // UCI tie breaking. Every branch still passed the full mating-tree replay.
    const reply = displayLine ? node.replies.find(row => row.move === displayLine[playedPlies])
      : [...node.replies].sort((a, b) => depth(b.next) - depth(a.next) || a.move.localeCompare(b.move))[0];
    if (!reply) throw new Error('The puzzle has no matching displayed defense.');
    const defense = playUci(game, reply.move); moves.push(defense); played.push(defense.san); playedPlies++; node = reply.next;
    if (reply.leaf) status = 'solved';
    return moves;
  }
  const session = {
    get game() { ensure(); return game; },
    get puzzle() { return puzzle; },
    state,
    playSetupMove() {
      ensure();
      if (retrying || status !== 'intro') throw new Error('The setup move is not pending.');
      const move = playUci(game, puzzle.setupMove);
      if (!move || game.fen() !== puzzle.fen || game.turn() !== puzzle.solverColor) {
        throw new Error('Puzzle pack: setup move does not reach the puzzle position.');
      }
      status = 'playing';
      return { move, state: state() };
    },
    tryMove(request) {
      ensure();
      if (retrying || status !== 'playing' || game.turn() !== puzzle.solverColor) return { accepted: false, reason: retrying ? 'The puzzle is restarting.' : status === 'intro' ? 'Watch the opponent move first.' : 'This puzzle is finished.', moves: [], state: state() };
      const legal = game.moves({ verbose: true }).find(row => typeof request === 'string'
        ? uciOf(row) === request || row.san === request
        : (request?.drop ? row.drop === request.drop.toLowerCase() : row.from === request?.from)
          && row.to === request?.to && row.promotion === request?.promotion);
      if (!legal) return { accepted: false, reason: 'That move is not legal.', moves: [], state: state() };
      if (uciOf(legal) !== node.move) {
        const finish = tryMatingFinisher({ game, node, goal: puzzle.goal, solverColor: puzzle.solverColor,
          uci: uciOf(legal), play: playUci });
        if (!finish) return { accepted: false, reason: puzzle.goal.type === 'mate' ? 'Try another move in the mating line.'
          : puzzle.goal.type === 'rescue' ? 'Try another move that prevents the immediate capture.' : 'Try another move that wins the required material.', moves: [], state: state() };
        played.push(finish.san); playedPlies++; solverMovesPlayed++; shownHint = ''; status = 'solved';
        return { accepted: true, moves: [finish], state: state() };
      }
      const moves = advance();
      return { accepted: true, moves, state: state() };
    },
    async retry() {
      ensure(); const operation = ++revision; retrying = true;
      try {
        const replacement = beforeSetup(await createPuzzleGame(puzzle, createGame));
        if (disposed || operation !== revision) { replacement.dispose?.(); throw new Error('The puzzle restart was cancelled.'); }
        game.dispose?.(); game = replacement; node = puzzle.solution;
        status = puzzle.setupMove ? 'intro' : 'playing'; solverMovesPlayed = 0; shownHint = ''; played = []; playedPlies = 0;
      } finally { if (operation === revision) retrying = false; }
      return state();
    },
    hint() {
      ensure();
      if (status === 'playing') {
        const move = game.moves({ verbose: true }).find(row => uciOf(row) === node.move);
        shownHint = `Try ${move.san}.`;
      }
      return state();
    },
    reveal() {
      ensure(); const moves = [];
      if (status === 'playing') {
        while (status === 'playing') moves.push(...advance());
        status = 'revealed'; shownHint = 'Solution shown. Retry to solve it yourself.';
      }
      return { moves, state: state() };
    },
    dispose() { if (!disposed) { revision++; game.dispose?.(); disposed = true; } },
  };
  return session;
}
