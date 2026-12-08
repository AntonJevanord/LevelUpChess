const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const data = require('../src/puzzle-tactics-data');
const rescue = require('../src/puzzle-rescue');
const { initVariantRules, VariantGame } = require('../dist/rules-node.cjs');
const variant = 'levelup-gated-aa42fefbdca54126f693';
const fen = '6R1/6pk/2f5/8/P2p2pP/3P2P1/1PPBB3/2K5[] w - - 1 40';
const url = process.env.TEST_FILE_URL ? pathToFileURL(path.resolve(__dirname, '../index.html')).href : process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const square = (page, name) => page.locator(`[data-square="${name}"]`);
let pack;

test.beforeAll(async () => {
  await initVariantRules(variant);
  const createGame = async (position, name) => new VariantGame(position, name);
  const certificate = await rescue.analyzeRescueAsync({ createGame, variant, fen, square: 'g8', solverColor: 'w' });
  const puzzle = { id: 'rescue-browser-test', title: 'Save your rook', variant, fen, initialFen: fen,
    initialMoves: [], solverColor: 'w', goal: certificate.goal, solution: certificate.solution,
    provenance: { kind: 'authored', proof: { method: rescue.METHOD, status: 'proved', certificate } } };
  puzzle.pieces = await data.derivePuzzlePieces(puzzle, { createGame });
  pack = { schemaVersion: 2, format: data.FORMAT, profiles: { [variant]: data.getProfileSnapshot(variant) }, puzzles: [puzzle] };
});

test('defensive pack filters, explains its bound and scores the unique quiet save', async ({ page }) => {
  await page.goto(url);
  await page.locator('#open-menu').click();
  await page.locator('#menu-puzzles').click();
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'defensive.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('loaded');
  await page.selectOption('#puzzle-goal-type', 'rescue');
  await expect(page.locator('.puzzle-card')).toHaveCount(1);
  await expect(page.locator('.puzzle-length-badge')).toHaveText('Save your rook from immediate capture');
  await page.locator('.puzzle-card button').click();
  await expect(page.locator('#puzzle-goal')).toContainText('Save your rook from immediate capture');
  await expect(page.locator('#puzzle-feedback')).toContainText('does not promise long-term safety');
  await square(page, 'g8').click(); await square(page, 'a8').click();
  await expect(page.locator('#puzzle-feedback')).toContainText('prevents the immediate capture');
  await expect(square(page, 'g8')).toHaveAttribute('aria-label', 'g8 White rook');
  await page.locator('#puzzle-hint').click();
  await expect(page.locator('#puzzle-feedback')).toContainText('Rf8');
  await square(page, 'g8').click(); await square(page, 'f8').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await expect(square(page, 'f8')).toHaveAttribute('aria-label', 'f8 White rook');
  await page.locator('#puzzle-retry').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await page.locator('#puzzle-reveal').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'revealed');
});
