const { test, expect } = require('@playwright/test');
const { inPanel } = require('./ui-panels');
const { PLAYABLE_LIBRARIES, getPlayableProfile } = require('../src/design-options');
const { VariantGame, initVariantRules } = require('../dist/rules-node.cjs');
const { placementFromMap } = require('../src/profile-fen');
const names = require('../experiments/designs/grant-names-001.json');
const launch = PLAYABLE_LIBRARIES.find(library => library.id === 'v19-gated-launch');
const workshop = PLAYABLE_LIBRARIES.find(library => library.id === 'v19-gated-level1');
const profile = getPlayableProfile(launch.variant);
const vizier = names.grants.find(grant => grant.cost === 1);
const chimera = names.grants.find(grant => grant.cost === 6);
const type = id => profile.registry.allocations.find(row => row.id === id).letter;
const square = (page, name) => page.locator(`#board [data-square="${name}"]`);
const pocket = (page, color, id) => page.locator(`[data-pocket-color="${color}"][data-pocket-type="${type(id)}"]`);
async function move(page, from, to) { await square(page, from).click(); await square(page, to).click(); }
async function start(page, id = vizier.designId, control = 'none') {
  await inPanel(page, 'setup', () => page.selectOption('#game-mode', launch.variant));
  await square(page, 'e1').click();
  await page.locator(`#setup-picker [data-upgrade-id="${id}"]`).click();
  await inPanel(page, 'setup', () => page.selectOption('#time-control', control));
  await page.locator('#new-game').click();
  if (await page.locator('#restart').isVisible()) await page.getByRole('button', { name: 'Start new game', exact: true }).click();
}
async function importPosition(page, pieces, reserve, rights) {
  const game = new VariantGame(`${placementFromMap(new Map(Object.entries(pieces)))}[${reserve}] w ${rights} - 0 1`, launch.variant);
  const pgn = game.pgn(); game.dispose();
  await inPanel(page, 'files', () => page.getByRole('button', { name: 'Import PGN', exact: true }).click());
  await page.locator('#pgn-text').fill(pgn);
  await page.getByRole('button', { name: 'Import game', exact: true }).click();
  await expect(page.locator('#import-dialog')).not.toBeVisible();
  if (await page.locator('#replace-dialog').isVisible()) await page.getByRole('button', { name: 'Replace game', exact: true }).click();
}
test.beforeAll(() => initVariantRules(launch.variant));

test('Seirawan workshops expose all nine named grants and retain an ordinary royal king during setup', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173');
  await inPanel(page, 'setup', () => page.selectOption('#game-mode', launch.variant));
  await expect(page.locator('#experimental-library-help')).toContainText('Vizier, Manticore and Chimera');
  await inPanel(page, 'setup', () => page.selectOption('#game-mode', workshop.variant));
  await square(page, 'e1').click();
  for (const grant of names.grants) await expect(page.locator(`#setup-picker [data-upgrade-id="${grant.designId}"] strong`)).toContainText(grant.name);
  await page.locator(`#setup-picker [data-upgrade-id="${chimera.designId}"]`).click();
  await expect(square(page, 'e1')).toHaveAttribute('aria-label', /White/);
  await expect(page.locator('#setup-picker-hint')).toContainText('royal king stays');
  await expect(page.locator('#experimental-help')).toContainText('original back-rank');
});

test('a development gate is an explicit choice and survives save, load and undo', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173');
  await start(page);
  await expect(square(page, 'e1')).toHaveAttribute('aria-label', 'e1 White king');
  await pocket(page, 'w', vizier.designId).click();
  await expect(square(page, 'g1')).toHaveAttribute('data-gate-eligible', 'true');
  await expect(page.locator('#hint')).toContainText('highlighted original piece');
  await move(page, 'g1', 'f3');
  await expect(page.locator('#gate-choice')).toBeVisible();
  await expect(square(page, 'g1')).toHaveAttribute('aria-label', 'g1 White knight');
  await page.getByRole('button', { name: `Deploy Vizier on g1`, exact: false }).click();
  await expect(square(page, 'g1')).toHaveAttribute('data-design-id', vizier.designId);
  await expect(square(page, 'f3')).toHaveAttribute('aria-label', 'f3 White knight');
  await expect(square(page, 'e1')).toHaveAttribute('aria-label', 'e1 White king');
  await expect(pocket(page, 'w', vizier.designId)).toHaveCount(0);
  await expect(page.locator('#history li span').first()).toHaveAttribute('title', /deploys Vizier on g1/);
  await inPanel(page, 'files', () => page.getByRole('button', { name: 'Save game', exact: true }).click());
  await page.reload();
  await inPanel(page, 'files', () => page.getByRole('button', { name: 'Load saved', exact: true }).click());
  await expect(square(page, 'g1')).toHaveAttribute('data-design-id', vizier.designId);
  await page.getByRole('button', { name: /Undo move/ }).click();
  await expect(square(page, 'g1')).toHaveAttribute('aria-label', 'g1 White knight');
  await expect(pocket(page, 'w', vizier.designId)).toBeVisible();
  await expect(page.locator('#status')).toHaveText('White to move');
});

