#!/usr/bin/env node
'use strict';

// Read one saved game with its own captured variant rules. No engine starts,
// no positions are sampled, and nothing is written to the source directory.
//
// node scripts/examples/replay-puzzle-game.js puzzle-results/pegasus-source
// node scripts/examples/replay-puzzle-game.js puzzle-results/pegasus-source GAME_ID
const { isDeepStrictEqual } = require('node:util');
const { loadPuzzleSources } = require('../puzzles/sources');
const { planMiningGames } = require('../puzzles/mining-sources');

function inspectPosition({ board, ply, nextMove, nextSan, terminal, createProbe }, log = console.log) {
  log(`Ply ${ply}: ${board.fen()}${nextMove ? ` | next ${nextSan} (${nextMove})` : ` | ${terminal.result} ${terminal.reason}`}`);
  // Put experimental nomination logic here. The board is at the position
  // BEFORE nextMove. Available methods include fen(), turn(), moves(),
  // san(uci) and outcome(). This captured replay facade is forward-only.
  // Use createProbe() from the callback argument for hypothetical moves;
  // it replays the full history into a separate board. Dispose that probe.
  // const probe = createProbe();
  // try { /* inspect probe.moves(), then probe.push(yourMove) */ }
  // finally { probe.dispose(); }
}

async function replayGame(game, onPosition = inspectPosition) {
  const { context, record } = game;
  if (record.status !== 'completed' || !Array.isArray(record.moves) || !Array.isArray(record.openingMoves)
    || !isDeepStrictEqual(record.moves.slice(0, record.openingMoves.length), record.openingMoves)) {
    throw new Error('Select a completed game with its unchanged opening prefix.');
  }
  const rules = await context.rulesFactory({ profile: context.profile });
  const board = rules.createBoard(record.startFen);
  try {
    // Ply 0 is the starting board; the last iteration is the terminal board.
    // Starting from startFen preserves rights, clocks and repetition history.
    for (let ply = 0; ply <= record.moves.length; ply++) {
      const terminal = board.outcome(), fen = board.fen(), nextMove = record.moves[ply] || null;
      if (ply === record.moves.length) {
        if (fen !== record.finalFen || !terminal || terminal.result !== record.result || terminal.reason !== record.reason) {
          throw new Error(`Game ${record.id} does not reach its recorded final position and outcome.`);
        }
      } else if (terminal || !board.moves().includes(nextMove)) {
        throw new Error(`Game ${record.id} has an illegal or post-terminal move at ply ${ply + 1}.`);
      }
      const nextSan = nextMove ? board.san(nextMove) : null;
      const createProbe = () => {
        const probe = rules.createBoard(record.startFen);
        try {
          for (const move of record.moves.slice(0, ply)) {
            if (probe.outcome() || !probe.push(move)) throw new Error('The probe history could not be replayed.');
          }
          if (probe.fen() !== fen) throw new Error('The probe does not match the inspected position.');
          return probe;
        } catch (error) { probe.dispose(); throw error; }
      };
      await onPosition({ board, rules, createProbe, profile: context.profile, record, ply, nextMove, nextSan, terminal,
        initialMoves: record.moves.slice(0, ply), afterForcedOpening: ply > record.openingMoves.length });
      if (board.fen() !== fen) throw new Error('Keep the replay board unchanged; use createProbe() for hypothetical moves.');
      if (nextMove && !board.push(nextMove)) throw new Error('The saved move could not be replayed.');
    }
    return { gameId: record.id, positions: record.moves.length + 1 };
  } finally { board.dispose(); }
}

async function main(args = process.argv.slice(2), { loadSources = loadPuzzleSources, log = console.log } = {}) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    log('node scripts/examples/replay-puzzle-game.js SOURCE_DIRECTORY [GAME_ID]\nRead-only replay of one completed game, including its initial and final board. Edit inspectPosition() to experiment with nomination rules.');
    return;
  }
  if (args.length < 1 || args.length > 2) throw new Error('Pass a source directory and optionally an exact game ID.');
  const source = loadSources(args[0]); source.verify();
  const games = planMiningGames([source], Number.MAX_SAFE_INTEGER);
  const game = args[1] ? games.find(item => item.record.id === args[1]) : games[0];
  if (!game) throw new Error('No matching completed game is available.');
  log(`Game ${game.record.id}; ${game.context.profile.variant}; ${game.context.profile.hash}`);
  const result = await replayGame(game, position => inspectPosition(position, log));
  source.verify(); return result;
}
if (require.main === module) main().catch(error => { console.error('Puzzle-game replay:', error.message); process.exitCode = 1; });
module.exports = { inspectPosition, replayGame, main };
