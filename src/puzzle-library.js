'use strict';

// Pack order is stable even when the menu is filtered. Relationship labels
// describe saved provenance/certificates; they never infer tactical quality.
function sourceKey(puzzle) {
  const source = puzzle?.provenance;
  if (!source || !['runId', 'stageKey', 'gameId', 'sourceProfileHash'].every(key => typeof source[key] === 'string' && source[key])
    || !Number.isSafeInteger(source.attempt) || source.attempt < 1 || typeof puzzle.variant !== 'string') return null;
  return JSON.stringify([puzzle.variant, source.runId, source.stageKey, source.gameId, source.attempt, source.sourceProfileHash]);
}
function sameSourceGame(a, b) { const key = sourceKey(a); return key !== null && key === sourceKey(b); }
function boardKey(puzzle) {
  if (typeof puzzle?.fen !== 'string' || typeof puzzle?.variant !== 'string') return null;
  const fields = puzzle.fen.trim().split(/\s+/);
  if (fields.length !== 6) return null;
  const profile = puzzle.variant === 'chess' ? 'chess' : puzzle.provenance?.sourceProfileHash;
  if (typeof profile !== 'string' || !profile) return null;
  // Clocks can differ when the same board is reached by an analyzed line.
  // Say "same board", rather than claiming identical game/draw histories.
  return JSON.stringify([puzzle.variant, profile, ...fields.slice(0, 4)]);
}
function isSolutionContinuation(parent, child) {
  if (!sameSourceGame(parent, child) || parent.solverColor !== child.solverColor
    || parent.initialFen !== child.initialFen || !Array.isArray(parent.initialMoves) || !Array.isArray(child.initialMoves)) return false;
  const offset = child.initialMoves.length - parent.initialMoves.length;
  if (offset <= 0 || offset % 2 || offset > 14 || !parent.initialMoves.every((move, index) => child.initialMoves[index] === move)) return false;
  let tree = parent.solution;
  for (let index = parent.initialMoves.length; index < child.initialMoves.length; index += 2) {
    if (tree?.move !== child.initialMoves[index] || !Array.isArray(tree.replies)) return false;
    const reply = tree.replies.find(row => row.move === child.initialMoves[index + 1]);
    if (!reply?.next) return false;
    tree = reply.next;
  }
  return Boolean(tree);
}
const RELATION_ORDER = ['same-board', 'continuation', 'earlier', 'same-game'];
function relatedLabel(relations, counts) {
  const labels = [];
  for (const [kind, text] of [['same-board', 'Same board as'], ['continuation', 'Continuation of'], ['earlier', 'Earlier version of'], ['same-game', 'Same source game as']]) {
    const selected = relations.filter(row => row.kind === kind);
    if (!selected.length) continue;
    const numbers = selected.map(row => row.label || row.number).join(', '), total = counts[kind];
    labels.push(`${text} puzzle${total === 1 ? '' : 's'} ${numbers}${total > selected.length ? ` + ${total - selected.length} more` : ''}`);
  }
  return labels.join(' · ');
}
function buildPuzzleLibrary(puzzles = []) {
  if (!Array.isArray(puzzles)) throw new Error('A puzzle library needs a puzzle list.');
  const entries = puzzles.map((puzzle, index) => ({ puzzle, index, number: index + 1, total: puzzles.length,
    relations: [], relationCounts: Object.fromEntries(RELATION_ORDER.map(kind => [kind, 0])), relatedLabel: '', isContinuation: false }));
  const byId = new Map(entries.map(entry => [entry.puzzle.id, entry]));
  const groups = [], byGame = new Map();
  const letter = index => { let label = ''; do { label = String.fromCharCode(97 + index % 26) + label; index = Math.floor(index / 26) - 1; } while (index >= 0); return label; };
  for (const entry of entries) {
    const key = sourceKey(entry.puzzle) || JSON.stringify(['individual', entry.puzzle.variant, entry.puzzle.id]);
    if (!byGame.has(key)) { const group = { number: groups.length + 1, key, entries: [] }; byGame.set(key, group); groups.push(group); }
    const group = byGame.get(key);
    entry.gameKey = key; entry.gameNumber = group.number; entry.gameLetter = letter(group.entries.length);
    entry.label = `${group.number}${entry.gameLetter}`; group.entries.push(entry);
  }
  const orderedPuzzles = groups.flatMap(group => group.entries.map(entry => entry.puzzle));
  orderedPuzzles.forEach((puzzle, index) => { byId.get(puzzle.id).order = index; });
  const sources = new Map(), boards = new Map();
  const keys = new Map(entries.map(entry => [entry, { source: sourceKey(entry.puzzle), board: boardKey(entry.puzzle) }]));
  const add = (map, key, entry) => { if (key === null) return; if (!map.has(key)) map.set(key, []); map.get(key).push(entry); };
  for (const entry of entries) { add(sources, keys.get(entry).source, entry); add(boards, keys.get(entry).board, entry); }
  for (const entry of entries) {
    const key = keys.get(entry), targets = new Set([...(sources.get(key.source) || []), ...(boards.get(key.board) || [])]);
    for (const target of targets) {
      if (entry === target) continue;
      const other = keys.get(target);
      const continuesTarget = isSolutionContinuation(target.puzzle, entry.puzzle);
      entry.isContinuation ||= continuesTarget;
      const kind = key.board !== null && key.board === other.board ? 'same-board'
        : continuesTarget ? 'continuation'
          : isSolutionContinuation(entry.puzzle, target.puzzle) ? 'earlier' : 'same-game';
      entry.relationCounts[kind]++;
      // Labels show three references per category. Keep storage bounded even
      // when a large pack contains hundreds of positions from the same game.
      if (entry.relations.filter(row => row.kind === kind).length < 3) entry.relations.push({ kind, id: target.puzzle.id, number: target.number, label: target.label });
    }
    entry.relations.sort((a, b) => RELATION_ORDER.indexOf(a.kind) - RELATION_ORDER.indexOf(b.kind) || a.number - b.number);
    entry.relatedLabel = relatedLabel(entry.relations, entry.relationCounts);
  }
  return { puzzles, entries, byId, groups, orderedPuzzles };
}
function selectLibraryPuzzles(library, matches = library?.puzzles || [], { continuations = 'all', sort = 'game' } = {}) {
  if (!['all', 'hide', 'only'].includes(continuations) || !['game', 'shortest'].includes(sort)) throw new Error('Choose a supported puzzle order and continuation filter.');
  if (!library?.byId) return [];
  const allowed = new Set(matches.map(puzzle => puzzle.id));
  const selected = library.orderedPuzzles.filter(puzzle => allowed.has(puzzle.id)
    && (continuations === 'all' || library.byId.get(puzzle.id).isContinuation === (continuations === 'only')));
  if (sort === 'shortest') selected.sort((a, b) => a.goal.moves - b.goal.moves || library.byId.get(a.id).order - library.byId.get(b.id).order);
  return selected;
}
function nextPuzzle(library, id, matches = library?.puzzles || [], order = library?.orderedPuzzles || []) {
  const current = library?.byId.get(id);
  if (!current) return null;
  const allowed = new Set(matches.map(puzzle => puzzle.id));
  const index = order.findIndex(puzzle => puzzle.id === id);
  return index < 0 ? null : order.slice(index + 1).find(puzzle => allowed.has(puzzle.id)) || null;
}

module.exports = { buildPuzzleLibrary, selectLibraryPuzzles, nextPuzzle, sameSourceGame, isSolutionContinuation };
