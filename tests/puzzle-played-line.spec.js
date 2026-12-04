const { test, expect } = require('@playwright/test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const original = require('../experiments/puzzles/results/pegasus-short-pv-001.puzzles.json');
const { METHOD, POLICY } = require('../src/puzzle-played-line');
const url = process.env.TEST_FILE_URL ? pathToFileURL(path.resolve(__dirname, '../index.html')).href : process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const square = (page, name) => page.locator(`[data-square="${name}"]`);

test('imported played-line puzzles use their selected defense for solving and reveal, then restore the live game', async ({ page }) => {
  const puzzle = structuredClone(original.puzzles.find(row => row.id === 'mined-1ca5ef21e3adbb3f1cdad840'));
  puzzle.provenance.proof = { ...puzzle.provenance.proof, method: METHOD, uniquenessPolicy: POLICY,
    displayLine: ['c1c8', 'b8c8', 'b5d6'] };
  const pack = { ...structuredClone(original), puzzles: [puzzle] };
  await page.goto(url);
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await page.locator('#open-menu').click(); await page.locator('#menu-puzzles').click();
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'Selected defense.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('loaded');
  await page.locator('#puzzle-practice-start').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await square(page, 'c1').click(); await square(page, 'c8').click();
  await expect(square(page, 'c8')).toHaveAttribute('aria-label', 'c8 Black king');
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await page.locator('#puzzle-library-back').click();
  const invalid = structuredClone(pack); invalid.puzzles[0].provenance.proof.displayLine[0] = 'c1c7';
  await page.locator('#puzzle-pack-file').setInputFiles({ name: 'Invalid selected line.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(invalid)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('Could not load');
  await expect(page.locator('#puzzle-import-status')).toContainText('displayed-line');
  await expect(page.locator('#puzzle-library-source')).toHaveText('Selected defense.json');
  await page.locator('#puzzle-library-close').click();
  await expect(square(page, 'c8')).toHaveAttribute('aria-label', 'c8 Black king');
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await page.locator('#puzzle-hint').click();
  await expect(page.locator('#puzzle-feedback')).toContainText('d6');
  await square(page, 'b5').click(); await square(page, 'd6').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  const downloadPending = page.waitForEvent('download');
  await page.locator('#puzzle-run-export').click();
  const download = await downloadPending, chunks = [], stream = await download.createReadStream();
  for await (const chunk of stream) chunks.push(chunk);
  const practice = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  expect(practice.sequence[0].verification).toEqual({ method: METHOD, uniquenessPolicy: POLICY,
    displayLine: ['c1c8', 'b8c8', 'b5d6'] });
  expect(practice.attempts[0].verification).toEqual(practice.sequence[0].verification);
  expect(practice.attempts[0].events.find(event => event.kind === 'move' && event.accepted).played.map(row => row.uci))
    .toEqual(['c1c8', 'b8c8']);
  await page.locator('#puzzle-retry').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await page.locator('#puzzle-reveal').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'revealed');
  await expect(square(page, 'c8')).toHaveAttribute('aria-label', 'c8 Black king');
  await expect(page.locator('#puzzle-feedback')).toContainText('Kxc8');
  await page.locator('#puzzle-leave').click();
  await expect(page.locator('#puzzle-toolbar')).not.toBeVisible();
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
  await expect(page.locator('#status')).toHaveText('Black to move');
});
