'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPuzzleLibrary, selectLibraryPuzzles, nextPuzzle, sameSourceGame, isSolutionContinuation } = require('../src/puzzle-library');
const examples = require('../src/puzzle-examples.json');
const copy = value => structuredClone(value);
const ordinary = (id, index = 0) => ({ ...copy(examples.puzzles[index]), id });

test('library numbers retain file order and next respects the matching subset without wrapping', () => {
  const puzzles = [ordinary('z-first'), ordinary('a-second', 1), ordinary('m-third', 2)];
  const before = JSON.stringify(puzzles), library = buildPuzzleLibrary(puzzles);
  assert.deepEqual(library.entries.map(entry => entry.puzzle.id), ['z-first', 'a-second', 'm-third']);
  assert.deepEqual(library.entries.map(entry => [entry.index, entry.number, entry.total]), [[0, 1, 3], [1, 2, 3], [2, 3, 3]]);
  assert.equal(library.byId.get('a-second').number, 2);
  assert.equal(nextPuzzle(library, 'z-first').id, 'a-second');
  assert.equal(nextPuzzle(library, 'a-second').id, 'm-third');
  assert.equal(nextPuzzle(library, 'm-third'), null);
  assert.equal(nextPuzzle(library, 'unknown'), null);
  assert.equal(nextPuzzle(library, 'z-first', [puzzles[0], puzzles[2]]).id, 'm-third');
  assert.equal(nextPuzzle(library, 'm-third', [puzzles[0], puzzles[2]]), null);
  assert.equal(nextPuzzle(library, 'z-first', []), null);
  assert.equal(JSON.stringify(puzzles), before);
  assert.equal(nextPuzzle(buildPuzzleLibrary([]), 'missing'), null);
});

test('a shared source game requires full source identity rather than a reused game name', () => {
  const first = ordinary('first');
  first.provenance = { kind: 'panel', runId: 'source-run', stageKey: 'stage', gameId: 'game', attempt: 1, sourceProfileHash: 'profile' };
  const second = { ...copy(first), id: 'second' };
  assert.equal(sameSourceGame(first, second), true);
  for (const key of ['runId', 'stageKey', 'gameId', 'attempt', 'sourceProfileHash']) {
    const changed = copy(second); changed.provenance[key] = key === 'attempt' ? 2 : `other-${key}`;
    assert.equal(sameSourceGame(first, changed), false, key);
    const missing = copy(second); delete missing.provenance[key];
    assert.equal(sameSourceGame(first, missing), false, `missing ${key}`);
  }
  assert.equal(sameSourceGame(first, { ...copy(second), variant: 'other-variant' }), false);
  assert.equal(sameSourceGame(ordinary('authored-a'), ordinary('authored-b')), false);
});

test('game labels are stable across filters and grouped navigation keeps one game together', () => {
  const a = ordinary('a'), b = ordinary('b'), a2 = ordinary('a2');
  const source = { kind: 'panel', runId: 'run', stageKey: 'stage', attempt: 1, sourceProfileHash: 'profile' };
  a.provenance = { ...source, gameId: 'one' }; b.provenance = { ...source, gameId: 'two' }; a2.provenance = { ...source, gameId: 'one' };
  const library = buildPuzzleLibrary([a, b, a2]);
  assert.deepEqual(library.entries.map(row => row.label), ['1a', '2a', '1b']);
  assert.deepEqual(library.orderedPuzzles.map(row => row.id), ['a', 'a2', 'b']);
  assert.equal(nextPuzzle(library, 'a').id, 'a2');
  assert.equal(nextPuzzle(library, 'a2').id, 'b');
  assert.equal(nextPuzzle(library, 'b'), null);
  assert.equal(nextPuzzle(library, 'a', [a, b]).id, 'b');
  assert.equal(library.byId.get('a2').number, 3);
  const many = Array.from({ length: 28 }, (_, i) => ({ ...copy(a), id: `entry-${i}` }));
  assert.equal(buildPuzzleLibrary(many).entries[26].label, '1aa');
});

test('same-board labels ignore move counters but retain the side to move', () => {
  const first = ordinary('first'), same = ordinary('same'), nextTurn = ordinary('other-turn');
  same.fen = first.fen.replace(' 0 1', ' 9 20');
  nextTurn.fen = first.fen.replace(' w ', ' b ');
  const library = buildPuzzleLibrary([first, same, nextTurn]);
  assert.ok(library.byId.get('first').relations.some(relation => relation.id === 'same'));
  assert.ok(!library.byId.get('first').relations.some(relation => relation.id === 'other-turn'));
  assert.match(library.byId.get('first').relatedLabel, /2/);
  assert.doesNotMatch(library.byId.get('first').relatedLabel, /Qg7|g6g7/);
});

