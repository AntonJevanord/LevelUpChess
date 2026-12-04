'use strict';

// Local practice observations, separate from engine evidence and puzzle rules.
const copy = value => JSON.parse(JSON.stringify(value));
const { POLICY, validatePlayedLine } = require('./puzzle-played-line');

function verificationDescriptor(puzzle) {
  const line = validatePlayedLine(puzzle), proof = puzzle.provenance?.proof, descriptor = {};
  if (typeof proof?.method === 'string' && proof.method.length <= 160) descriptor.method = proof.method;
  if (line) { descriptor.uniquenessPolicy = POLICY; descriptor.displayLine = line; }
  return Object.keys(descriptor).length ? descriptor : null;
}
function createPuzzlePractice({ now = () => performance.now(), wallNow = () => Date.now(), runId } = {}) {
  let run = null, current = null, since = null;
  const pauses = new Set(), seenIds = new Set(), seenGames = new Set(), previousRuns = [];
  const stamp = () => new Date(wallNow()).toISOString();
  const active = () => Boolean(run && !run.endedAt);
  const elapsed = () => current ? current.elapsedMs + (since === null ? 0 : Math.max(0, now() - since)) : 0;
  const settle = () => { if (current && since !== null) current.elapsedMs = elapsed(); since = null; };
  function snapshot() {
    if (!run) return null;
    const value = copy(run);
    value.previousRuns = copy(previousRuns);
    if (current) value.attempts[value.attempts.length - 1].elapsedMs = Math.round(elapsed());
    const attempts = value.attempts;
    value.summary = { attempts: attempts.length, solved: attempts.filter(row => row.outcome === 'solved').length,
      cleanSolved: attempts.filter(row => row.outcome === 'solved' && !row.hints && !row.wrongMoves && !row.seenInRecordedRuns).length,
      hints: attempts.reduce((sum, row) => sum + row.hints, 0), wrongMoves: attempts.reduce((sum, row) => sum + row.wrongMoves, 0),
      skipped: attempts.filter(row => row.outcome === 'skipped').length,
      revealed: attempts.filter(row => row.outcome === 'revealed').length,
      elapsedMs: attempts.reduce((sum, row) => sum + row.elapsedMs, 0) };
    return value;
  }
  function state() {
    const attempts = run?.attempts || [];
    return { available: Boolean(run), active: active(), paused: active() && pauses.size > 0, currentPuzzleId: current?.puzzleId || null,
      sequenceIds: run?.sequence.map(row => row.puzzleId) || [],
      elapsedMs: attempts.reduce((sum, row) => sum + (row === current ? elapsed() : row.elapsedMs), 0),
      solved: attempts.filter(row => row.outcome === 'solved').length, hints: attempts.reduce((sum, row) => sum + row.hints, 0),
      wrongMoves: attempts.reduce((sum, row) => sum + row.wrongMoves, 0), attempts: attempts.length };
  }
  function finish(outcome = 'skipped') {
    if (!current) return;
    if (!['solved', 'revealed', 'skipped', 'retry', 'left'].includes(outcome)) throw new Error('Unknown practice outcome.');
    settle(); current.elapsedMs = Math.round(current.elapsedMs); current.outcome = outcome; current.endedAt = stamp(); current = null;
  }
  return {
    start({ pack, puzzles = pack?.puzzles, entries = [], name = '' } = {}) {
      if (!pack || !Array.isArray(pack.puzzles) || !Array.isArray(puzzles) || !puzzles.length) throw new Error('Choose puzzles before starting timed practice.');
      if (active()) throw new Error('End the current timed run before starting another.');
      const byId = entries instanceof Map ? entries : new Map(entries.map(entry => [entry.puzzle.id, entry]));
      const sequence = puzzles.map(puzzle => {
        const entry = byId.get(puzzle.id);
        const verification = verificationDescriptor(puzzle);
        return { puzzleId: puzzle.id, label: entry?.label || String(pack.puzzles.findIndex(row => row.id === puzzle.id) + 1),
          packNumber: entry?.number || pack.puzzles.findIndex(row => row.id === puzzle.id) + 1,
          gameKey: entry?.gameKey || null, relatedIds: entry?.relations?.map(row => row.id) || [],
          source: copy(Object.fromEntries(['kind', 'runId', 'stageKey', 'cohort', 'gameId', 'attempt', 'ply', 'sourceProfileHash',
            'sourceRegistryHash', 'sourceEngineSha256', 'analysisEngineSha256', 'continuation'].filter(key => puzzle.provenance?.[key] !== undefined)
            .map(key => [key, puzzle.provenance[key]]))), goal: copy(puzzle.goal), fen: puzzle.fen, variant: puzzle.variant,
          ...(verification ? { verification: copy(verification) } : {}) };
      });
      if (run) { const previous = snapshot(); delete previous.previousRuns; previousRuns.push(previous); }
      run = { schemaVersion: 1, format: 'levelup-puzzle-practice-v1',
        runId: runId || globalThis.crypto?.randomUUID?.() || `practice-${wallNow()}`,
        startedAt: stamp(), endedAt: null, endingReason: null,
        timing: 'Active solving time; pauses, hidden tabs, menus and time between finished puzzles are excluded.',
        familiarity: 'Only earlier attempts in recorded runs on this page are known; prior human exposure is not inferred.',
        cleanSolvePolicy: 'Solved without hints, wrong attempts or an earlier recorded attempt at the same puzzle ID; this does not establish that the tactic was unfamiliar.',
        pack: { name, puzzleIds: pack.puzzles.map(puzzle => puzzle.id),
          profiles: Object.entries(pack.profiles || {}).map(([variant, profile]) => ({ variant, hash: profile.hash })) },
        sequence, attempts: [] };
      current = null; since = null; pauses.clear(); return state();
    },
    begin(puzzle) {
      if (!active()) return;
      const descriptor = run.sequence.find(row => row.puzzleId === puzzle.id);
      if (!descriptor) return;
      finish('skipped');
      current = { ...copy(descriptor), number: run.attempts.length + 1, startedAt: stamp(), endedAt: null,
        outcome: 'in-progress', elapsedMs: 0, hints: 0, wrongMoves: 0, moveAttempts: 0,
        seenInRecordedRuns: seenIds.has(puzzle.id), sameGameSeenInRecordedRuns: Boolean(descriptor.gameKey && seenGames.has(descriptor.gameKey)),
        relatedSeenIds: descriptor.relatedIds.filter(id => seenIds.has(id)), events: [] };
      run.attempts.push(current); seenIds.add(puzzle.id); if (descriptor.gameKey) seenGames.add(descriptor.gameKey);
      since = pauses.size ? null : now();
    },
    event(kind, detail = {}) {
      if (!active() || !current || pauses.size) return;
      current.events.push({ ...copy(detail), kind, atMs: Math.round(elapsed()), at: stamp() });
      if (kind === 'hint') current.hints++;
      if (kind === 'move') { current.moveAttempts++; if (!detail.accepted) current.wrongMoves++; }
    },
    finish,
    pause(reason = 'manual') { if (pauses.has(reason)) return; settle(); pauses.add(reason); },
    resume(reason = 'manual') { pauses.delete(reason); if (current && !pauses.size && since === null) since = now(); },
    end(reason = 'finished') { if (!active()) return; finish('skipped'); run.endedAt = stamp(); run.endingReason = reason; pauses.clear(); },
    export: snapshot,
    state,
  };
}
module.exports = { createPuzzlePractice };
