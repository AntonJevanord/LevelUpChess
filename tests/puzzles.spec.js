const { test, expect } = require('@playwright/test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { Chess } = require('chess.js');
const examples = require('../src/puzzle-examples.json');
const materialExample = require('../tests-unit/fixtures/material-puzzle-pack.json');
const { pieceLabel, derivePuzzlePieces } = require('../src/puzzle-data');
const { inPanel } = require('./ui-panels');
const url = process.env.TEST_FILE_URL ? pathToFileURL(path.resolve(__dirname, '../index.html')).href : process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const square = (page, name) => page.locator(`[data-square="${name}"]`);
async function openLibrary(page) {
  await page.locator('#open-menu').click();
  await page.locator('#menu-puzzles').click();
  await expect(page.locator('#puzzle-library')).toBeVisible();
}
async function selectPiece(page, category, id) {
  const details = page.locator(`#puzzle-filter-${category}`).locator('..');
  if (!await details.evaluate(element => element.open)) await details.locator('summary').click();
  await page.locator(`#puzzle-filter-${category} label`).filter({ has: page.getByText(pieceLabel(id), { exact: true }) }).locator('input').check();
}
async function importPack(page, pack, name = 'practice.json') {
  await page.locator('#puzzle-pack-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('loaded');
}
function navigationPack() {
  const first = { ...structuredClone(examples.puzzles[0]), id: 'pack-z-first', title: 'First in the imported file' };
  const second = { ...structuredClone(materialExample.puzzles[0]), id: 'pack-a-second', title: 'Second in the imported file' };
  const third = { ...structuredClone(examples.puzzles[1]), id: 'pack-m-third', title: 'Third in the imported file' };
  return { ...structuredClone(examples), puzzles: [first, second, third] };
}
test.beforeEach(async ({ page }) => { await page.goto(url); });

test('main menu and puzzle browsing retain the current game and work on a narrow screen', async ({ page }) => {
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  await expect(page.locator('.puzzle-card')).toHaveCount(examples.puzzles.length);
  await expect(page.locator('.puzzle-card').first()).toHaveCSS('display', 'flex');
  await expect(page.locator('.puzzle-game-cards').first()).toHaveCSS('display', 'grid');
  await page.locator('#puzzle-min-moves').fill('2');
  await page.locator('#puzzle-max-moves').fill('1');
  await expect(page.locator('#puzzle-filter-error')).toContainText('minimum');
  await page.locator('#puzzle-clear-filters').click();
  await expect(page.locator('.puzzle-card')).toHaveCount(examples.puzzles.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#puzzle-library')).not.toBeVisible();
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
  await expect(page.locator('#status')).toHaveText('Black to move');
});

test('piece filters distinguish stationary involvement from movement in the solution', async ({ page }) => {
  const sample = examples.puzzles.find(puzzle => puzzle.pieces.stationary.length);
  expect(sample).toBeTruthy();
  const id = sample.pieces.stationary[0];
  await openLibrary(page);
  await selectPiece(page, 'involved', id);
  await expect(page.locator('.puzzle-card')).toHaveCount(examples.puzzles.filter(puzzle => puzzle.pieces.involved.includes(id)).length);
  await expect(page.locator(`.puzzle-card[data-puzzle-id="${sample.id}"]`)).toBeVisible();
  await selectPiece(page, 'moved', id);
  const expected = examples.puzzles.filter(puzzle => puzzle.pieces.involved.includes(id) && puzzle.pieces.moved.includes(id));
  await expect(page.locator('.puzzle-card')).toHaveCount(expected.length);
  await expect(page.locator(`.puzzle-card[data-puzzle-id="${sample.id}"]`)).toHaveCount(0);
});

test('a puzzle supports hints, legal wrong answers, solve, retry and return to the parked game', async ({ page }) => {
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await openLibrary(page);
  await page.locator('.puzzle-card[data-puzzle-id="authored-queen-net"] button').click();
  await expect(page.locator('#puzzle-toolbar')).toBeVisible();
  await expect(page.locator('#puzzle-library')).not.toBeVisible();
  await page.locator('#puzzle-hint').click();
  await expect(page.locator('#puzzle-feedback')).toContainText(/hint/i);
  await square(page, 'g6').click(); await square(page, 'g5').click();
  await expect(square(page, 'g6')).toHaveAttribute('aria-label', 'g6 White queen');
  await square(page, 'g6').click(); await square(page, 'g7').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await page.locator('#puzzle-retry').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(square(page, 'g6')).toHaveAttribute('aria-label', 'g6 White queen');
  await page.locator('#puzzle-reveal').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'revealed');
  await expect(page.locator('#puzzle-feedback')).toContainText('Qg7');
  await page.locator('#puzzle-leave').click();
  await expect(page.locator('#puzzle-toolbar')).not.toBeVisible();
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
  await expect(page.locator('#status')).toHaveText('Black to move');
});

test('an imported puzzle shows the opponent setup move before play and on retry', async ({ page }) => {
  const initialFen = '7k/3p4/5KQ1/4P3/8/8/8/8 b - - 0 1';
  const root = new Chess(initialFen); root.move({ from: 'd7', to: 'd5' });
  const puzzle = { ...structuredClone(examples.puzzles[0]), id: 'opponent-setup-browser',
    initialFen, initialMoves: ['d7d5'], setupMove: 'd7d5', fen: root.fen() };
  puzzle.pieces = await derivePuzzlePieces(puzzle, { createGame: async fen => new Chess(fen) });
  const pack = { schemaVersion: 1, format: 'levelup-puzzle-pack', profiles: {}, puzzles: [puzzle] };
  await page.clock.pauseAt(new Date('2026-12-14T00:00:00Z'));
  await openLibrary(page);
  await importPack(page, pack);
  const malformed = structuredClone(pack); malformed.puzzles[0].setupMove = 'd7d6';
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'bad-setup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(malformed)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('Could not load');
  await expect(page.locator('.puzzle-card[data-puzzle-id="opponent-setup-browser"]')).toHaveCount(1);
  await page.locator('.puzzle-card button').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'intro');
  await expect(page.locator('#status')).toHaveText('Watch the opponent move');
  await expect(page.locator('#puzzle-hint')).toBeDisabled();
  await expect(page.locator('#puzzle-reveal')).toBeDisabled();
  await expect(square(page, 'd7')).toHaveAttribute('aria-label', 'd7 Black pawn');
  await expect(square(page, 'd5')).toHaveAttribute('aria-label', 'd5 empty');
  await page.clock.runFor(700);
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(square(page, 'd5')).toHaveAttribute('aria-label', 'd5 Black pawn');
  await expect(square(page, 'd5')).toHaveClass(/last-move/);
  await page.locator('#puzzle-retry').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'intro');
  await expect(square(page, 'd7')).toHaveAttribute('aria-label', 'd7 Black pawn');
  await page.clock.runFor(700);
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await square(page, 'g6').click(); await square(page, 'g7').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
});