test('actual mined histories identify a later finish and related tactics across different nomination roots', () => {
  const pack = require('../experiments/puzzles/results/pegasus-short-pv-001.puzzles.json');
  const parent = pack.puzzles.find(puzzle => puzzle.id === 'mined-011114d20d989d4e90dd468f');
  const child = pack.puzzles.find(puzzle => puzzle.id === 'mined-bd1c7d1b2433910f66394194');
  assert.ok(parent && child);
  assert.equal(parent.goal.moves, 2); assert.equal(child.goal.moves, 1);
  assert.equal(isSolutionContinuation(parent, child), true);
  assert.equal(isSolutionContinuation(child, parent), false);
  const actual = buildPuzzleLibrary(pack.puzzles);
  const parentEntry = actual.byId.get(parent.id), childEntry = actual.byId.get(child.id);
  assert.ok(parentEntry.relations.some(relation => relation.id === child.id));
  assert.ok(childEntry.relations.some(relation => relation.id === parent.id));
  assert.match(childEntry.relatedLabel, new RegExp(String(parentEntry.number)));
  // These are different boards from the same game, nominated from independent
  // roots. They share a tactical motif, but must not be labeled identical.
  const siblings = ['mined-e707bee8a4721c754be2a54a', 'mined-ff6627775f0b8841bef62b6c', 'mined-89d8870493cd5fbf6b1cc1bb'];
  for (const id of siblings) {
    const entry = actual.byId.get(id); assert.ok(entry);
    for (const related of siblings.filter(other => other !== id)) {
      assert.ok(entry.relations.some(relation => relation.id === related && relation.kind === 'same-game'));
    }
    assert.doesNotMatch(entry.relatedLabel, /same board/i);
  }
  const changed = copy(child); changed.provenance.runId = 'unrelated-run';
  assert.equal(isSolutionContinuation(parent, changed), false);
});

test('continuation filters use actual solution branches, preserving separate tactics and unmatched PV nominations', () => {
  const pack = require('../experiments/puzzles/results/pegasus-short-pv-001.puzzles.json');
  const parent = pack.puzzles.find(puzzle => puzzle.id === 'mined-011114d20d989d4e90dd468f');
  const child = pack.puzzles.find(puzzle => puzzle.id === 'mined-bd1c7d1b2433910f66394194');
  const unrelated = pack.puzzles.find(puzzle => puzzle.id === 'mined-e707bee8a4721c754be2a54a');
  const nominationOnly = ordinary('pv-without-parent');
  nominationOnly.provenance = { kind: 'pv', continuation: { parentId: parent.id } };
  const puzzles = [parent, child, unrelated, nominationOnly], before = JSON.stringify(puzzles), library = buildPuzzleLibrary(puzzles);
  assert.equal(library.byId.get(child.id).isContinuation, true);
  assert.equal(library.byId.get(nominationOnly.id).isContinuation, false);
  assert.deepEqual(selectLibraryPuzzles(library, puzzles, { continuations: 'only' }).map(row => row.id), [child.id]);
  assert.deepEqual(new Set(selectLibraryPuzzles(library, puzzles, { continuations: 'hide' }).map(row => row.id)),
    new Set([parent.id, unrelated.id, nominationOnly.id]));
  assert.equal(JSON.stringify(puzzles), before);
  // Without a longer solution in the selected pack, there is no verified
  // relationship to infer; a source/PV label alone is insufficient.
  assert.equal(buildPuzzleLibrary([child]).byId.get(child.id).isContinuation, false);
});

test('shortest-first orders across source groups, preserves labels and supplies a stable filtered navigation order', () => {
  const a = ordinary('long'), b = ordinary('middle'), c = ordinary('short'), d = ordinary('short-tie');
  const source = { kind: 'panel', runId: 'run', stageKey: 'stage', attempt: 1, sourceProfileHash: 'profile' };
  for (const puzzle of [a, c]) puzzle.provenance = { ...source, gameId: 'first-game' };
  for (const puzzle of [b, d]) puzzle.provenance = { ...source, gameId: 'second-game' };
  a.goal.moves = 3; b.goal.moves = 2; c.goal.moves = 1; d.goal.moves = 1;
  const library = buildPuzzleLibrary([a, b, c, d]);
  const order = selectLibraryPuzzles(library, library.puzzles, { sort: 'shortest' });
  assert.deepEqual(order.map(puzzle => puzzle.id), ['short', 'short-tie', 'middle', 'long']);
  assert.deepEqual(order.map(puzzle => library.byId.get(puzzle.id).label), ['1b', '2b', '2a', '1a']);
  assert.equal(nextPuzzle(library, c.id, order, order).id, d.id);
  assert.equal(nextPuzzle(library, c.id, [a, b], order).id, b.id);
  assert.equal(nextPuzzle(library, a.id, order, order), null);
  assert.deepEqual(library.orderedPuzzles.map(puzzle => puzzle.id), ['long', 'short', 'middle', 'short-tie']);
  assert.throws(() => selectLibraryPuzzles(library, [], { sort: 'unknown' }), /supported/);
});
