import { Chess } from 'chess.js';
import { VariantGame, VARIANT, PIECE_VARIANT, CURRENT_VARIANT, isPieceVariant, SUPPORTED_VARIANTS, initVariantRules } from './variant-game';
import { pieceInfo, KNIGHT_LEVELS, KNIGHT_SLOTS, PIECE_LEVELS, PIECE_SLOTS, DEFAULT_PIECE_LEVELS, MAX_PIECE_BUDGET } from './piece-catalog';
import { setupFromLevels, loadInitialSetup } from './knight-setup';
import { pieceSetupFromLevels, loadPieceSetup } from './piece-setup';
import { PLAYABLE_LIBRARIES, DESIGN_OPTIONS, getDesignOptions, getPlayableProfile, isExperimentalVariant, pieceInfoForProfile, isGatedProfile } from './design-options';
import { designSetupFromChoices, loadDesignSetup, designSlots, designBudgetLimit } from './design-setup';
import { ChessClock, CLOCK_CONTROLS, formatClock } from './clock';
import { SAVE_KEY, MAX_PGN_SIZE, parsePgn, exportPgn, makeSave, parseSave } from './saved-games';
import { createWorkspaceTabs } from './workspace-tabs';
import { createBoardAnnotations } from './board-annotations';
import { createAppearancePreferences, renderPieceIcon } from './board-appearance';
import { getPieceGuide } from './piece-guide';
import { isEngineMode, canHumanMove, canRequestEngineMove } from './engine-play';
import { createPuzzleMenu } from './puzzle-menu';
import { createPuzzleSession } from './puzzle-session';
import { validatePuzzleSetup } from './puzzle-setup';
import puzzlePractice from './puzzle-practice';
import puzzleData from './puzzle-tactics-data';
import puzzleExamples from './puzzle-examples.json';

const { validatePuzzlePack, MAX_PACK_BYTES, validatePlayedLine } = puzzleData;
let puzzlePack = validatePuzzleSetup(validatePuzzlePack(puzzleExamples));
let puzzleMenu;
let puzzleSession = null;
let parkedGame = null;
let navigationPaused = false;
let puzzleFeedback = '';
let puzzleRequest = 0;
let puzzleSetupTimer = null;
const practice = puzzlePractice.createPuzzlePractice();