test('a malformed pack import is contained and cannot replace the game or puzzle library', async ({ page }) => {
  await openLibrary(page);
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{broken') });
  await expect(page.locator('#puzzle-import-status')).toContainText('Could not load');
  await expect(page.locator('.puzzle-card')).toHaveCount(examples.puzzles.length);
  await page.locator('#puzzle-library-close').click();
  await expect(page.locator('#board > .square > .piece')).toHaveCount(32);
});

test('time spent in puzzles does not consume the parked game clock', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-25T12:00:00Z') });
  await page.clock.pauseAt(new Date('2026-11-25T12:00:01Z'));
  await page.goto(url);
  await inPanel(page, 'setup', () => page.selectOption('#time-control', 'five'));
  await page.locator('#new-game').click();
  await page.locator('#clock-toggle').click();
  await page.clock.fastForward(12000);
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await expect(page.locator('#white-clock')).toHaveText('04:48');
  await openLibrary(page);
  await page.locator('.puzzle-card[data-puzzle-id="authored-queen-net"] button').click();
  await expect(page.locator('#puzzle-toolbar')).toBeVisible();
  await page.clock.fastForward(60000);
  await page.locator('#puzzle-leave').click();
  await expect(page.locator('#white-clock')).toHaveText('04:48');
  await expect(page.locator('#black-clock')).toHaveText('05:00');
  await expect(page.locator('#clock-toggle')).toHaveText('Resume clock');
  await page.clock.fastForward(60000);
  await expect(page.locator('#black-clock')).toHaveText('05:00');
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
});

