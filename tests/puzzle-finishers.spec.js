const { test, expect } = require('@playwright/test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const pack = require('../tests-unit/fixtures/mating-finishers-pack.json');
const url = process.env.TEST_FILE_URL ? pathToFileURL(path.resolve(__dirname, '../index.html')).href
  : process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const square = (page, name) => page.locator(`[data-square="${name}"]`);

async function openPuzzle(page, id) {
  await page.goto(url);
  await page.locator('#open-menu').click(); await page.locator('#menu-puzzles').click();
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'mating-finishers.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('loaded');
  await page.locator(`.puzzle-card[data-puzzle-id="${id}"] button`).click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
}

test('a mate-in-one pack accepts either legal mating answer and retains its canonical hint', async ({ page }) => {
  await openPuzzle(page, '3XeWL');
  await square(page, 'e6').click(); await square(page, 'c7').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await expect(square(page, 'e6')).toHaveAttribute('aria-label', 'e6 White knight');
  await square(page, 'e6').click(); await square(page, 'f4').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await expect(square(page, 'f4')).toHaveAttribute('aria-label', 'f4 White knight');
  await page.locator('#puzzle-retry').click();
  await page.locator('#puzzle-hint').click();
  await expect(page.locator('#puzzle-feedback')).toContainText('Nf8');
  await square(page, 'e6').click(); await square(page, 'f8').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
});

test('a later alternative finisher may use another piece while earlier choices remain fixed', async ({ page }) => {
  await openPuzzle(page, 'x1P5P');
  await square(page, 'd4').click(); await square(page, 'c5').click();
  await expect(square(page, 'd4')).toHaveAttribute('aria-label', 'd4 White bishop');
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await square(page, 'd4').click(); await square(page, 'e3').click();
  await expect(square(page, 'f4')).toHaveAttribute('aria-label', 'f4 Black pawn');
  await square(page, 'g3').click(); await square(page, 'f4').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await expect(square(page, 'f4')).toHaveAttribute('aria-label', 'f4 White pawn');
  await page.locator('#puzzle-retry').click();
  await page.locator('#puzzle-reveal').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'revealed');
  await expect(square(page, 'f4')).toHaveAttribute('aria-label', 'f4 White bishop');
});
