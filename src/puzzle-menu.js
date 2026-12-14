import puzzleData from './puzzle-tactics-data';
import puzzleLibrary from './puzzle-library';

const { filterPuzzles, pieceLabel, MAX_PACK_BYTES, goalLabel } = puzzleData;
const { buildPuzzleLibrary, selectLibraryPuzzles, nextPuzzle } = puzzleLibrary;
const CATEGORIES = ['involved', 'moved', 'present'];
const side = color => color === 'b' ? 'Black' : 'White';
const number = value => value === '' ? undefined : Number(value);

/** Presentation only: the app owns the parked game, validated packs and
 * puzzle session. Opening a menu pauses its context; browsing never replaces
 * the board. All imported text is validated by the app before setLibrary. */
export function createPuzzleMenu({ root = document, onPause = () => {}, onResume = () => {},
  onImport = async () => {}, onStart = async () => {}, onRetry = () => {},
  onHint = () => {}, onReveal = () => {}, onLeave = () => {}, onExamples = () => {},
  onPracticeStart = () => {}, onPracticePause = () => {}, onPracticeEnd = () => {}, onPracticeExport = () => {},
  getPracticeState = () => ({ active: false, available: false }) } = {}) {
  const find = selector => root.querySelector(selector);
  const main = find('#main-menu'), library = find('#puzzle-library');
  const toolbar = find('#puzzle-toolbar'), list = find('#puzzle-list'), empty = find('#puzzle-empty');
  const count = find('#puzzle-result-count'), error = find('#puzzle-filter-error');
  const importStatus = find('#puzzle-import-status'), fileInput = find('#puzzle-pack-file');
  let pack = { puzzles: [] }, libraryData = buildPuzzleLibrary([]), session = null, opening = false, importing = false;
  let navigationError = '';
  let packName = '';
  let menuActive = false;

  function close({ resume = true, force = false } = {}) {
    if (opening && !force) return;
    main.close(); library.close();
    const wasActive = menuActive;
    menuActive = false;
    if (resume && wasActive) onResume();
  }
  function open(dialog) {
    if (!menuActive) { onPause(); menuActive = true; }
    if (main.open && dialog !== main) main.close();
    if (library.open && dialog !== library) library.close();
    if (!dialog.open) dialog.showModal();
  }
  function showMain() {
    find('#menu-play strong').textContent = session ? 'Return to game' : 'Play chess';
    open(main);
  }
  function showLibrary() { renderResults(); open(library); }
  function filters() {
    return { minMoves: number(find('#puzzle-min-moves').value), maxMoves: number(find('#puzzle-max-moves').value),
      goalType: find('#puzzle-goal-type').value, variantRelevance: find('#puzzle-variant-relevance').value,
      continuations: find('#puzzle-continuations').value, sort: find('#puzzle-sort').value,
      ...Object.fromEntries(CATEGORIES.map(category => [category,
        [...find(`#puzzle-filter-${category}`).querySelectorAll('input:checked')].map(input => input.value)])) };
  }
  function filtersError(value) {
    for (const key of ['minMoves', 'maxMoves']) if (value[key] !== undefined
      && (!Number.isSafeInteger(value[key]) || value[key] < 1 || value[key] > 50)) return 'Choose a whole number from 1 to 50 for the solution length.';
    return value.minMoves !== undefined && value.maxMoves !== undefined && value.minMoves > value.maxMoves
      ? 'The minimum length must be no greater than the maximum.' : '';
  }
  function pieceName(id) { return pieceLabel(id); }
  function renderPieceFilters() {
    const previous = filters();
    const ids = [...new Set(pack.puzzles.flatMap(puzzle => CATEGORIES.flatMap(category => puzzle.pieces?.[category] || [])))];
    ids.sort((a, b) => pieceName(a).localeCompare(pieceName(b)) || a.localeCompare(b));
    for (const category of CATEGORIES) {
      const container = find(`#puzzle-filter-${category}`);
      container.replaceChildren();
      for (const [index, id] of ids.entries()) {
        const label = root.createElement('label'), input = root.createElement('input');
        input.type = 'checkbox'; input.value = id; input.id = `puzzle-${category}-piece-${index}`;
        input.checked = previous[category].includes(id);
        const text = root.createElement('span'); text.textContent = pieceName(id);
        label.append(input, text); container.append(label);
      }
      if (!ids.length) {
        const note = root.createElement('p'); note.textContent = 'Available after loading puzzles.'; container.append(note);
      }
    }
  }
  function matchingPuzzles() {
    const practice = getPracticeState();
    if (practice.active) return practice.sequenceIds.map(id => libraryData.byId.get(id)?.puzzle).filter(Boolean);
    return matchingPuzzlesWithoutPractice();
  }
  function navigationOrder() {
    const practice = getPracticeState();
    return practice.active ? matchingPuzzles() : selectLibraryPuzzles(libraryData, pack.puzzles, { sort: filters().sort });
  }
  function renderNavigation() {
    const button = find('#puzzle-next'), progress = find('#puzzle-progress'), related = find('#puzzle-related');
    const entry = session && libraryData.byId.get(session.id);
    progress.textContent = entry ? `Puzzle ${entry.number} of ${entry.total}` : session ? 'Puzzle from previous pack' : '';
    find('#puzzle-game-label').textContent = entry ? `Game ${entry.gameNumber} · Puzzle ${entry.gameLetter} (${entry.label})` : '';
    related.textContent = entry?.relatedLabel || '';
    related.hidden = !related.textContent;
    const matches = matchingPuzzles(), order = navigationOrder(), next = entry ? nextPuzzle(libraryData, session.id, matches, order) : matches[0];
    const lastInPack = entry && order.at(-1)?.id === entry.puzzle.id;
    button.textContent = opening ? 'Opening…' : !entry ? 'Start selected pack' : next ? 'Next puzzle' : lastInPack ? 'Last puzzle' : 'Last matching puzzle';
    button.disabled = opening || importing || !next;
    button.title = !next && entry ? lastInPack ? 'You have reached the end of this pack.' : 'No later puzzles match your filters.' : '';
    button.dataset.nextPuzzleId = next?.id || '';
    renderPractice();
  }
  function renderPractice() {
    const practice = getPracticeState(), seconds = Math.floor((practice.elapsedMs || 0) / 1000);
    const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const message = practice.available ? `${practice.active ? practice.paused ? 'Paused' : 'Timed practice' : 'Run finished'} · ${practice.solved} solved · ${elapsed} · ${practice.wrongMoves} wrong moves · ${practice.hints} hints` : '';
    find('#puzzle-practice-summary').textContent = message;
    find('#puzzle-run-summary').textContent = message;
    find('#puzzle-run-controls').hidden = !practice.available || !session;
    find('#puzzle-run-pause').textContent = practice.paused ? 'Resume timer' : 'Pause timer';
    find('#puzzle-run-pause').disabled = !practice.active;
    find('#puzzle-run-end').disabled = !practice.active;
    find('#puzzle-practice-start').disabled = opening || importing || practice.active || !matchingPuzzlesWithoutPractice().length;
    find('#puzzle-practice-export').disabled = !practice.available;
    find('#puzzle-show-examples').disabled = opening || importing;
    for (const input of find('#puzzle-filters').querySelectorAll('select, input:not([type=file])')) input.disabled = Boolean(practice.active);
    find('#puzzle-clear-filters').disabled = Boolean(practice.active);
  }
  function matchingPuzzlesWithoutPractice() {
    const value = filters(); return filtersError(value) ? [] : selectLibraryPuzzles(libraryData, filterPuzzles(pack.puzzles, value), value);
  }
  async function openPuzzle(puzzle) {
    if (opening || importing) return false;
    if (getPracticeState().active && !getPracticeState().sequenceIds.includes(puzzle.id)) {
      error.textContent = 'End the timed run before selecting a puzzle outside its list.'; return false;
    }
    opening = true; error.textContent = ''; navigationError = ''; renderResults(); renderNavigation();
    count.textContent = 'Opening puzzle…';
    try { await onStart(puzzle); close({ resume: false, force: true }); return true; }
    catch (reason) {
      const message = `This puzzle could not be opened. ${reason.message || reason}`;
      error.textContent = message; navigationError = message; return false;
    } finally { opening = false; renderResults(); renderSession(session); }
  }
  function card(puzzle) {
    const entry = libraryData.byId.get(puzzle.id);
    const article = root.createElement('article'); article.className = 'puzzle-card'; article.dataset.puzzleId = puzzle.id;
    article.dataset.puzzleNumber = String(entry.number);
    article.dataset.gameLabel = entry.label;
    const position = root.createElement('span'); position.className = 'puzzle-card-number'; position.textContent = `Puzzle ${entry.number} of ${entry.total}`;
    const label = root.createElement('strong'); label.className = 'puzzle-game-label'; label.textContent = entry.label;
    const heading = root.createElement('div'); heading.className = 'puzzle-card-heading';
    const title = root.createElement('h3'); title.textContent = puzzle.title || 'Find the winning move';
    const badge = root.createElement('span'); badge.className = 'puzzle-length-badge'; badge.textContent = goalLabel(puzzle);
    heading.append(title, badge);
    const turn = root.createElement('p'); turn.textContent = `${side(puzzle.solverColor)} to move${puzzle.provenance?.kind === 'authored' ? ' · Practice example' : ''}`;
    const pieces = root.createElement('p'); pieces.className = 'puzzle-pieces-summary';
    pieces.textContent = (puzzle.pieces?.involved || []).map(pieceName).join(' · ') || 'Find the tactic on the board.';
    const button = root.createElement('button'); button.type = 'button'; button.className = 'primary'; button.textContent = 'Start puzzle';
    button.setAttribute('aria-label', `Start puzzle ${entry.label}: ${title.textContent}`); button.disabled = opening || importing;
    button.addEventListener('click', () => { void openPuzzle(puzzle); });
    article.append(label, position, heading, turn);
    if (entry.relatedLabel) {
      const related = root.createElement('p'); related.className = 'puzzle-related-summary'; related.textContent = entry.relatedLabel; article.append(related);
    }
    article.append(pieces, button); return article;
  }
  function renderResults() {
    find('#puzzle-library-close').disabled = opening;
    fileInput.disabled = importing || opening;
    const value = filters(), invalid = filtersError(value);
    // Keep an actionable import/start error until the user changes filters.
    if (invalid) error.textContent = invalid;
    for (const category of CATEGORIES) find(`#puzzle-${category}-count`).textContent = value[category].length ? `(${value[category].length})` : '';
    const matches = invalid ? [] : matchingPuzzles(), groups = [], blocks = [];
    for (const puzzle of matches) {
      const entry = libraryData.byId.get(puzzle.id);
      if (blocks.at(-1)?.number === entry.gameNumber) blocks.at(-1).entries.push(entry);
      else blocks.push({ number: entry.gameNumber, entries: [entry] });
    }
    for (const group of blocks) {
      const entries = group.entries;
      const section = root.createElement('section'); section.className = 'puzzle-game-group';
      const heading = root.createElement('h3'); heading.className = 'puzzle-game-heading';
      heading.textContent = `Game ${group.number} · ${entries.length} puzzle${entries.length === 1 ? '' : 's'}`;
      const cards = root.createElement('div'); cards.className = 'puzzle-game-cards'; cards.append(...entries.map(entry => card(entry.puzzle)));
      section.append(heading, cards); groups.push(section);
    }
    list.replaceChildren(...groups);
    count.textContent = pack.puzzles.length ? `${matches.length} of ${pack.puzzles.length} puzzles` : 'No puzzles loaded.';
    empty.hidden = Boolean(matches.length);
    if (pack.puzzles.length) {
      empty.querySelector('h3').textContent = 'No puzzles match these filters.';
      empty.querySelector('p').textContent = 'Try a wider solution length or clear a piece filter.';
    } else {
      empty.querySelector('h3').textContent = 'Your next tactic is on its way.';
      empty.querySelector('p').textContent = 'Import a puzzle pack after generating puzzles from your completed games.';
    }
    renderNavigation();
  }
  function setLibrary(value, { name = '', examples = false } = {}) {
    if (!value || !Array.isArray(value.puzzles)) throw new Error('A puzzle library requires validated puzzles.');
    pack = value; packName = examples ? 'Practice examples' : name || 'Selected puzzle pack';
    libraryData = buildPuzzleLibrary(pack.puzzles); error.textContent = ''; navigationError = '';
    find('#puzzle-library-source').textContent = examples ? 'Practice examples' : name || 'Selected puzzle pack';
    find('#puzzle-show-examples').hidden = examples;
    renderPieceFilters(); renderResults();
  }
  function renderSession(value) {
    session = value;
    toolbar.hidden = !value;
    renderNavigation();
    if (!value) return;
    toolbar.dataset.status = value.status;
    find('#puzzle-title').textContent = value.title || 'Find the winning move';
    find('#puzzle-goal').textContent = `${value.setupPending ? 'Opponent to move' : `${side(value.solverColor)} to move`} · ${value.goal.type === 'material' ? `Win at least ${value.goal.minimumGain / 100} material points` : value.goalLabel || goalLabel(value.goal)} · ${value.solverMovesPlayed || 0}/${value.solverMovesTotal || value.goal.moves} moves`;
    const base = value.status === 'solved' ? 'Puzzle solved. Nicely found.'
      : value.status === 'revealed' ? 'Solution revealed. Retry to solve it yourself.'
        : value.setupPending ? 'Watch the opponent’s move, then find your response.'
          : value.goal.type === 'material' ? 'Find the line that wins material and survives the tactical replies.'
        : value.goal.type === 'rescue' ? 'Prevent the immediate capture of the named piece. This goal does not promise long-term safety.' : 'Find the move that keeps the forced mate.';
    const hint = typeof value.hint === 'string' && value.hint ? `Hint: ${value.hint}` : '';
    const solution = value.status === 'revealed' && Array.isArray(value.solution) ? `Solution: ${value.solution.join(' ')}` : '';
    find('#puzzle-feedback').textContent = navigationError || value.message || value.feedback || [base, hint, solution].filter(Boolean).join(' ');
    const paused = getPracticeState().paused;
    find('#puzzle-hint').disabled = value.status !== 'playing' || paused;
    find('#puzzle-reveal').disabled = value.status === 'revealed' || value.setupPending || paused;
    find('#puzzle-retry').disabled = Boolean(paused);
    const notes = find('#puzzle-piece-notes'); notes.replaceChildren();
    const moved = new Set(value.pieces?.moved || []), stationary = new Set(value.pieces?.stationary || []);
    for (const id of value.pieces?.involved || []) {
      const item = root.createElement('li');
      item.textContent = `${pieceName(id)}${stationary.has(id) ? ' — involved without moving' : moved.has(id) ? ' — moves in the solution' : ' — takes part in the tactic'}`;
      notes.append(item);
    }
    find('#puzzle-piece-details').hidden = !notes.children.length;
  }

  find('#open-menu').addEventListener('click', showMain);
  find('#main-menu-close').addEventListener('click', () => close());
  find('#puzzle-library-close').addEventListener('click', () => close());
  find('#menu-puzzles').addEventListener('click', showLibrary);
  find('#menu-play').addEventListener('click', () => {
    if (session) { onLeave(); close({ resume: false }); }
    else close();
  });
  for (const dialog of [main, library]) dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  find('#puzzle-library-back').addEventListener('click', showLibrary);
  find('#puzzle-retry').addEventListener('click', () => onRetry());
  find('#puzzle-hint').addEventListener('click', () => onHint());
  find('#puzzle-reveal').addEventListener('click', () => onReveal());
  find('#puzzle-next').addEventListener('click', () => {
    const matches = matchingPuzzles(), entry = session && libraryData.byId.get(session.id);
    const next = entry ? nextPuzzle(libraryData, session.id, matches, navigationOrder()) : matches[0];
    if (next) void openPuzzle(next);
  });
  find('#puzzle-practice-start').addEventListener('click', async () => {
    if (opening || importing || getPracticeState().active) return;
    const puzzles = matchingPuzzles(); if (!puzzles.length) return;
    onPracticeStart({ puzzles, entries: libraryData.entries, name: packName });
    if (!await openPuzzle(puzzles[0])) onPracticeEnd('opening-failed');
    renderPractice();
  });
  for (const id of ['#puzzle-practice-export', '#puzzle-run-export']) find(id).addEventListener('click', () => onPracticeExport());
  find('#puzzle-run-pause').addEventListener('click', () => { onPracticePause(); renderPractice(); });
  find('#puzzle-run-end').addEventListener('click', () => { onPracticeEnd('manual'); renderPractice(); });
  find('#puzzle-leave').addEventListener('click', () => onLeave());
  find('#puzzle-filters').addEventListener('submit', event => event.preventDefault());
  for (const name of ['input', 'change']) find('#puzzle-filters').addEventListener(name, event => {
    if (event.target === fileInput) return;
    error.textContent = ''; renderResults();
  });
  find('#puzzle-clear-filters').addEventListener('click', () => {
    find('#puzzle-min-moves').value = ''; find('#puzzle-max-moves').value = '';
    find('#puzzle-goal-type').value = 'any'; find('#puzzle-variant-relevance').value = 'any';
    find('#puzzle-continuations').value = 'all'; find('#puzzle-sort').value = 'game';
    for (const input of find('#puzzle-filters').querySelectorAll('input[type=checkbox]')) input.checked = false;
    error.textContent = ''; renderResults();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file || importing) return;
    importing = true; fileInput.disabled = true; importStatus.classList.remove('error'); importStatus.textContent = `Loading ${file.name}…`; renderResults();
    try {
      if (file.size > MAX_PACK_BYTES) throw new Error(`Choose a pack no larger than ${MAX_PACK_BYTES / 1024 / 1024} MB.`);
      const loaded = await onImport(await file.text(), { name: file.name });
      if (loaded) setLibrary(loaded, { name: file.name });
      importStatus.textContent = `${file.name} loaded. ${pack.puzzles.length} puzzles available.`;
    } catch (reason) {
      importStatus.classList.add('error'); importStatus.textContent = `Could not load this puzzle pack. ${reason.message || reason}`;
    } finally { importing = false; fileInput.disabled = false; fileInput.value = ''; renderResults(); }
  });
  find('#puzzle-show-examples').addEventListener('click', () => {
    if (opening || importing) return;
    const examples = onExamples();
    if (examples) { setLibrary(examples, { examples: true }); importStatus.classList.remove('error'); importStatus.textContent = 'Practice examples loaded.'; }
  });
  renderPieceFilters(); renderResults();
  setInterval(() => { if (getPracticeState().available) renderPractice(); }, 500);
  return { setLibrary, showMain, showLibrary, close, renderSession,
    get isOpen() { return menuActive; }, get activePuzzle() { return session?.id || null; } };
}