test('a valid imported pack replaces the examples without replacing the original board', async ({ page }) => {
  const pack = JSON.parse(JSON.stringify(examples));
  pack.puzzles = [{ ...pack.puzzles[0], id: 'synthetic-import-example', title: 'Imported practice fixture' }];
  await openLibrary(page);
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'practice.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('loaded');
  await expect(page.locator('.puzzle-card')).toHaveCount(1);
  await expect(page.locator('.puzzle-card[data-puzzle-id="authored-queen-net"]')).toHaveCount(0);
  await page.locator('.puzzle-card[data-puzzle-id="synthetic-import-example"] button').click();
  await expect(page.locator('#puzzle-title')).toHaveText('Imported practice fixture');
  await square(page, 'g6').click(); await square(page, 'g7').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await page.locator('#puzzle-leave').click();
  await expect(page.locator('#board > .square > .piece')).toHaveCount(32);
});

test('numbered imported puzzles advance in file order, reset the session and stop at the end', async ({ page }) => {
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await openLibrary(page);
  const pack = navigationPack();
  await importPack(page, pack);
  await expect(page.locator('.puzzle-card')).toHaveCount(3);
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.puzzleId)))
    .toEqual(pack.puzzles.map(puzzle => puzzle.id));
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.puzzleNumber)))
    .toEqual(['1', '2', '3']);
  await expect(page.locator('.puzzle-card[data-puzzle-id^="authored-"]')).toHaveCount(0);
  await page.locator('.puzzle-card[data-puzzle-id="pack-z-first"] button').click();
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 1 of 3');
  await expect(page.locator('#puzzle-next')).toBeEnabled();
  await square(page, 'g6').click(); await square(page, 'g7').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-title')).toHaveText(pack.puzzles[1].title);
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 2 of 3');
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(square(page, 'd5')).toHaveAttribute('aria-label', 'd5 White knight');
  await page.locator('#puzzle-reveal').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'revealed');
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-title')).toHaveText(pack.puzzles[2].title);
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 3 of 3');
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(page.locator('#puzzle-next')).toBeDisabled();
  await expect(page.locator('#puzzle-next')).toContainText(/last/i);
  await page.locator('#puzzle-leave').click();
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
  await expect(page.locator('#status')).toHaveText('Black to move');
  await openLibrary(page);
  const replacement = { ...pack, puzzles: [{ ...pack.puzzles[0], title: 'Replacement pack puzzle' }] };
  await importPack(page, replacement, 'replacement.json');
  await expect(page.locator('.puzzle-card')).toHaveCount(1);
  await page.locator('.puzzle-card button').click();
  await expect(page.locator('#puzzle-title')).toHaveText('Replacement pack puzzle');
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 1 of 1');
  await expect(page.locator('#puzzle-next')).toBeDisabled();
});

test('filtered navigation skips nonmatching puzzles while retaining full pack numbers', async ({ page }) => {
  await openLibrary(page);
  const pack = navigationPack();
  await importPack(page, pack);
  await page.selectOption('#puzzle-goal-type', 'mate');
  await expect(page.locator('.puzzle-card')).toHaveCount(2);
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.puzzleNumber)))
    .toEqual(['1', '3']);
  await page.locator('.puzzle-card[data-puzzle-id="pack-z-first"] button').click();
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 1 of 3');
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-title')).toHaveText(pack.puzzles[2].title);
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 3 of 3');
  await expect(page.locator('#puzzle-next')).toBeDisabled();
  await page.locator('#puzzle-library-back').click();
  await page.locator('#puzzle-clear-filters').click();
  await expect(page.locator('.puzzle-card')).toHaveCount(3);
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.puzzleNumber)))
    .toEqual(['1', '2', '3']);
});

