import { expect, test } from '@playwright/test';
import { fen, open } from './helpers';

const ply = () => window.pawnch.match!.game.ply;

test('the computer answers, and undo and hint work', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: 'Fight the computer' }).click();
  await page.getByRole('button', { name: 'Mouse or touch' }).click();
  await page.getByText('Medium').click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.evaluate(() => window.pawnch.interaction.emit('commit', { from: 'e2', to: 'e4' }));
  await page.waitForFunction(() => window.pawnch.match!.game.ply === 2, null, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Hint' }).click();
  await page.waitForFunction(() => window.pawnch.view.hint !== null, null, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await fen(page)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  // Undo while it is thinking must not leave a stray reply behind.
  await page.evaluate(() => window.pawnch.interaction.emit('commit', { from: 'd2', to: 'd4' }));
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForTimeout(4000);
  expect(await page.evaluate(ply)).toBe(0);
  expect(errors).toEqual([]);
});

test('playing black, the computer opens', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.pawnch.startNpc('expert', 'b'));
  await page.waitForFunction(() => window.pawnch.match!.game.ply === 1, null, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  expect(await page.evaluate(() => window.pawnch.stage.side)).toBe('b');
});
