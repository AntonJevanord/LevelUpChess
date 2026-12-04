const { test, expect } = require('@playwright/test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const examples = require('../src/puzzle-examples.json');
const url = process.env.TEST_FILE_URL ? pathToFileURL(path.resolve(__dirname, '../index.html')).href : process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const square = (page, name) => page.locator(`[data-square="${name}"]`);
const copy = value => structuredClone(value);

async function openLibrary(page) {
  await page.locator('#open-menu').click();
  await page.locator('#menu-puzzles').click();
  await expect(page.locator('#puzzle-library')).toBeVisible();
}
async function importPack(page, pack, name) {
  await page.locator('#puzzle-pack-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  await expect(page.locator('#puzzle-import-status')).toContainText('loaded');
}
async function exportedResults(page) {
  const pending = page.waitForEvent('download');
  await page.locator('#puzzle-run-export').click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/^puzzle-practice-.*\.json$/);
  const chunks = [], stream = await download.createReadStream();
  for await (const chunk of stream) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

test.beforeEach(async ({ page }) => { await page.goto(url); });

test('timed practice records solving actions and excludes pauses, menus and time between puzzles from its export', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-04T12:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-04T12:00:01Z'));
  await page.goto(url);
  const puzzles = examples.puzzles.slice(0, 2).map((puzzle, index) => ({ ...copy(puzzle), id: `timed-${index + 1}` }));
  const pack = { ...copy(examples), puzzles };
  await square(page, 'e2').click(); await square(page, 'e4').click();
  await openLibrary(page);
  await importPack(page, pack, 'Timed practice fixture.json');
  await page.locator('#puzzle-practice-start').click();
  await expect(page.locator('#puzzle-toolbar')).toBeVisible();
  await expect(page.locator('#puzzle-run-controls')).toBeVisible();
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 1 of 2');
  await expect(page.locator('#puzzle-game-label')).toContainText('(1a)');
  await page.clock.fastForward(4000);
  await square(page, 'g6').click(); await square(page, 'g5').click();
  await expect(square(page, 'g6')).toHaveAttribute('aria-label', 'g6 White queen');
  await expect(page.locator('#puzzle-run-summary')).toContainText('1 wrong moves');
  await page.locator('#puzzle-hint').click();
  await expect(page.locator('#puzzle-feedback')).toContainText('Hint');
  await page.clock.fastForward(2000);
  await square(page, 'g6').click(); await square(page, 'g7').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'solved');
  await expect(page.locator('#puzzle-run-summary')).toContainText('1 solved');
  await page.clock.fastForward(10000);
  await expect(page.locator('#puzzle-run-summary')).toContainText('0:06');
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 2 of 2');
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'playing');
  await page.clock.fastForward(3000);
  await page.locator('#puzzle-run-pause').click();
  await expect(page.locator('#puzzle-run-summary')).toContainText('Paused');
  await expect(page.locator('#puzzle-hint')).toBeDisabled();
  await expect(page.locator('#puzzle-reveal')).toBeDisabled();
  await page.clock.fastForward(30000);
  await square(page, 'g6').click(); await square(page, 'g7').click();
  await expect(square(page, 'g6')).toHaveAttribute('aria-label', 'g6 White queen');
  await expect(page.locator('#puzzle-run-summary')).toContainText('0:09');
  await page.locator('#puzzle-run-pause').click();
  await expect(page.locator('#puzzle-hint')).toBeEnabled();
  await page.clock.fastForward(2000);
  await page.locator('#puzzle-library-back').click();
  await page.clock.fastForward(60000);
  await expect(page.locator('#puzzle-practice-summary')).toContainText('Paused');
  await expect(page.locator('#puzzle-practice-summary')).toContainText('0:11');
  await page.locator('#puzzle-library-close').click();
  await page.clock.fastForward(1000);
  await page.locator('#puzzle-reveal').click();
  await expect(page.locator('#puzzle-toolbar')).toHaveAttribute('data-status', 'revealed');
  await expect(page.locator('#puzzle-run-summary')).toContainText('Run finished');
  await expect(page.locator('#puzzle-run-summary')).toContainText('0:12');
  await expect(page.locator('#puzzle-run-pause')).toBeDisabled();
  await expect(page.locator('#puzzle-run-end')).toBeDisabled();
  const report = await exportedResults(page);
  expect(report.schemaVersion).toBe(1);
  expect(report.format).toBe('levelup-puzzle-practice-v1');
  expect(report.pack.name).toBe('Timed practice fixture.json');
  expect(report.pack.puzzleIds).toEqual(['timed-1', 'timed-2']);
  expect(report.sequence.map(row => row.label)).toEqual(['1a', '2a']);
  expect(report.attempts.map(row => row.puzzleId)).toEqual(['timed-1', 'timed-2']);
  expect(report.attempts.map(row => row.outcome)).toEqual(['solved', 'revealed']);
  expect(report.attempts.map(row => row.elapsedMs)).toEqual([6000, 6000]);
  expect(report.attempts.map(row => row.goal)).toEqual(puzzles.map(puzzle => puzzle.goal));
  expect(report.attempts[0]).toMatchObject({ hints: 1, wrongMoves: 1, moveAttempts: 2, seenInRecordedRuns: false });
  expect(report.attempts[1]).toMatchObject({ hints: 0, wrongMoves: 0, moveAttempts: 0 });
  expect(report.attempts[0].events.find(event => event.kind === 'move' && event.accepted).played)
    .toEqual([{ uci: 'g6g7', san: 'Qg7#', color: 'w' }]);
  expect(report.attempts[1].events.some(event => event.kind === 'reveal')).toBe(true);
  expect(report.summary).toMatchObject({ attempts: 2, solved: 1, cleanSolved: 0, revealed: 1, skipped: 0,
    hints: 1, wrongMoves: 1, elapsedMs: 12000 });
  expect(report.endingReason).toBe('completed');
  expect(Number.isFinite(Date.parse(report.startedAt))).toBe(true);
  expect(Number.isFinite(Date.parse(report.endedAt))).toBe(true);
  await page.locator('#puzzle-leave').click();
  await expect(page.locator('#puzzle-toolbar')).not.toBeVisible();
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', 'e4 White pawn');
  await expect(page.locator('#status')).toHaveText('Black to move');
});