test('changing packs safely leaves an active puzzle while a malformed replacement preserves it', async ({ page }) => {
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await openLibrary(page);
  const pack = navigationPack();
  await importPack(page, pack);
  await page.locator('.puzzle-card[data-puzzle-id="pack-z-first"] button').click();
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 1 of 3');
  await page.locator('#puzzle-library-back').click();
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{broken') });
  await expect(page.locator('#puzzle-import-status')).toContainText('Could not load');
  await expect(page.locator('.puzzle-card')).toHaveCount(3);
  await page.locator('#puzzle-library-close').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(page.locator('#puzzle-title')).toHaveText(pack.puzzles[0].title);
  await expect(square(page, 'g6')).toHaveAttribute('aria-label', 'g6 White queen');
  await page.locator('#puzzle-library-back').click();
  await importPack(page, { ...pack, puzzles: [{ ...pack.puzzles[1], id: 'replacement-material' }] }, 'replacement.json');
  await expect(page.locator('#puzzle-toolbar')).not.toBeVisible();
  await expect(page.locator('.puzzle-card')).toHaveCount(1);
  await expect(page.locator('.puzzle-card')).toHaveAttribute('data-puzzle-id', 'replacement-material');
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
  await page.locator('#puzzle-show-examples').click();
  await expect(page.locator('.puzzle-card[data-puzzle-id^="authored-"]')).toHaveCount(examples.puzzles.length);
  await expect(page.locator('.puzzle-card[data-puzzle-id="replacement-material"]')).toHaveCount(0);
  await expect(page.locator('#puzzle-library-source')).toHaveText('Practice examples');
  await expect(page.locator('#puzzle-show-examples')).not.toBeVisible();
  await page.locator('#puzzle-library-close').click();
  await expect(page.locator('#status')).toHaveText('Black to move');
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
});

test('a mined continuation is labeled with its related puzzle number without revealing moves', async ({ page }) => {
  const source = require('../experiments/puzzles/results/pegasus-short-pv-001.puzzles.json');
  const parent = source.puzzles.find(puzzle => puzzle.id === 'mined-011114d20d989d4e90dd468f');
  const continuation = source.puzzles.find(puzzle => puzzle.id === 'mined-bd1c7d1b2433910f66394194');
  const pack = { ...source, puzzles: [parent, continuation] };
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  await importPack(page, pack, 'related.json');
  await expect(page.locator('.puzzle-card')).toHaveCount(2);
  await page.locator(`.puzzle-card[data-puzzle-id="${parent.id}"] button`).click();
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 1 of 2');
  await expect(page.locator('#puzzle-related')).toBeVisible();
  await expect(page.locator('#puzzle-related')).toContainText('1b');
  await expect(page.locator('#puzzle-related')).not.toContainText(/Fg3|fxg3|Qxg3|f5g3|h2g3/);
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 2 of 2');
  await expect(page.locator('#puzzle-related')).toBeVisible();
  await expect(page.locator('#puzzle-related')).toContainText('1a');
  await expect(page.locator('#puzzle-related')).not.toContainText(/Qxg3|g3#/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('material puzzles filter by goal and relevance, solve after the final defense, and support retry and reveal', async ({ page }) => {
  const pack = JSON.parse(JSON.stringify(materialExample));
  // Authored fixture metadata exercises the filter, independently of mining's
  // engine-backed counterfactual receipts. All its pieces are ordinary.
  pack.puzzles[0].relevance = { classification: 'ordinary', reason: 'Authored ordinary-chess test fixture.' };
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await openLibrary(page);
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'material.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('loaded');
  await page.selectOption('#puzzle-goal-type', 'material');
  await expect(page.locator('.puzzle-card')).toHaveCount(1);
  await expect(page.locator('.puzzle-length-badge')).toHaveText('Win +2');
  await page.selectOption('#puzzle-variant-relevance', 'exclusive');
  await expect(page.locator('.puzzle-card')).toHaveCount(0);
  await page.selectOption('#puzzle-variant-relevance', 'ordinary');
  await expect(page.locator('.puzzle-card')).toHaveCount(1);
  await page.selectOption('#puzzle-goal-type', 'mate');
  await expect(page.locator('.puzzle-card')).toHaveCount(0);
  await page.locator('#puzzle-clear-filters').click();
  await expect(page.locator('.puzzle-card')).toHaveCount(1);
  await page.locator('.puzzle-card[data-puzzle-id="synthetic-knight-fork-material"] button').click();
  await expect(page.locator('#puzzle-goal')).toContainText('Win at least 2 material points');
  await page.locator('#puzzle-hint').click();
  await expect(page.locator('#puzzle-feedback')).toContainText('Nf6+');
  await square(page, 'd5').click(); await square(page, 'b4').click();
  await expect(square(page, 'd5')).toHaveAttribute('aria-label', 'd5 White knight');
  await expect(page.locator('#puzzle-feedback')).toContainText('required material');
  await square(page, 'd5').click(); await square(page, 'f6').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(page.locator('#puzzle-goal')).toContainText('1/2 moves');
  await square(page, 'f6').click(); await square(page, 'g4').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await expect(square(page, 'g4')).toHaveAttribute('aria-label', 'g4 White knight');
  await expect(page.locator('#puzzle-goal')).toContainText('2/2 moves');
  await page.locator('#puzzle-retry').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(square(page, 'd5')).toHaveAttribute('aria-label', 'd5 White knight');
  await page.locator('#puzzle-reveal').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'revealed');
  await expect(page.locator('#puzzle-feedback')).toContainText('Nxg4');
  await page.locator('#puzzle-leave').click();
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
  await expect(page.locator('#status')).toHaveText('Black to move');
});