test('declining a gate keeps the reserve and returning the piece does not restore that opportunity', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173');
  await start(page);
  await move(page, 'g1', 'f3');
  await page.getByRole('button', { name: 'Move without deploying', exact: false }).click();
  await expect(pocket(page, 'w', vizier.designId)).toBeVisible();
  for (const [from, to] of [['a7', 'a6'], ['f3', 'g1'], ['a6', 'a5'], ['g1', 'f3']]) await move(page, from, to);
  await expect(page.locator('#gate-choice')).not.toBeVisible();
  await expect(square(page, 'f3')).toHaveAttribute('aria-label', 'f3 White knight');
  await expect(pocket(page, 'w', vizier.designId)).toBeVisible();
  await expect(page.locator('#history li span')).toHaveCount(5);
});

test('castling offers both vacated squares and the selected rook-square gate uses the exact native move', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173');
  await importPosition(page, { a1: 'R', e1: 'K', h1: 'R', e8: 'k' }, type(chimera.designId).toUpperCase(), 'KQ');
  await move(page, 'e1', 'g1');
  await expect(page.getByRole('button', { name: 'Deploy Chimera on e1', exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Deploy Chimera on h1', exact: false }).click();
  await expect(square(page, 'g1')).toHaveAttribute('aria-label', 'g1 White king');
  await expect(square(page, 'f1')).toHaveAttribute('aria-label', 'f1 White rook');
  await expect(square(page, 'h1')).toHaveAttribute('data-design-id', chimera.designId);
  await expect(square(page, 'e1')).toHaveAttribute('aria-label', 'e1 empty');
  await page.getByRole('button', { name: /Undo move/ }).click();
  await expect(square(page, 'e1')).toHaveAttribute('aria-label', 'e1 White king');
  await expect(square(page, 'h1')).toHaveAttribute('aria-label', 'h1 White rook');
  await expect(pocket(page, 'w', chimera.designId)).toBeVisible();
});

test('an engine gate suffix is preserved rather than mistaken for a promotion', async ({ page }) => {
  await page.route('**/api/engine/status', route => route.fulfill({ json: { name: 'Gate test engine' } }));
  await page.route('**/api/engine/move', route => route.fulfill({ json: { move: `g1f3${type(vizier.designId)}` } }));
  await page.goto('http://127.0.0.1:4173');
  await start(page);
  await inPanel(page, 'setup', () => page.selectOption('#opponent', 'engine'));
  await expect(page.locator('#engine-status')).toContainText('connected');
  await inPanel(page, 'setup', () => page.selectOption('#human-side', 'b'));
  await expect(square(page, 'g1')).toHaveAttribute('data-design-id', vizier.designId);
  await expect(square(page, 'f3')).toHaveAttribute('aria-label', 'f3 White knight');
  await expect(page.locator('#gate-choice')).not.toBeVisible();
  await expect(page.locator('#promotion')).not.toBeVisible();
  await expect(page.locator('#status')).toHaveText('Black to move');
});

test('the clock continues during a gate choice and flagging cancels the unplayed move', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T12:00:00Z') });
  await page.goto('http://127.0.0.1:4173');
  await start(page, vizier.designId, 'blitz');
  await page.getByRole('button', { name: 'Start clock', exact: true }).click();
  await move(page, 'g1', 'f3');
  await expect(page.locator('#gate-choice')).toBeVisible();
  await page.clock.fastForward(181000);
  await expect(page.locator('#gate-choice')).not.toBeVisible();
  await expect(page.locator('#status')).toHaveText('Black wins on time');
  await expect(square(page, 'g1')).toHaveAttribute('aria-label', 'g1 White knight');
  await expect(pocket(page, 'w', vizier.designId)).toBeVisible();
  await expect(page.locator('#history li')).toHaveCount(0);
});