test('source-game groups use letter labels and Next visits a complete game before the next group', async ({ page }) => {
  const make = (id, gameId, example) => ({ ...copy(example), id,
    provenance: { kind: 'panel', runId: 'group-fixture-run', stageKey: 'group-fixture-stage', gameId,
      attempt: 1, sourceProfileHash: 'group-fixture-chess', ply: 0 } });
  const first = make('game-a-first', 'game-a', examples.puzzles[0]);
  const other = make('game-b-only', 'game-b', examples.puzzles[1]);
  const later = make('game-a-second', 'game-a', examples.puzzles[1]);
  await openLibrary(page);
  await importPack(page, { ...copy(examples), puzzles: [first, other, later] }, 'Grouped practice.json');
  await expect(page.locator('.puzzle-game-group')).toHaveCount(2);
  await expect(page.locator('.puzzle-game-heading')).toHaveText(['Game 1 · 2 puzzles', 'Game 2 · 1 puzzle']);
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.puzzleId)))
    .toEqual([first.id, later.id, other.id]);
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.gameLabel)))
    .toEqual(['1a', '1b', '2a']);
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.puzzleNumber)))
    .toEqual(['1', '3', '2']);
  await page.locator(`.puzzle-card[data-puzzle-id="${first.id}"] button`).click();
  await expect(page.locator('#puzzle-game-label')).toHaveText('Game 1 · Puzzle a (1a)');
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 1 of 3');
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-game-label')).toHaveText('Game 1 · Puzzle b (1b)');
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 3 of 3');
  await expect(page.locator('#puzzle-next')).toBeEnabled();
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-game-label')).toHaveText('Game 2 · Puzzle a (2a)');
  await expect(page.locator('#puzzle-progress')).toHaveText('Puzzle 2 of 3');
  await expect(page.locator('#puzzle-next')).toBeDisabled();
});

test('continuation filtering and shortest-first order also control Next and the exported timed-practice sequence', async ({ page }) => {
  const mined = require('../experiments/puzzles/results/pegasus-short-pv-001.puzzles.json');
  const parent = mined.puzzles.find(puzzle => puzzle.id === 'mined-011114d20d989d4e90dd468f');
  const child = mined.puzzles.find(puzzle => puzzle.id === 'mined-bd1c7d1b2433910f66394194');
  const other = { ...copy(examples.puzzles[0]), id: 'independent-mate' };
  const pack = { ...copy(mined), profiles: { ...copy(mined.profiles), ...copy(examples.profiles) }, puzzles: [parent, other, child] };
  const ids = () => page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.puzzleId));
  await openLibrary(page);
  await importPack(page, pack, 'Sorted continuations.json');
  await page.locator('#puzzle-sort').selectOption('shortest');
  expect(await ids()).toEqual([child.id, other.id, parent.id]);
  expect(await page.locator('.puzzle-card').evaluateAll(cards => cards.map(card => card.dataset.gameLabel))).toEqual(['1b', '2a', '1a']);
  await page.locator('#puzzle-continuations').selectOption('only');
  expect(await ids()).toEqual([child.id]);
  await page.locator('#puzzle-continuations').selectOption('hide');
  expect(await ids()).toEqual([other.id, parent.id]);
  await page.locator('#puzzle-practice-start').click();
  await expect(page.locator('#puzzle-title')).toHaveText(other.title);
  await page.locator('#puzzle-next').click();
  await expect(page.locator('#puzzle-title')).toHaveText(parent.title);
  await expect(page.locator('#puzzle-game-label')).toHaveText('Game 1 · Puzzle a (1a)');
  await expect(page.locator('#puzzle-next')).toBeDisabled();
  await page.locator('#puzzle-library-back').click();
  await expect(page.locator('#puzzle-sort')).toBeDisabled();
  await expect(page.locator('#puzzle-continuations')).toBeDisabled();
  await page.locator('#puzzle-library-close').click();
  await page.locator('#puzzle-run-end').click();
  const report = await exportedResults(page);
  expect(report.sequence.map(row => row.puzzleId)).toEqual([other.id, parent.id]);
  expect(report.sequence.map(row => row.label)).toEqual(['2a', '1a']);
  await page.locator('#puzzle-library-back').click();
  await page.locator('#puzzle-clear-filters').click();
  await expect(page.locator('#puzzle-sort')).toHaveValue('game');
  await expect(page.locator('#puzzle-continuations')).toHaveValue('all');
  expect(await ids()).toEqual([parent.id, child.id, other.id]);
});