let game = new Chess();
const board = document.querySelector('#board');
const promotion = document.querySelector('#promotion');
const gateChoice = document.querySelector('#gate-choice');
const restart = document.querySelector('#restart');
let selected = null;
let flipped = false;
let pending = null;
let editingSetup = false;
let setupSquare = null;
let selectedDrop = null;
let inspectedSquare = null;
let inspectMode = false;
let pieceGuide = null;
let guideKey = null;
let guideRequest = 0;
let guideError = '';
let workspaceTabs;
let boardAnnotations;
let appearancePreferences;
let drawingMode = false;
const ALL_DESIGN_SLOTS = [...PIECE_SLOTS, { square: 'e1', color: 'w', family: 'king' }, { square: 'e8', color: 'b', family: 'king' }];
const side = color => color === 'w' ? 'White' : 'Black';
const opponent = document.querySelector('#opponent');
const humanSide = document.querySelector('#human-side');
const difficulty = document.querySelector('#difficulty');
const gameMode = document.querySelector('#game-mode');
const upgradeBudget = document.querySelector('#upgrade-budget');
const upgradeStatus = document.querySelector('#upgrade-status');
const upgradeSquares = KNIGHT_SLOTS.map(slot => slot.square);
const pieceBudget = document.querySelector('#piece-upgrade-budget');
const pieceStatus = document.querySelector('#piece-upgrade-status');
const pieceFamily = document.querySelector('#piece-family');
const experimentalBudget = document.querySelector('#experimental-budget');
const experimentalStatus = document.querySelector('#experimental-status');
const experimentalFamily = document.querySelector('#experimental-family');
const armyResetSettings = document.querySelector('#army-reset-settings');
const armyResetStatus = document.querySelector('#army-reset-status');
const experimentalOption = gameMode.querySelector('option[value=levelup-experimental]');
experimentalOption.replaceWith(...[...PLAYABLE_LIBRARIES].sort((a, b) => (b.generation || 0) - (a.generation || 0)
  || Number(Boolean(a.superseded)) - Number(Boolean(b.superseded)) || (b.edition || 0) - (a.edition || 0)).map(library => {
  const option = document.createElement('option');
  option.value = library.variant;
  option.textContent = `${library.generation ? `Version ${library.generation}` : 'Archive'} · ${library.name}`;
  return option;
}));
const designOptions = new Map(DESIGN_OPTIONS.map(option => [option.id, option]));
const currentDesignOption = id => getDesignOptions(game.variant).find(option => option.id === id) || designOptions.get(id);
const isExperimental = isExperimentalVariant;
const infoFor = type => game.profile ? pieceInfoForProfile(game.profile, type) : pieceInfo(type);
const shortPieceName = type => infoFor(type).name.replace(/, level \d+$/, '');
const designFor = type => game.profile?.definitionsByLetter[type];
const setupProfile = () => getPlayableProfile(gameMode.value);
const usesBoardSetup = () => Boolean(setupProfile()?.roles.reserveTypes?.length);
function designCosts(choices) {
  const spent = color => designSlots(setupProfile()).filter(slot => slot.color === color).reduce((total, slot) => total + (designOptions.get(choices[slot.square])?.level || 0), 0);
  return { white: spent('w'), black: spent('b') };
}
function displaySan(san) {
  if (!game.profile) return san;
  let display = san;
  const definition = /^[A-Z]/.test(san) && !/^O-O/.test(san) && designFor(san[0]?.toLowerCase());
  if (definition) display = `${({ pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'G' })[definition.family]}${definition.level}${san.slice(1)}`;
  if (isGatedProfile(game.profile)) display = display.replace(/\/([A-Z])([a-h][18])?([+#]?)$/, (match, type, square, check) => {
    const grant = designFor(type.toLowerCase());
    return grant ? `/G${grant.level}${square || ''}${check}` : match;
  });
  return display;
}
for (const family of [...Object.keys(PIECE_LEVELS), 'king']) {
  const group = document.createElement('div');
  group.className = 'experimental-choices';
  group.dataset.family = family;
  for (const slot of ALL_DESIGN_SLOTS.filter(slot => slot.family === family)) {
    const field = document.createElement('div');
    const label = document.createElement('label');
    const select = document.createElement('select');
    const description = document.createElement('p');
    select.id = `experimental-upgrade-${slot.square}`;
    label.htmlFor = select.id;
    label.textContent = `${side(slot.color)} ${slot.square} ${family}`;
    description.id = `experimental-description-${slot.square}`;
    description.className = 'design-description';
    select.setAttribute('aria-describedby', description.id);
    const standard = document.createElement('option');
    standard.value = '';
    standard.textContent = '0 · Standard';
    select.append(standard);
    for (const design of DESIGN_OPTIONS.filter(option => option.family === family && option.status !== 'retired')) {
      const option = document.createElement('option');
      option.value = design.id;
      const status = design.status === 'parked' ? 'parked reference' : design.status;
      option.textContent = `L${design.level} · ${design.name} · ${status}`;
      select.append(option);
    }
    select.onchange = updateSetup;
    field.append(label, select, description);
    group.append(field);
  }
  document.querySelector('#experimental-choices').append(group);
}
let selectedLibrary;
function refreshExperimentalOptions() {
  if (!isExperimental(gameMode.value) || selectedLibrary === gameMode.value) return;
  selectedLibrary = gameMode.value;
  const options = getDesignOptions(selectedLibrary);
  for (const slot of ALL_DESIGN_SLOTS) {
    const select = document.querySelector(`#experimental-upgrade-${slot.square}`);
    const previous = select.value;
    const standard = document.createElement('option');
    standard.value = '';
    standard.textContent = '0 · Standard';
    const candidates = options.filter(option => option.family === slot.family).map(design => {
      const option = document.createElement('option');
      option.value = design.id;
      option.textContent = `L${design.level} · ${design.name} · ${design.status === 'parked' ? 'parked reference' : design.status}`;
      return option;
    });
    select.replaceChildren(standard, ...candidates);
    select.value = candidates.some(option => option.value === previous) ? previous : '';
  }
}
function updateExperimentalFamily() {
  for (const group of document.querySelectorAll('.experimental-choices')) group.hidden = group.dataset.family !== experimentalFamily.value;
  for (const slot of ALL_DESIGN_SLOTS) {
    const design = designOptions.get(document.querySelector(`#experimental-upgrade-${slot.square}`).value);
    const description = document.querySelector(`#experimental-description-${slot.square}`);
    description.textContent = design ? `${design.description}${design.status === 'parked' ? ' Parked after balance screening; available as a playtest reference.' : ''}` : `Ordinary ${slot.family} movement.`;
    description.classList.toggle('parked-design', design?.status === 'parked');
  }
}
const familyRules = {
  pawn: ['Blue: jump 1 or 2 forward, or 3 from the initial region; capture one diagonal forward.', 'Orange: move or capture one forward or diagonally forward; initial two-step needs a clear path.', 'Purple: move along any clear rook line; capture along any clear bishop line. All pawn levels promote to Q/R/B/N on the last rank.'],
  knight: ['Blue: knight moves plus one empty orthogonal step.', 'Orange: knight moves plus a two-square sideways jump.', 'Purple: keep the knight and add a piece that moves or captures 1 or 2 orthogonally. Two-square moves jump. Extras start on b3/g3 or b6/g6.'],
  bishop: ['Blue: bishop moves plus one empty orthogonal step.', 'Orange: bishop moves plus capture-only knight jumps two squares forward and one sideways.', 'Purple: bishop moves plus vertical rook moves. Replaces the starting bishop.'],
  queen: ['Blue: normal queen moves plus quiet knight (1,2), camel (1,3), and zebra (2,3) jumps while on your home two ranks.', 'Orange: queen moves plus knight-shaped jumps into empty squares. Captures and attacks still follow queen lines.', 'Purple: queen moves plus knight jumps, including captures.'],
  rook: ['Blue: normal rook moves plus quiet two-square orthogonal jumps while on your home two ranks.', 'Orange: normal rook moves plus captures across exactly one intervening piece, in any rook direction.', 'Purple: normal rook moves plus jump-captures anywhere within two squares, including diagonals. These extra jumps require an enemy on the destination.', 'Upgraded rooks can castle with their royal king under the usual rules.'],
};
for (const family of Object.keys(PIECE_LEVELS)) {
  const group = document.createElement('div');
  group.className = 'settings-row piece-choices';
  group.dataset.family = family;
  for (const slot of PIECE_SLOTS.filter(slot => slot.family === family)) {
    const field = document.createElement('div');
    const label = document.createElement('label');
    const select = document.createElement('select');
    select.id = `piece-upgrade-${slot.square}`;
    label.htmlFor = select.id;
    label.textContent = `${side(slot.color)} ${slot.square} ${family}`;
    PIECE_LEVELS[family].forEach((type, level) => {
      if (!type) return;
      const option = document.createElement('option');
      option.value = String(level);
      option.textContent = `${level} · ${['Standard', 'Blue', 'Orange', 'Purple'][level]}`;
      option.selected = level === DEFAULT_PIECE_LEVELS[slot.square];
      select.append(option);
    });
    select.onchange = updateSetup;
    field.append(label, select);
    group.append(field);
  }
  document.querySelector('#piece-upgrade-choices').append(group);
}
function updateFamily() {
  for (const group of document.querySelectorAll('.piece-choices')) group.hidden = group.dataset.family !== pieceFamily.value;
  const list = document.querySelector('#piece-upgrade-rules');
  list.replaceChildren(...familyRules[pieceFamily.value].map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
}
let replacementGeneration = 0;
let buildingGame = false;
let activeBudget = 2;
function setupChoice() {
  if (isExperimental(gameMode.value)) {
    const choices = Object.fromEntries(designSlots(setupProfile()).map(slot => [slot.square, document.querySelector(`#experimental-upgrade-${slot.square}`).value]));
    return { choices, levels: choices, ...designCosts(choices), budget: Number(experimentalBudget.value) };
  }
  const current = isPieceVariant(gameMode.value);
  const slots = current ? PIECE_SLOTS : KNIGHT_SLOTS;
  const prefix = current ? 'piece-upgrade' : 'upgrade';
  const levels = Object.fromEntries(slots.map(slot => [slot.square, Number(document.querySelector(`#${prefix}-${slot.square}`).value)]));
  const cost = slot => pieceInfo((current ? PIECE_LEVELS[slot.family] : KNIGHT_LEVELS)[levels[slot.square]])?.cost || 0;
  const white = slots.filter(slot => slot.color === 'w').reduce((total, slot) => total + cost(slot), 0);
  const black = slots.filter(slot => slot.color === 'b').reduce((total, slot) => total + cost(slot), 0);
  return { levels, white, black, budget: Number((current ? pieceBudget : upgradeBudget).value) };
}
function updateSetup() {
  refreshExperimentalOptions();
  document.querySelector('#upgrade-settings').hidden = gameMode.value !== VARIANT;
  document.querySelector('#piece-upgrade-settings').hidden = !isPieceVariant(gameMode.value);
  document.querySelector('#experimental-settings').hidden = !isExperimental(gameMode.value);
  const boardSetup = usesBoardSetup();
  const gated = isGatedProfile(setupProfile());
  if (!boardSetup) {
    editingSetup = false;
    setupSquare = null;
  }
  document.querySelector('#setup-toolbar').hidden = !boardSetup;
  document.querySelector('#legacy-design-controls').hidden = boardSetup;
  document.querySelector('#king-grant-costs').hidden = !boardSetup;
  document.querySelector('#workshop-palette').hidden = !boardSetup;
  document.querySelector('#workshop-palette-help').hidden = !boardSetup;
  document.querySelector('#archive-palette').hidden = boardSetup;
  document.querySelector('#experimental-library-help').textContent = gated
    ? 'The launch roster combines all three board tiers with Vizier, Manticore and Chimera. Each Seirawan tier workshop offers all nine grants.'
    : boardSetup ? 'Each workshop shares Vanguard, Unicorn, Cruisader and Amazon, plus king grants. Other designs and prices are provisional.' : 'Choose named alternatives for the next game. Shared selections carry between libraries; unavailable choices reset.';
  document.querySelector('#king-grant-costs').textContent = gated
    ? 'King grants cost 1–9 points. Their colors are blue, green, yellow, orange, red, purple, bronze, silver and gold. Choose a Seirawan tier workshop to try all nine.'
    : 'King grants cost 1–9 points. Their colors run blue/green, yellow/orange, red/purple, then teal, gold and silver.';
  const experimentalLimit = designBudgetLimit(setupProfile());
  experimentalBudget.max = String(experimentalLimit);
  document.querySelector('label[for=experimental-budget]').textContent = `Budget per side (1–${experimentalLimit})`;
  document.querySelector('#experimental-help').textContent = gated
    ? 'Click a piece, choose an upgrade, then Start game. The royal king stays. A king purchase adds a guard to reserve. Develop an original back-rank piece, then choose whether to deploy the guard on its vacated square. Declining loses that square’s gate.'
    : boardSetup
    ? 'Click a piece, choose an upgrade, then Start game. King purchases grant a nonroyal reserve piece; the royal king stays. Drop on an empty square in your own half, without giving check. Captures do not refill reserves.'
    : 'Choices across all families apply to your next new game. Pair purchases cost their level once. Added pieces push your pawns forward within your half. Kings remain ordinary and royal.';
  armyResetSettings.hidden = !SUPPORTED_VARIANTS.includes(gameMode.value);
  armyResetStatus.textContent = '';
  const oldRules = gameMode.value === PIECE_VARIANT;
  const maxBudget = oldRules ? 39 : MAX_PIECE_BUDGET;
  pieceBudget.max = String(maxBudget);
  document.querySelector('label[for=piece-upgrade-budget]').textContent = `Budget per side (1–${maxBudget})`;
  for (const slot of PIECE_SLOTS) {
    const select = document.querySelector(`#piece-upgrade-${slot.square}`);
    select.disabled = oldRules && slot.family === 'rook';
    for (const option of select.options) option.disabled = oldRules && slot.family === 'queen' && option.value === '1';
    if (select.disabled || select.selectedOptions[0]?.disabled) select.value = '0';
  }
  pieceFamily.querySelector('option[value=rook]').disabled = oldRules;
  if (oldRules && pieceFamily.value === 'rook') pieceFamily.value = 'bishop';
  updateFamily();
  updateExperimentalFamily();
  const { white, black, budget } = setupChoice();
  const status = isExperimental(gameMode.value) ? experimentalStatus : isPieceVariant(gameMode.value) ? pieceStatus : upgradeStatus;
  const budgetLimit = isExperimental(gameMode.value) ? experimentalLimit : isPieceVariant(gameMode.value) ? maxBudget : 6;
  const validBudget = Number.isInteger(budget) && budget >= 1 && budget <= budgetLimit;
  const valid = validBudget && white <= budget && black <= budget;
  status.classList.toggle('error', !valid);
  status.textContent = !validBudget ? `Choose a whole-number budget from 1 to ${budgetLimit}.` : valid ? `White ${white}/${budget} · Black ${black}/${budget} upgrade points.` : `Budget exceeded: White ${white}/${budget} · Black ${black}/${budget}. Reduce upgrades before starting a new game.`;
  if (editingSetup) render();
  return !SUPPORTED_VARIANTS.includes(gameMode.value) || valid;
}

function clearArmySelections(color) {
  if (!SUPPORTED_VARIANTS.includes(gameMode.value)) return;
  const experimental = isExperimental(gameMode.value);
  const current = isPieceVariant(gameMode.value);
  const slots = experimental ? designSlots(setupProfile()) : current ? PIECE_SLOTS : KNIGHT_SLOTS;
  const prefix = experimental ? 'experimental-upgrade' : current ? 'piece-upgrade' : 'upgrade';
  for (const slot of slots.filter(slot => !color || slot.color === color)) {
    document.querySelector(`#${prefix}-${slot.square}`).value = experimental ? '' : '0';
  }
  updateSetup();
  armyResetStatus.textContent = `${color ? side(color) + ' upgrades' : 'Both armies’ upgrades'} cleared. Choose your army, then start a New game to reset the board.`;
}
document.querySelector('#clear-white-army').onclick = () => clearArmySelections('w');
document.querySelector('#clear-black-army').onclick = () => clearArmySelections('b');
document.querySelector('#clear-both-armies').onclick = () => clearArmySelections();

function setSetupEditing(value) {
  if (puzzleSession) return;
  editingSetup = value && usesBoardSetup();
  setupSquare = null;
  selected = null;
  selectedDrop = null;
  clearInspection();
  if (editingSetup) {
    drawingMode = false;
    boardAnnotations?.setDrawing(false);
    document.querySelector('#drawing-mode').setAttribute('aria-pressed', 'false');
    workspaceTabs?.show('setup');
    boardAnnotations?.clear();
    pauseClocks('Army setup. The current game is paused.');
    cancelEngine();
    if (isEngineMode(opponent.value)) engineMessage('Engine paused during army setup. Resume when ready.');
  }
  render();
}
document.querySelector('#setup-mode').onclick = () => {
  setSetupEditing(!editingSetup);
  if (!editingSetup) workspaceTabs?.show('game');
};

// A tall setup panel must scroll far enough to expose the board's bottom rank.
// Measure the entire column so toolbars, clocks and wrapping reserves count too.
const boardArea = document.querySelector('.board-area');
function updateBoardStickyOffset() {
  boardArea.style.setProperty('--board-sticky-top', `${Math.min(18, window.innerHeight - boardArea.offsetHeight - 18)}px`);
}
new ResizeObserver(updateBoardStickyOffset).observe(boardArea);
window.addEventListener('resize', updateBoardStickyOffset);
updateBoardStickyOffset();

function renderSetupPicker() {
  const panel = document.querySelector('#setup-picker');
  panel.hidden = !editingSetup || !setupSquare;
  const toolbar = document.querySelector('#setup-mode');
  toolbar.setAttribute('aria-pressed', String(editingSetup));
  toolbar.textContent = editingSetup ? 'Return to game' : 'Edit armies';
  document.querySelector('#setup-instructions').textContent = editingSetup ? 'Click a starting piece. Changes apply when you start a game.' : 'Edit your selections for the next game.';
  document.querySelector('#new-game').textContent = editingSetup ? 'Start game' : 'New game';
  document.querySelector('#board').classList.toggle('setup-board', editingSetup);
  document.querySelector('#save-game').disabled = editingSetup || Boolean(pending);
  if (!editingSetup) return;
  const slot = designSlots(setupProfile()).find(slot => slot.square === setupSquare);
  document.querySelector('#setup-piece-title').textContent = slot ? `${side(slot.color)} ${slot.family} · ${slot.square}` : 'Choose a piece';
  document.querySelector('#setup-picker-hint').textContent = slot?.family === 'king'
    ? isGatedProfile(setupProfile())
      ? 'Your royal king stays and keeps castling. Deploy the reserve guard as an original back-rank piece moves, or keep it for another gate. Castling can gate on the king’s or rook’s original square.'
      : 'Your royal king stays and keeps castling. The guard starts in reserve: drop on an empty square in your half, without giving check.'
    : slot ? 'Choose an upgrade or return this piece to standard.' : 'Click a starting piece on the board to see its upgrades.';
  const list = document.querySelector('#setup-upgrades');
  list.replaceChildren();
  if (!slot) return;
  const select = document.querySelector(`#experimental-upgrade-${slot.square}`);
  const primaryAccent = option => ['green', 'yellow', 'red'].includes(option.accent) ? 0 : 1;
  const choices = [{ id: '', level: 0, name: slot.family === 'king' ? 'No reserve grant' : `Standard ${slot.family}`, description: slot.family === 'king' ? 'Keep your ordinary royal king, without a reserve purchase.' : `Ordinary ${slot.family} movement.` }, ...getDesignOptions(gameMode.value).filter(option => option.family === slot.family).sort((a, b) => a.level - b.level || primaryAccent(a) - primaryAccent(b) || a.name.localeCompare(b.name))];
  for (const choice of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.upgradeId = choice.id;
    if (choice.accent) button.dataset.accent = choice.accent;
    button.className = 'upgrade-choice';
    button.setAttribute('aria-pressed', String(choice.id === select.value));
    const title = document.createElement('strong');
    title.textContent = `${choice.level ? `${choice.level} pt${choice.level === 1 ? '' : 's'} · ` : ''}${choice.name}`;
    const description = document.createElement('span');
    description.textContent = slot.family === 'king' ? choice.description.split(' It starts in reserve;')[0] : choice.description;
    const icon = document.createElement('span');
    const base = pieceInfo(({ pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' })[slot.family]);
    icon.className = `piece upgrade-icon ${slot.color === 'w' ? 'white-piece' : 'black-piece'}${choice.level ? ` upgraded ${choice.accent || ''}` : ''}`;
    renderPieceIcon(icon, { family: slot.family, color: slot.color, symbol: base.symbols[slot.color], level: choice.level });
    button.append(icon, title, description);
    button.onclick = () => {
      select.value = choice.id;
      updateSetup();
      document.querySelector('#setup-upgrades').querySelector(`[data-upgrade-id="${choice.id}"]`)?.focus({ preventScroll: true });
    };
    list.append(button);
  }
}

function setupPieceAt(square) {
  const slot = ALL_DESIGN_SLOTS.find(slot => slot.square === square);
  if (!slot) return undefined;
  const profile = setupProfile();
  const id = document.querySelector(`#experimental-upgrade-${square}`).value;
  const allocation = profile.registry.allocations.find(item => item.id === id);
  const type = allocation?.letter || ({ pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' })[slot.family];
  return { color: slot.color, type };
}

function renderPockets() {
  const pockets = game.pockets?.();
  const gated = isGatedProfile(game.profile);
  for (const [id, color] of [['pocket-top', flipped ? 'w' : 'b'], ['pocket-bottom', flipped ? 'b' : 'w']]) {
    const container = document.querySelector(`#${id}`);
    container.replaceChildren();
    container.hidden = editingSetup || !game.profile?.roles.reserveTypes?.length;
    container.setAttribute('aria-label', `${side(color)} reserves`);
    if (container.hidden) continue;
    const label = document.createElement('span');
    label.textContent = `${side(color)} ${gated ? 'gate reserve' : 'reserve'}`;
    label.className = 'pocket-label';
    container.append(label);
    const entries = pockets?.[color] || [];
    if (!entries.length) {
      const empty = document.createElement('span');
      empty.textContent = 'Empty';
      empty.className = 'pocket-empty';
      container.append(empty);
    }
    for (const entry of entries) {
      const info = infoFor(entry.type);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pocket-piece';
      button.dataset.pocketColor = color;
      button.dataset.pocketType = entry.type;
      button.dataset.accent = info.accent;
      button.setAttribute('aria-label', `${side(color)} ${info.name}, ${entry.count} in reserve`);
      button.setAttribute('aria-pressed', String(selectedDrop === entry.type && color === game.turn()));
      button.title = gated ? `${info.description} Select this grant to highlight pieces that can deploy it while developing.` : info.description;
      const icon = document.createElement('span');
      icon.className = `piece pocket-icon ${color === 'w' ? 'white-piece' : 'black-piece'} upgraded ${info.accent}`;
      renderPieceIcon(icon, { ...info, color, symbol: info.symbols[color] });
      const caption = document.createElement('span');
      caption.textContent = ` ${info.name}${entry.count > 1 ? ` ×${entry.count}` : ''}`;
      button.append(icon, caption);
      button.disabled = color !== game.turn() || buildingGame || isFinished() || !canPlay() || engineBusy || Boolean(pending) || !mayHumanPlay() || inspectMode;
      button.onclick = () => {
        if (button.disabled) return;
        selected = null;
        clearInspection();
        selectedDrop = selectedDrop === entry.type ? null : entry.type;
        render();
      };
      container.append(button);
    }
  }
}

let connected = false;
let engineBusy = false;
let enginePaused = false;
let engineController = null;
let generation = 0;
let engineName = 'Fairy Stockfish';
let engineStepRequested = false;
let engineTimer = null;
let nextEngineAt = 0;
const clock = new ChessClock();
const timeControl = document.querySelector('#time-control');
const clockTop = document.querySelector('#black-clock');
const clockBottom = document.querySelector('#white-clock');
const clockToggle = document.querySelector('#clock-toggle');
let clockNotice = '';
let handledFlag = null;

const isTimed = () => clock.control !== 'none';
const isFinished = () => game.isGameOver() || Boolean(clock.expired);
const canPlay = () => !isTimed() || clock.running;
const mayHumanPlay = () => !navigationPaused && (puzzleSession ? puzzleSession.state().canMove && !practice.state().paused : canHumanMove(opponent.value, game.turn(), humanSide.value));

function timeoutResult() {
  if (!clock.expired) return null;
  const winner = clock.expired === 'w' ? 'b' : 'w';
  const canMate = game.board().flat().some(piece => piece?.color === winner && piece.type !== 'k') || Boolean(game.pockets?.()[winner]?.length);
  return canMate ? { result: winner === 'w' ? '1-0' : '0-1', status: `${side(winner)} wins on time` } : { result: '1/2-1/2', status: 'Draw on time: opponent has only a king' };
}
function updateClocks() {
  for (const [element, color] of [[clockTop, flipped ? 'w' : 'b'], [clockBottom, flipped ? 'b' : 'w']]) {
    element.id = `${color === 'w' ? 'white' : 'black'}-clock`;
    element.hidden = !isTimed();
    element.textContent = formatClock(clock.remaining[color]);
    element.setAttribute('aria-label', `${side(color)} clock`);
    element.classList.toggle('active', clock.running && clock.active === color);
    element.classList.toggle('flagged', clock.expired === color);
  }
  clockToggle.disabled = editingSetup || !isTimed() || isFinished();
  clockToggle.textContent = clock.running ? 'Pause clock' : clock.started ? 'Resume clock' : 'Start clock';
  const message = !isTimed() ? 'Untimed. No time limit.' : clock.expired ? 'Clock finished.' : game.isGameOver() ? 'Game finished. Clocks stopped.' : clock.running ? `${side(clock.active)} clock running (${CLOCK_CONTROLS[clock.control].label}).` : clockNotice || (clock.started ? 'Clocks paused. Resume clock to continue.' : 'Ready. Start clock to begin.');
  const status = document.querySelector('#clock-status');
  const text = message + (timeControl.value !== clock.control ? ' New selection applies to the next game.' : '');
  if (status.textContent !== text) status.textContent = text;
}
function settleClock() {
  clock.tick();
  if (!clock.expired) handledFlag = null;
  if (clock.expired && handledFlag !== clock.expired) {
    handledFlag = clock.expired;
    cancelEngine();
    selected = null;
    pending = null;
    promotion.close();
    gateChoice.close();
    const outcome = timeoutResult();
    game.setHeader('Result', outcome.result);
    game.setHeader('Termination', 'time forfeit');
    if (isEngineMode(opponent.value)) engineMessage('Game finished on time.');
    render();
  }
  updateClocks();
  return !clock.expired;
}
function pauseClocks(message = '') {
  settleClock();
  clock.pause();
  clockNotice = message;
  updateClocks();
}


function playMove(move) {
  if (puzzleSession) {
    const result = puzzleSession.tryMove(move);
    practice.event('move', { request: move, accepted: result.accepted, reason: result.reason || null,
      played: result.moves.map(row => ({ uci: puzzleData.uciOf(row), san: row.san, color: row.color })) });
    if (result.state.status === 'solved') finishPracticeAttempt('solved');
    puzzleFeedback = result.accepted ? '' : result.reason || 'Try another move for this puzzle’s goal.';
    selected = null;
    selectedDrop = null;
    boardAnnotations?.clear();
    clearInspection();
    return result.accepted ? result.moves[0] : null;
  }
  if (!settleClock() || !canPlay()) return null;
  const color = game.turn();
  const result = game.move(move);
  if (!clock.completeMove(color, game.turn(), game.isGameOver())) {
    game.undo();
    // completeMove can detect a flag between validating and committing the move.
    cancelEngine();
    selected = null;
    pending = null;
    promotion.close();
    gateChoice.close();
    const outcome = timeoutResult();
    handledFlag = clock.expired;
    if (outcome) { game.setHeader('Result', outcome.result); game.setHeader('Termination', 'time forfeit'); }
    render();
    return null;
  }
  game.setHeader('Result', '*');
  game.removeHeader('Termination');
  boardAnnotations?.clear();
  clearInspection();
  return result;
}

function chooseGate(moves, square) {
  pending = { kind: 'gate', square };
  const options = document.querySelector('#gate-options');
  options.replaceChildren();
  for (const move of moves) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.gateUci = move.uci;
    const title = document.createElement('strong');
    const description = document.createElement('span');
    if (move.gate) {
      const info = infoFor(move.gate);
      title.textContent = `Deploy ${shortPieceName(move.gate)} on ${move.gateSquare}`;
      description.textContent = `${/^O-O/.test(move.san) ? 'Castle' : 'Develop'} and place your guard on ${move.gateSquare} in the same turn.`;
      button.dataset.accent = info.accent;
    } else {
      title.textContent = 'Move without deploying';
      description.textContent = 'Keep the guard in reserve. Gates spent by this move are lost.';
    }
    button.append(title, description);
    button.onclick = () => {
      if (!pending || pending.kind !== 'gate') return;
      pending = null;
      gateChoice.close();
      playMove({ uci: move.uci });
      selected = null;
      selectedDrop = null;
      render(square);
    };
    options.append(button);
  }
  render(square);
  if (pending?.kind === 'gate' && !isFinished()) gateChoice.showModal();
}

function clearInspection() {
  inspectedSquare = null;
  pieceGuide = null;
  guideKey = null;
  guideError = '';
  guideRequest++;
}

function requestPieceGuide(square) {
  if (!square || editingSetup || !game.get(square)) return;
  const fen = game.fen();
  const key = `${game.variant || 'chess'}|${fen}|${square}`;
  if (guideKey === key) return;
  guideKey = key;
  pieceGuide = null;
  guideError = '';
  const request = ++guideRequest;
  void getPieceGuide(game, { square }).then(guide => {
    if (request !== guideRequest || game.fen() !== fen || guideKey !== key) return;
    pieceGuide = guide;
    render();
  }).catch(error => {
    if (request !== guideRequest || guideKey !== key) return;
    guideError = `Piece guide unavailable: ${error.message}`;
    render();
  });
}

function engineMessage(message) {
  document.querySelector('#engine-status').textContent = message;
  updateEngineButtons();
}

function updateEngineButtons() {
  const blocked = Boolean(puzzleSession) || navigationPaused || engineBusy || editingSetup || buildingGame || isFinished() || Boolean(pending);
  document.querySelector('#engine-retry').disabled = blocked || opponent.value === 'selfplay' && connected && !enginePaused;
  document.querySelector('#engine-retry').textContent = opponent.value === 'selfplay' ? (connected ? 'Start / Resume' : 'Connect and start') : connected ? 'Resume engine' : 'Connect engine';
  document.querySelector('#engine-cancel').disabled = !engineBusy && (enginePaused || !connected || isFinished());
  const step = document.querySelector('#engine-step');
  step.hidden = opponent.value !== 'selfplay';
  step.disabled = blocked || opponent.value === 'selfplay' && connected && !enginePaused;
}

function cancelEngine() {
  generation++;
  engineController?.abort();
  engineController = null;
  engineBusy = false;
  enginePaused = true;
  engineStepRequested = false;
  clearTimeout(engineTimer);
  engineTimer = null;
  nextEngineAt = 0;
  selectedDrop = null;
}

function pauseForMenu() {
  practice.pause('menu');
  navigationPaused = true;
  cancelEngine();
  pauseClocks('Game paused. Resume the clock when ready.');
  selected = null;
  selectedDrop = null;
  clearInspection();
  render();
}

function cancelPuzzleSetupPlayback() {
  clearTimeout(puzzleSetupTimer);
  puzzleSetupTimer = null;
  practice.resume('setup-move');
}

function schedulePuzzleSetupPlayback(session, request) {
  if (!session.state().setupPending) return;
  practice.pause('setup-move');
  puzzleSetupTimer = setTimeout(() => {
    puzzleSetupTimer = null;
    if (request !== puzzleRequest || session !== puzzleSession) return;
    try {
      session.playSetupMove();
      practice.resume('setup-move');
      render();
    } catch (error) {
      practice.resume('setup-move');
      puzzleFeedback = error.message;
      render();
    }
  }, 650);
}

async function startPuzzle(puzzle) {
  if (buildingGame || pending) throw new Error('Finish the current board action before opening a puzzle.');
  const request = ++puzzleRequest;
  practice.pause('loading');
  let next;
  try { next = await createPuzzleSession(puzzlePack, puzzle.id); }
  catch (error) {
    if (request === puzzleRequest && puzzleSession?.state().setupPending) {
      clearTimeout(puzzleSetupTimer);
      schedulePuzzleSetupPlayback(puzzleSession, request);
    }
    throw error;
  }
  finally { practice.resume('loading'); }
  if (request !== puzzleRequest) { next.dispose(); return; }
  cancelPuzzleSetupPlayback();
  cancelEngine();
  if (!parkedGame) parkedGame = { game, clock: clock.snapshot(), flipped, editingSetup,
    tab: workspaceTabs.active, clockNotice, inspectMode };
  puzzleSession?.dispose();
  puzzleSession = next;
  game = next.game;
  editingSetup = false;
  setupSquare = null;
  selected = null;
  selectedDrop = null;
  inspectMode = false;
  clearInspection();
  drawingMode = false;
  boardAnnotations?.setDrawing(false);
  document.querySelector('#drawing-mode').setAttribute('aria-pressed', 'false');
  boardAnnotations?.clear();
  flipped = puzzle.solverColor === 'b';
  clock.reset('none', game.turn());
  handledFlag = null;
  puzzleFeedback = '';
  navigationPaused = false;
  if (next.state().setupPending) practice.pause('setup-move');
  practice.begin(puzzle);
  practice.resume('menu');
  workspaceTabs.show('game');
  render();
  schedulePuzzleSetupPlayback(next, request);
  document.querySelector('#board').scrollIntoView({ block: 'nearest' });
}

function leavePuzzle() {
  if (!puzzleSession || !parkedGame) return;
  practice.end('return-to-game');
  puzzleRequest++;
  cancelPuzzleSetupPlayback();
  puzzleSession.dispose();
  puzzleSession = null;
  const previous = parkedGame;
  parkedGame = null;
  game = previous.game;
  flipped = previous.flipped;
  editingSetup = previous.editingSetup;
  inspectMode = previous.inspectMode;
  clock.restore(previous.clock, game.history().length);
  clockNotice = 'Game restored. Resume the clock when ready.';
  selected = null;
  selectedDrop = null;
  clearInspection();
  boardAnnotations?.clear();
  puzzleFeedback = '';
  navigationPaused = false;
  render();
  workspaceTabs.show(previous.tab);
  if (isEngineMode(opponent.value)) engineMessage('Game restored. Engine paused; resume when ready.');
}

async function retryPuzzle() {
  const current = puzzleSession, request = ++puzzleRequest;
  if (!current) return;
  cancelPuzzleSetupPlayback();
  practice.event('retry');
  practice.finish('retry');
  try {
    await current.retry();
    if (request !== puzzleRequest || current !== puzzleSession) return;
    if (current.state().setupPending) practice.pause('setup-move');
    practice.begin(current.puzzle);
    game = current.game;
    selected = null;
    selectedDrop = null;
    clearInspection();
    boardAnnotations?.clear();
    puzzleFeedback = '';
    render();
    schedulePuzzleSetupPlayback(current, request);
  } catch (error) {
    if (current === puzzleSession) { puzzleFeedback = error.message; render(); }
  }
}

function selectPuzzlePack(incoming) {
  // A rejected policy or line must leave both the current pack and game intact.
  validatePuzzleSetup(incoming);
  for (const puzzle of incoming.puzzles) validatePlayedLine(puzzle);
  practice.end('pack-changed');
  const paused = navigationPaused;
  if (puzzleSession) leavePuzzle();
  puzzlePack = incoming;
  navigationPaused = paused;
  return incoming;
}

function importPuzzlePack(text) {
  if (typeof text !== 'string' || text.length > MAX_PACK_BYTES) throw new Error('Choose a puzzle pack up to 20 MB.');
  // Validate first: a failed import must preserve the current pack/session.
  return selectPuzzlePack(validatePuzzlePack(text));
}

function finishPracticeAttempt(outcome) {
  const state = practice.state(), id = state.currentPuzzleId;
  practice.finish(outcome);
  if (id && id === state.sequenceIds.at(-1)) practice.end('completed');
}
function exportPractice() {
  const data = practice.export(); if (!data) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url;
  link.download = `puzzle-practice-${data.startedAt.replace(/[:.]/g, '-')}.json`;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderPuzzleWorkspace() {
  const active = Boolean(puzzleSession);
  document.body.classList.toggle('puzzle-active', active);
  for (const name of ['setup', 'files']) {
    const tab = document.querySelector(`#panel-tab-${name}`);
    tab.disabled = active;
    tab.hidden = active;
    document.querySelector(`#panel-${name}`).inert = active;
  }
  document.querySelector('#setup-toolbar').hidden = active || !usesBoardSetup();
  document.querySelector('#undo').hidden = active;
  document.querySelector('#new-game').hidden = active;
  document.querySelector('.clock-controls').hidden = active;
  updateEngineConfiguration();
  if (active) document.querySelector('#engine-settings').hidden = true;
  puzzleMenu?.renderSession(active ? { ...puzzleSession.state(), message: puzzleFeedback } : null);
}

async function engineFetch(route, options = {}) {
  if (location.protocol === 'file:' || !/^https?:$/.test(location.protocol)) throw new Error('Engine play needs npm.cmd start. Open the address printed in your terminal.');
  const response = await fetch(route, { ...options, signal: engineController.signal });
  const data = await response.json().catch(() => { throw new Error('Engine bridge unavailable. Open the address printed by npm.cmd start.'); });
  if (!response.ok) throw new Error(data.error || 'Engine bridge unavailable.');
  return data;
}

async function connectEngine({ run = opponent.value !== 'selfplay', step = false } = {}) {
  cancelEngine();
  connected = false;
  enginePaused = !run;
  engineBusy = true;
  engineController = new AbortController();
  const request = generation;
  engineMessage('Connecting to Fairy Stockfish…');
  try {
    const data = await engineFetch('/api/engine/status');
    if (request !== generation) return;
    engineName = data.name;
    connected = true;
    engineBusy = false;
    engineStepRequested = step;
    engineMessage(opponent.value === 'selfplay' && !run && !step ? 'Stockfish self-play ready. Press Start or One move.' : `${engineName} connected.`);
    render();
  } catch (error) {
    if (request !== generation) return;
    engineBusy = false;
    enginePaused = true;
    pauseClocks('Engine connection failed. Clocks paused.');
    engineMessage(error.message === 'Failed to fetch' ? 'Cannot reach the engine bridge. Run npm.cmd start and open its printed address.' : error.message);
  }
}

async function maybeEngineMove() {
  if (buildingGame || puzzleSession || navigationPaused) return;
  if (!canRequestEngineMove({ opponent: opponent.value, turn: game.turn(), humanSide: humanSide.value,
    connected, busy: engineBusy, paused: enginePaused, pending: Boolean(pending), editingSetup,
    finished: isFinished(), canPlay: canPlay(), stepRequested: engineStepRequested })) return;
  if (opponent.value === 'selfplay' && !engineStepRequested && !isTimed() && Date.now() < nextEngineAt) {
    if (!engineTimer) engineTimer = setTimeout(() => { engineTimer = null; void maybeEngineMove(); }, nextEngineAt - Date.now());
    return;
  }
  const stepping = engineStepRequested;
  engineStepRequested = false;
  engineBusy = true;
  engineController = new AbortController();
  const request = generation;
  const fen = game.fen();
  engineMessage(`${side(game.turn())} · ${engineName} is thinking…`);
  try {
    const data = await engineFetch('/api/engine/move', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen, difficulty: difficulty.value, variant: game.variant || 'chess', ...(game.profile ? { profileHash: game.profile.hash, registryHash: game.profile.registryHash } : {}) }),
    });
    if (request !== generation || game.fen() !== fen) return;
    const validMove = isGatedProfile(game.profile)
      ? typeof data.move === 'string' && /^[a-h][1-8][a-h][1-8][a-z]?$/.test(data.move)
        && game.moves({ verbose: true }).some(move => move.uci === data.move)
      : typeof data.move === 'string' && /^(?:[a-h][1-8][a-h][1-8][qrbn]?|[A-Za-z]@[a-h][1-8])$/.test(data.move);
    if (!validMove) throw new Error('Engine returned an invalid move.');
    const move = isGatedProfile(game.profile) ? { uci: data.move }
      : data.move[1] === '@' ? { drop: data.move[0].toLowerCase(), to: data.move.slice(2) }
        : { from: data.move.slice(0, 2), to: data.move.slice(2, 4), promotion: data.move[4] };
    if (!playMove(move)) return;
    engineBusy = false;
    if (stepping) {
      enginePaused = true;
      pauseClocks('One engine move completed. Clocks paused.');
    }
    nextEngineAt = opponent.value === 'selfplay' ? Date.now() + 250 : 0;
    engineMessage(isFinished() ? 'Game finished.' : opponent.value === 'selfplay'
      ? stepping ? 'One move completed. Self-play paused.' : 'Self-play running. Pause to review or undo.'
      : `${engineName} connected. Your move.`);
    render();
  } catch (error) {
    if (request !== generation) return;
    engineBusy = false;
    enginePaused = true;
    pauseClocks('Engine error. Clocks paused.');
    engineMessage(`Engine paused: ${error.message}`);
  }
}

function updateEngineConfiguration() {
  const active = isEngineMode(opponent.value);
  document.querySelector('#engine-settings').hidden = !active;
  document.querySelector('#engine-configuration').hidden = !active;
  document.querySelector('#human-side-field').hidden = opponent.value === 'selfplay';
  document.querySelector('#engine-step').hidden = opponent.value !== 'selfplay';
}

function beginEngine(step = false) {
  if (puzzleSession || navigationPaused || editingSetup || buildingGame || engineBusy || pending || isFinished() || !isEngineMode(opponent.value)) return;
  if (opponent.value === 'selfplay' && isTimed() && !clock.running) {
    clockNotice = '';
    clock.start(game.turn());
  }
  if (!connected) void connectEngine({ run: !step, step });
  else {
    enginePaused = step;
    engineStepRequested = step;
    engineMessage(step ? 'Playing one engine move…' : isTimed() && !clock.running ? 'Engine ready. Start or resume clock to continue.' : `${engineName} connected.`);
    render();
  }
}


function render(focusSquare) {
  if (!focusSquare && document.activeElement?.closest('#board')) focusSquare = document.activeElement.closest('[data-square]')?.dataset.square;
  renderSetupPicker();
  renderPockets();
  const files = [...'abcdefgh'];
  const ranks = [...'87654321'];
  if (flipped) { files.reverse(); ranks.reverse(); }
  const mayMove = !editingSetup && !inspectMode && !engineBusy && !pending && mayHumanPlay() && !isFinished() && canPlay();
  const choosingGateSource = Boolean(selectedDrop && isGatedProfile(game.profile));
  const eligibleGateSources = new Set(mayMove && choosingGateSource
    ? game.moves({ verbose: true }).filter(move => move.gate === selectedDrop).map(move => move.from) : []);
  const legal = !mayMove || choosingGateSource ? [] : selectedDrop ? game.moves({ drop: selectedDrop, verbose: true }) : selected ? game.moves({ square: selected, verbose: true }) : [];
  const guideSquare = editingSetup ? null : inspectedSquare || selected;
  if (guideSquare) requestPieceGuide(guideSquare);
  const quietGuide = new Set(inspectMode ? pieceGuide?.quiet || [] : legal.filter(move => !move.captured).map(move => move.to));
  const captureGuide = new Set(inspectMode ? pieceGuide?.capture || [] : legal.filter(move => move.captured).map(move => move.to));
  const jumpQuiet = new Set((inspectMode ? pieceGuide?.jumpQuiet : pieceGuide?.legalJumpQuiet) || []);
  const jumpCapture = new Set((inspectMode ? pieceGuide?.jumpCapture : pieceGuide?.legalJumpCapture) || []);
  const fullHistory = game.history({ verbose: true });
  const history = fullHistory.slice(puzzleSession ? puzzleSession.puzzle.initialMoves.length : 0);
  const last = history.at(-1) || (puzzleSession?.puzzle.setupMove && !puzzleSession.state().setupPending ? fullHistory.at(-1) : null);
  const displayProfile = editingSetup ? setupProfile() : game.profile;
  const displayInfo = type => displayProfile ? pieceInfoForProfile(displayProfile, type) : pieceInfo(type);
  board.classList.toggle('experimental-board', Boolean(displayProfile));
  board.classList.toggle('inspect-board', inspectMode && !editingSetup);
  document.querySelector('.guide-key').dataset.mode = inspectMode ? 'abilities' : 'legal';
  document.querySelector('.history-panel .panel-heading > span').textContent = game.profile ? 'PIECE · LEVEL' : 'SAN';
  board.replaceChildren();
  ranks.forEach((rank, row) => files.forEach((file, col) => {
    const square = file + rank;
    const piece = editingSetup ? setupPieceAt(square) : game.get(square);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'square ' + ((file.charCodeAt(0) - 97 + Number(rank)) % 2 === 0 ? 'dark' : 'light');
    button.dataset.square = square;
    button.dataset.legal = String(legal.some(move => move.to === square));
    button.dataset.quiet = String(quietGuide.has(square));
    button.dataset.capture = String(captureGuide.has(square));
    button.dataset.gateEligible = String(eligibleGateSources.has(square));
    const jumps = quietGuide.has(square) && jumpQuiet.has(square) || captureGuide.has(square) && jumpCapture.has(square);
    button.dataset.jump = String(jumps);
    button.setAttribute('aria-label', `${square}${piece ? ` ${side(piece.color)} ${displayInfo(piece.type).name}` : ' empty'}`);
    button.setAttribute('aria-pressed', String((editingSetup ? setupSquare : guideSquare) === square));
    if ((editingSetup ? setupSquare : guideSquare) === square) button.classList.add('selected');
    if (!editingSetup && last && [last.from, last.to].includes(square)) button.classList.add('last-move');
    if (!editingSetup && piece?.type === 'k' && piece.color === game.turn() && game.isCheck()) button.classList.add('check');
    if (piece) {
      const icon = document.createElement('span');
      const info = displayInfo(piece.type);
      const definition = displayProfile?.definitionsByLetter[piece.type];
      if (definition) {
        button.dataset.designId = definition.id;
        button.title = `${info.name}. ${info.description || ''}`;
      }
      icon.className = `piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}${info.level ? ` upgraded ${info.accent}` : ''}`;
      icon.textContent = info.symbols[piece.color];
      renderPieceIcon(icon, { ...info, color: piece.color, symbol: info.symbols[piece.color] });
      button.append(icon);
      if (info.level) {
        const badge = document.createElement('span');
        badge.className = `piece-level ${info.accent}`;
        badge.textContent = `L${info.level}`;
        button.append(badge);
      }
    }
    const legalQuiet = legal.some(move => move.to === square && !move.captured);
    const legalCapture = legal.some(move => move.to === square && move.captured);
    if (quietGuide.has(square) && (inspectMode || !piece)) {
      const marker = document.createElement('span');
      marker.className = 'move-marker ability-move-marker';
      marker.dataset.playable = String(legalQuiet);
      button.append(marker);
    }
    if (captureGuide.has(square)) {
      const marker = document.createElement('span');
      marker.className = `ability-capture-marker${!inspectMode ? ' capture-marker legal-capture-marker' : ''}${!inspectMode && (piece || legalCapture) ? ' occupied-capture' : ''}`;
      marker.dataset.playable = String(legalCapture);
      button.append(marker);
    }
    if (jumps) {
      const marker = document.createElement('span');
      marker.className = 'jump-indicator';
      marker.textContent = '↷';
      marker.title = 'Jump or hop: crosses intervening pieces. Hops still need a hurdle.';
      marker.setAttribute('aria-hidden', 'true');
      button.append(marker);
    }
    for (const [show, value, position] of [[col === 0, rank, 'rank'], [row === 7, file, 'file']]) {
      if (!show) continue;
      const label = document.createElement('span');
      label.className = `coordinate ${position}`;
      label.textContent = value;
      button.append(label);
    }
    button.addEventListener('click', () => selectSquare(square));
    button.addEventListener('keydown', event => {
      const delta = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
      if (!delta) return;
      event.preventDefault();
      const target = files[col + delta[1]] + ranks[row + delta[0]];
      board.querySelector(`[data-square="${target}"]`)?.focus();
    });
    board.append(button);
  }));
  boardAnnotations?.render();
  let status = `${side(game.turn())} to move`;
  if (game.isCheckmate()) status = `${side(game.turn() === 'w' ? 'b' : 'w')} wins by checkmate`;
  else if (game.isStalemate()) status = 'Draw by stalemate';
  else if (game.isInsufficientMaterial()) status = 'Draw: insufficient material';
  else if (game.isThreefoldRepetition()) status = 'Draw by repetition';
  else if (game.isDraw()) status = 'Draw by fifty-move rule';
  else if (game.isCheck()) status += ' · Check';
  if (clock.expired) status = timeoutResult().status;
  if (editingSetup) status = 'Build your army';
  document.querySelector('#status').textContent = status;
  if (puzzleSession) document.querySelector('#status').textContent = puzzleSession.state().status === 'solved' ? 'Puzzle solved' : puzzleSession.state().status === 'revealed' ? 'Solution revealed' : puzzleSession.state().setupPending ? 'Watch the opponent move' : `${side(game.turn())} to move · Puzzle`;
  const selectedPiece = guideSquare ? game.get(guideSquare) : null;
  const selectedDesign = selectedPiece ? designFor(selectedPiece.type) : null;
  const description = selectedDesign ? ` ${currentDesignOption(selectedDesign.id)?.description || ''}` : '';
  document.querySelector('#hint').textContent = editingSetup ? 'Click a starting piece to choose an upgrade. Start game when both armies are ready.'
    : selectedPiece ? `${side(selectedPiece.color)} ${infoFor(selectedPiece.type).name} on ${guideSquare}.${description}`
      : puzzleSession && puzzleSession.state().setupPending ? 'The opponent moves first. Your puzzle starts after that move.'
        : puzzleSession && puzzleSession.state().status !== 'playing' ? 'Retry this puzzle or return to the puzzle library.'
        : isFinished() ? 'Start a new game or undo a move to keep playing.' : !canPlay() ? 'Start or resume the clock to continue playing.'
        : choosingGateSource ? eligibleGateSources.size
          ? `Select a highlighted original piece, then choose a destination and whether to deploy ${infoFor(selectedDrop).name}.`
          : `No legal development gate is available for ${infoFor(selectedDrop).name} right now. Your guard remains in reserve.`
        : selectedDrop ? `Drop your ${infoFor(selectedDrop).name} on a highlighted empty square in your half. The drop cannot give check.`
          : 'Select a piece for legal moves. Use Inspect pieces to explore either army’s movement patterns.';
  document.querySelector('#piece-guide-status').textContent = inspectMode
    ? guideError || (guideSquare && !pieceGuide ? 'Loading movement pattern…' : guideSquare
      ? 'Movement pattern: dots are moves; red rings are captures. Other pieces, check and pins are ignored. Hops still need a hurdle. No moves are played in Inspect.'
      : 'Inspect mode: select any piece to see its movement pattern without blockers.')
    : guideSquare && inspectedSquare ? 'Select a piece belonging to the side to move, or turn on Inspect pieces to explore this piece.'
      : 'Only legal moves are shown: gray dots for moves and gray rings for captures.';
  document.querySelector('#inspect-mode').setAttribute('aria-pressed', String(inspectMode));
  document.querySelector('#drawing-mode').disabled = editingSetup;
  document.querySelector('#undo').disabled = editingSetup || history.length === 0;
  document.querySelector('#top-player').textContent = flipped ? 'White pieces' : 'Black pieces';
  document.querySelector('#bottom-player').textContent = flipped ? 'Black pieces' : 'White pieces';
  const avatars = document.querySelectorAll('.avatar');
  avatars[0].classList.toggle('white-avatar', flipped);
  avatars[1].classList.toggle('white-avatar', !flipped);
  avatars[0].textContent = flipped ? '♙' : '♟';
  avatars[1].textContent = flipped ? '♟' : '♙';
  const list = document.querySelector('#history');
  list.replaceChildren();
  let item;
  for (const move of history) {
    if (move.color === 'w' || !item) {
      item = document.createElement('li');
      item.value = Number(move.before.split(' ')[5]);
      if (move.color === 'b') {
        const placeholder = document.createElement('span');
        placeholder.textContent = '…';
        item.append(placeholder);
      }
      list.append(item);
    }
    const text = document.createElement('span');
    text.textContent = displaySan(move.san);
    if (game.profile) {
      const info = infoFor(move.piece);
      const description = move.drop ? `${side(move.color)} drops ${info.name} on ${move.to}`
        : `${side(move.color)} ${info.name} from ${move.from} ${move.captured ? 'captures on' : 'to'} ${move.to}${move.gate ? ` and deploys ${shortPieceName(move.gate)} on ${move.gateSquare}` : ''}`;
      text.title = description;
      text.setAttribute('aria-label', description);
    }
    item.append(text);
  }
  document.querySelector('#empty-history').hidden = history.length > 0;
  document.querySelector('#empty-history').textContent = puzzleSession ? 'Your solution starts here.' : 'The opening is yours.';
  list.scrollTop = list.scrollHeight;
  if (focusSquare) board.querySelector(`[data-square="${focusSquare}"]`)?.focus({ preventScroll: true });
  if (puzzleSession) {
    const solver = puzzleSession.puzzle.solverColor;
    for (const [selector, color] of [['#top-player', flipped ? 'w' : 'b'], ['#bottom-player', flipped ? 'b' : 'w']]) {
      document.querySelector(selector).textContent = `${color === solver ? 'You' : 'Defense'} · ${side(color)}`;
    }
  } else if (isEngineMode(opponent.value)) {
    const topColor = flipped ? 'w' : 'b';
    const bottomColor = flipped ? 'b' : 'w';
    document.querySelector('#top-player').textContent = opponent.value !== 'selfplay' && topColor === humanSide.value ? `You · ${side(topColor)}` : `Fairy Stockfish · ${side(topColor)}`;
    document.querySelector('#bottom-player').textContent = opponent.value !== 'selfplay' && bottomColor === humanSide.value ? `You · ${side(bottomColor)}` : `Fairy Stockfish · ${side(bottomColor)}`;
  }
  document.querySelectorAll('.player .level').forEach((label, index) => {
    const color = index === 0 ? (flipped ? 'w' : 'b') : (flipped ? 'b' : 'w');
    if (editingSetup) {
      const draft = setupChoice();
      const spent = color === 'w' ? draft.white : draft.black;
      label.textContent = `${spent}/${draft.budget} POINTS`;
      label.title = `${side(color)} draft upgrade budget`;
      label.setAttribute('aria-label', `${side(color)} draft army: ${spent} of ${draft.budget} points`);
      return;
    }
    label.removeAttribute('aria-label');
    const counts = new Map();
    for (const piece of editingSetup ? ALL_DESIGN_SLOTS.map(slot => setupPieceAt(slot.square)) : game.board().flat()) {
      if (piece?.color !== color) continue;
      const info = displayInfo(piece.type);
      if (info.level) counts.set(info.level, (counts.get(info.level) || 0) + 1);
    }
    const levels = counts.size ? [...counts].sort(([a], [b]) => a - b).map(([level, count]) => `L${level} ×${count}`).join(' · ') : 'LEVEL 0';
    label.textContent = game.profile && counts.size ? `Units · ${levels}` : levels;
    label.title = game.profile ? 'Upgraded units remaining on the board. Purchase costs are shown in the setup budget.' : '';
  });
  updateClocks();
  updateEngineButtons();
  renderPuzzleWorkspace();
  void maybeEngineMove();
}

function selectSquare(square) {
  if (drawingMode) return;
  if (editingSetup) {
    setupSquare = designSlots(setupProfile()).some(slot => slot.square === square) ? square : null;
    render(square);
    return;
  }
  settleClock();
  if (buildingGame || pending) return;
  const movable = !inspectMode && !engineBusy && !isFinished() && canPlay()
    && mayHumanPlay();
  const moves = movable ? (selectedDrop ? isGatedProfile(game.profile) ? [] : game.moves({ drop: selectedDrop, verbose: true })
    : selected ? game.moves({ square: selected, verbose: true }) : []).filter(move => move.to === square) : [];
  if (moves.length) {
    if (moves.some(move => move.gate)) {
      chooseGate(moves, square);
      return;
    }
    if (moves.some(move => move.promotion)) {
      pending = { from: selected, to: square };
      const options = document.querySelector('#promotion-options');
      options.replaceChildren();
      for (const type of ['q', 'r', 'b', 'n']) {
        const button = document.createElement('button');
        const icon = document.createElement('span');
        icon.className = `piece promotion-icon ${game.turn() === 'w' ? 'white-piece' : 'black-piece'}`;
        renderPieceIcon(icon, { ...pieceInfo(type), color: game.turn(), symbol: pieceInfo(type).symbols[game.turn()] });
        button.append(icon);
        button.setAttribute('aria-label', `Promote to ${pieceInfo(type).name}`);
        button.onclick = () => { playMove({ ...pending, promotion: type }); pending = null; selected = null; promotion.close(); render(square); };
        options.append(button);
      }
      promotion.showModal();
      return;
    }
    playMove(selectedDrop ? { drop: selectedDrop, to: square } : { from: selected, to: square });
    selected = null;
    selectedDrop = null;
  } else {
    const piece = game.get(square);
    const alreadySelected = (inspectedSquare || selected) === square;
    clearInspection();
    selected = null;
    selectedDrop = null;
    if (piece && !alreadySelected) {
      if (movable && piece.color === game.turn()) selected = square;
      else inspectedSquare = square;
    }
  }
  render(square);
}

promotion.addEventListener('cancel', () => { pending = null; render(); });
gateChoice.addEventListener('cancel', () => { pending = null; render(); });
document.querySelector('#gate-cancel').onclick = () => {
  const square = pending?.square;
  pending = null;
  gateChoice.close();
  render(square);
};
document.querySelector('#undo').onclick = () => {
  if (puzzleSession) return;
  cancelEngine();
  pauseClocks();
  game.undo();
  if (!clock.undo()) clock.reset('none', game.turn());
  game.setHeader('Result', '*');
  if (opponent.value === 'engine' && game.turn() !== humanSide.value && game.history().length) { game.undo(); if (!clock.undo()) clock.reset('none', game.turn()); }
  game.removeHeader('Termination');
  clockNotice = 'Clocks paused after undo. Resume clock when ready.';
  selected = null;
  clearInspection();
  boardAnnotations?.clear();
  if (isEngineMode(opponent.value)) engineMessage('Engine paused after undo. Resume when ready.');
  render();
};
document.querySelector('#flip').onclick = () => { flipped = !flipped; render(); };
async function newGame() {
  if (puzzleSession) return;
  if (buildingGame || !updateSetup()) return;
  const request = ++replacementGeneration;
  const selectedMode = gameMode.value;
  const selectedTime = timeControl.value;
  const { levels, budget } = setupChoice();
  let next;
  buildingGame = true;
  document.querySelector('#new-game').disabled = true;
  try {
    if (SUPPORTED_VARIANTS.includes(selectedMode)) {
      const status = isExperimental(selectedMode) ? experimentalStatus : isPieceVariant(selectedMode) ? pieceStatus : upgradeStatus;
      status.textContent = 'Loading piece-upgrade rules…';
      await initVariantRules(selectedMode);
      const setup = isExperimental(selectedMode) ? designSetupFromChoices : isPieceVariant(selectedMode) ? pieceSetupFromLevels : setupFromLevels;
      next = new VariantGame(setup(levels, budget, isExperimental(selectedMode) ? getPlayableProfile(selectedMode) : undefined).fen, selectedMode);
    } else next = new Chess();
    if (request !== replacementGeneration) { next.dispose?.(); return; }
    cancelEngine();
    enginePaused = opponent.value === 'selfplay';
    game.dispose?.();
    game = next;
    editingSetup = false;
    setupSquare = null;
    selectedDrop = null;
    activeBudget = budget;
    clock.reset(selectedTime, game.turn());
    clockNotice = '';
    handledFlag = null;
    selected = null;
    clearInspection();
    boardAnnotations?.clear();
    pending = null;
    promotion.close();
    gateChoice.close();
    restart.close();
    updateSetup();
    if (isEngineMode(opponent.value)) engineMessage(opponent.value === 'selfplay' ? 'Self-play paused. Press Start or One move.' : connected ? `${engineName} connected.` : 'Connect the engine to begin.');
    workspaceTabs?.show('game');
    render();
  } catch (error) {
    if (next !== game) next?.dispose?.();
    const status = isExperimental(selectedMode) ? experimentalStatus : isPieceVariant(selectedMode) ? pieceStatus : upgradeStatus;
    status.textContent = `Could not start the upgrade game: ${error.message}`;
    status.classList.add('error');
    restart.close();
  } finally {
    buildingGame = false;
    document.querySelector('#new-game').disabled = false;
    render();
  }
}
document.querySelector('#new-game').onclick = () => {
  if (!updateSetup()) return;
  if (game.history().length || engineBusy || clock.started) restart.showModal(); else void newGame();
};
document.querySelector('#cancel-restart').onclick = () => { replacementGeneration++; restart.close(); updateSetup(); };
restart.addEventListener('cancel', () => { replacementGeneration++; updateSetup(); });
document.querySelector('#confirm-restart').onclick = newGame;
opponent.onchange = () => {
  pauseClocks();
  cancelEngine();
  selected = null;
  clearInspection();
  updateEngineConfiguration();
  if (isEngineMode(opponent.value)) {
    if (opponent.value === 'engine') flipped = humanSide.value === 'b';
    void connectEngine();
  }
  render();
};
humanSide.onchange = () => {
  pauseClocks();
  cancelEngine();
  enginePaused = false;
  selected = null;
  flipped = humanSide.value === 'b';
  if (!connected) void connectEngine();
  else engineMessage(`${engineName} connected.`);
  render();
};
difficulty.onchange = () => {
  pauseClocks();
  cancelEngine();
  enginePaused = opponent.value === 'selfplay';
  engineMessage(connected ? `${engineName} connected.` : 'Connect the engine to begin.');
  render();
};
document.querySelector('#engine-retry').onclick = () => beginEngine();
document.querySelector('#engine-step').onclick = () => beginEngine(true);
document.querySelector('#engine-cancel').onclick = () => {
  pauseClocks('Engine paused. Resume clock when ready.');
  cancelEngine();
  engineMessage('Engine paused. Resume when ready.');
};

const saveStatus = document.querySelector('#save-status');
const importDialog = document.querySelector('#import-dialog');
const replaceDialog = document.querySelector('#replace-dialog');
const pgnText = document.querySelector('#pgn-text');
const pgnFile = document.querySelector('#pgn-file');
const importError = document.querySelector('#import-error');
let replacement = null;
let fileGeneration = 0;

function refreshSaveAvailability() {
  try { document.querySelector('#load-game').disabled = !localStorage.getItem(SAVE_KEY); }
  catch { saveStatus.textContent = 'Browser storage is unavailable. Use PGN export for a backup.'; }
}
function applyGame(candidate) {
  cancelEngine();
  // Validation happens in a separate Chess instance before this mutates the board.
  replacementGeneration++;
  game.dispose?.();
  game = candidate.game;
  editingSetup = false;
  setupSquare = null;
  selectedDrop = null;
  clearInspection();
  boardAnnotations?.clear();
  gameMode.value = game.variant || 'chess';
  activeBudget = candidate.settings?.upgradeBudget || (isPieceVariant(game.variant) || isExperimental(game.variant) ? 6 : 2);
  if (isExperimental(game.variant)) {
    refreshExperimentalOptions();
    const choices = loadDesignSetup(game.getHeaders().FEN, game.profile);
    for (const slot of designSlots(game.profile)) document.querySelector(`#experimental-upgrade-${slot.square}`).value = choices[slot.square];
    if (!candidate.settings?.upgradeBudget) {
      // Study positions may exceed setup budgets. Keep them playable; the
      // pending next-game choices report their cost without rejecting import.
      const costs = designCosts(choices);
      activeBudget = Math.max(1, Math.min(designBudgetLimit(game.profile), Math.max(costs.white, costs.black)));
    }
    experimentalBudget.value = String(activeBudget);
  } else if (game.variant === VARIANT) {
    const levels = loadInitialSetup(game.getHeaders().FEN);
    for (const square of upgradeSquares) document.querySelector(`#upgrade-${square}`).value = String(levels[square]);
    if (!candidate.settings?.upgradeBudget) {
      const setup = setupFromLevels(levels, 6);
      activeBudget = Math.max(2, setup.white, setup.black);
    }
    upgradeBudget.value = String(activeBudget);
  } else if (isPieceVariant(game.variant)) {
    const levels = loadPieceSetup(game.getHeaders().FEN);
    for (const slot of PIECE_SLOTS) document.querySelector(`#piece-upgrade-${slot.square}`).value = String(levels[slot.square]);
    if (!candidate.settings?.upgradeBudget) {
      const setup = pieceSetupFromLevels(levels, MAX_PIECE_BUDGET);
      activeBudget = Math.max(6, setup.white, setup.black);
    }
    pieceBudget.value = String(activeBudget);
  }
  updateSetup();
  if (candidate.clock) clock.restore(candidate.clock, game.history().length);
  else clock.reset('none', game.turn());
  handledFlag = null;
  if (clock.expired) {
    const outcome = timeoutResult();
    game.setHeader('Result', outcome.result);
    game.setHeader('Termination', 'time forfeit');
    handledFlag = clock.expired;
  }
  timeControl.value = clock.control;
  clockNotice = 'Game loaded. Start or resume clock when ready.';
  selected = null;
  pending = null;
  promotion.close();
  gateChoice.close();
  restart.close();
  if (candidate.settings) {
    opponent.value = candidate.settings.opponent;
    humanSide.value = candidate.settings.humanSide;
    difficulty.value = candidate.settings.difficulty;
    flipped = candidate.settings.flipped;
  }
  updateEngineConfiguration();
  if (isEngineMode(opponent.value)) engineMessage('Game loaded. Engine paused; connect or resume when ready.');
  importDialog.close();
  replacement = null;
  saveStatus.textContent = 'Game loaded. The browser save slot has not changed.';
  render();
}
function proposeGame(candidate) {
  if (game.history().length || engineBusy || clock.started || pending || game.fen() !== new Chess().fen()) {
    replacement = candidate;
    importDialog.close();
    replaceDialog.showModal();
  } else applyGame(candidate);
}
document.querySelector('#save-game').onclick = () => {
  try {
    settleClock();
    let clockState = clock.snapshot();
    settleClock();
    if (clock.expired && !clockState.expired) clockState = clock.snapshot();
    const save = makeSave(game, { opponent: opponent.value, humanSide: humanSide.value, difficulty: difficulty.value, flipped, ...(SUPPORTED_VARIANTS.includes(game.variant) ? { upgradeBudget: activeBudget } : {}) }, clockState);
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    saveStatus.textContent = `Saved ${game.history().length} half-moves in this browser. Export PGN for a portable backup.`;
    refreshSaveAvailability();
  } catch { saveStatus.textContent = 'Could not save in this browser. Use PGN export instead.'; }
};
document.querySelector('#load-game').onclick = async () => {
  try {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) throw new Error('No saved game was found in this browser.');
    const request = ++replacementGeneration;
    const candidate = await parseSave(text);
    if (request !== replacementGeneration) { candidate.game.dispose?.(); return; }
    proposeGame(candidate);
  } catch (error) { saveStatus.textContent = error.message; }
};
document.querySelector('#export-pgn').onclick = () => {
  settleClock();
  const url = URL.createObjectURL(new Blob([exportPgn(game)], { type: 'application/x-chess-pgn;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'levelup-chess.pgn';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  saveStatus.textContent = 'PGN download requested. It includes the board and move history, not play settings.';
};
document.querySelector('#open-import').onclick = () => {
  fileGeneration++;
  pgnText.value = '';
  pgnFile.value = '';
  importError.textContent = '';
  importDialog.showModal();
};
document.querySelector('#cancel-import').onclick = () => { fileGeneration++; importDialog.close(); };
importDialog.addEventListener('cancel', () => { fileGeneration++; });
pgnFile.onchange = async () => {
  const request = ++fileGeneration;
  const file = pgnFile.files[0];
  if (!file) return;
  pgnText.value = '';
  if (file.size > MAX_PGN_SIZE) { importError.textContent = 'Choose a PGN file up to 256 KB.'; return; }
  try {
    const text = await file.text();
    if (request !== fileGeneration) return;
    pgnText.value = text;
    importError.textContent = '';
  } catch { if (request === fileGeneration) importError.textContent = 'The file could not be read. Try pasting its PGN instead.'; }
};
pgnText.addEventListener('input', () => { fileGeneration++; importError.textContent = ''; });
document.querySelector('#confirm-import').onclick = async () => {
  try {
    const request = ++fileGeneration;
    const boardRequest = ++replacementGeneration;
    const candidate = { game: await parsePgn(pgnText.value) };
    if (request !== fileGeneration || boardRequest !== replacementGeneration) { candidate.game.dispose?.(); return; }
    proposeGame(candidate);
  } catch (error) { importError.textContent = error.message; }
};
document.querySelector('#cancel-replace').onclick = () => { replacement?.game.dispose?.(); replacement = null; replaceDialog.close(); };
replaceDialog.addEventListener('cancel', () => { replacement?.game.dispose?.(); replacement = null; });
document.querySelector('#confirm-replace').onclick = () => {
  if (!replacement) return;
  const candidate = replacement;
  replaceDialog.close();
  applyGame(candidate);
};
timeControl.onchange = updateClocks;
clockToggle.onclick = () => {
  settleClock();
  if (editingSetup || isFinished() || !isTimed()) return;
  if (clock.running) {
    pauseClocks();
    cancelEngine();
    if (isEngineMode(opponent.value)) engineMessage('Engine paused with the clock.');
  } else {
    if (isEngineMode(opponent.value) && !connected) {
      clockNotice = 'Connect the engine before starting the clock.';
      updateClocks();
      return;
    }
    clockNotice = '';
    clock.start(game.turn());
    enginePaused = false;
  }
  selected = null;
  render();
};
setInterval(settleClock, 100);
gameMode.onchange = () => {
  updateSetup();
  setSetupEditing(usesBoardSetup());
  const library = PLAYABLE_LIBRARIES.find(library => library.variant === gameMode.value);
  if (editingSetup && library?.focusFamily === 'king') {
    setupSquare = 'e1';
    render();
  }
};
upgradeBudget.onchange = updateSetup;
pieceBudget.oninput = updateSetup;
pieceFamily.onchange = updateFamily;
experimentalBudget.oninput = updateSetup;
experimentalFamily.onchange = updateExperimentalFamily;
for (const square of upgradeSquares) document.querySelector(`#upgrade-${square}`).onchange = updateSetup;
workspaceTabs = createWorkspaceTabs(document);
puzzleMenu = createPuzzleMenu({
  onPause: pauseForMenu,
  onResume: () => { practice.resume('menu'); navigationPaused = false; render(); },
  onImport: importPuzzlePack,
  onExamples: () => selectPuzzlePack(validatePuzzlePack(puzzleExamples)),
  onStart: startPuzzle,
  onRetry: () => { void retryPuzzle(); },
  onHint: () => { if (practice.state().paused) return; const state = puzzleSession?.hint(); practice.event('hint', { text: state?.hint || '' }); puzzleFeedback = ''; render(); },
  onReveal: () => { if (practice.state().paused) return; practice.event('reveal'); puzzleFeedback = ''; puzzleSession?.reveal(); finishPracticeAttempt('revealed'); selected = null; selectedDrop = null; clearInspection(); boardAnnotations?.clear(); render(); },
  onLeave: leavePuzzle,
  getPracticeState: () => practice.state(),
  onPracticeStart: options => practice.start({ ...options, pack: puzzlePack }),
  onPracticePause: () => { if (practice.state().paused) practice.resume(); else practice.pause(); selected = null; selectedDrop = null; render(); },
  onPracticeEnd: reason => { practice.end(reason); render(); },
  onPracticeExport: exportPractice,
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) practice.pause('hidden'); else practice.resume('hidden');
  if (practice.state().active) render();
});
puzzleMenu.setLibrary(puzzlePack, { examples: true });
appearancePreferences = createAppearancePreferences({ document, onChange: () => {
  boardAnnotations?.render();
  render();
} });
boardAnnotations = createBoardAnnotations({
  stage: document.querySelector('#board-stage'), board,
  svg: document.querySelector('#board-annotations'),
  isFlipped: () => flipped,
  color: () => appearancePreferences.settings.annotationColor,
});
document.querySelector('#inspect-mode').onclick = () => {
  inspectMode = !inspectMode;
  selected = null;
  selectedDrop = null;
  clearInspection();
  render();
};
document.querySelector('#drawing-mode').onclick = () => {
  drawingMode = !drawingMode;
  boardAnnotations.setDrawing(drawingMode);
  document.querySelector('#drawing-mode').setAttribute('aria-pressed', String(drawingMode));
  if (drawingMode) { selected = null; selectedDrop = null; clearInspection(); render(); }
};
document.querySelector('#clear-annotations').onclick = () => boardAnnotations.clear();
document.querySelector('#setup-picker-close').onclick = () => {
  const square = setupSquare;
  setupSquare = null;
  render(square);
};
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  setupSquare = null;
  selected = null;
  selectedDrop = null;
  clearInspection();
  render();
});
updateEngineConfiguration();
updateFamily();
updateSetup();
refreshSaveAvailability();
render();
