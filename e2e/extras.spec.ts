import { expect, test } from '@playwright/test';
import { fen, open } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const pawnch: any;

test('save clip films the last fight in 9:16 without the camera, then puts the board back', async ({ page }) => {
  test.setTimeout(90000);
  const errors = await open(page);
  await page.evaluate(() => { pawnch.startLocal('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'); pawnch.match.game.move({ from: 'e4', to: 'd5' }); });
  const before = await fen(page), pieces = () => page.evaluate(() => [...pawnch.view.all].map((p: any) => p.color + p.type + p.square).sort().join());
  const shown = await pieces();
  await page.locator('[data-action=clip]').click();
  await page.getByText('Vertical 9:16').click();
  await page.getByRole('button', { name: 'Record' }).click();
  const video = page.locator('.clip video');
  await expect(video).toBeVisible({ timeout: 60000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth / v.videoHeight), { timeout: 15000 }).toBeCloseTo(9 / 16, 1);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^pawnch-fight\.(mp4|webm)$/);
  await download.saveAs('test-results/clip.' + download.suggestedFilename().split('.')[1]);
  expect(await fen(page)).toBe(before); expect(await pieces()).toBe(shown);
  expect(errors).toEqual([]);
});

test('the clip button hides when the browser cannot record', async ({ page }) => {
  await page.addInitScript(() => { delete (window as any).MediaRecorder; });
  await open(page);
  await page.evaluate(() => { pawnch.startLocal('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'); pawnch.match.game.move({ from: 'e4', to: 'd5' }); });
  await expect(page.locator('[data-action=clip]')).toBeHidden();
  await expect(page.locator('[data-action=menu]')).toBeVisible();
});

test('PGN download, credits with source link, and the debug panel', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: 'Credits and source code' }).click();
  for (const name of ['Stockfish.js', 'Three.js', 'chess.js', 'MediaPipe', 'Trystero']) await expect(page.locator('.credits')).toContainText(name);
  await expect(page.getByRole('link', { name: 'Get the source code' })).toHaveAttribute('href', /^https:\/\/github\.com\/.+\/pawnch$/);
  expect((await page.request.get('/THIRD_PARTY.txt')).ok()).toBe(true);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { pawnch.startLocal(); for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) pawnch.match.game.move({ from: m.slice(0, 2), to: m.slice(2) }); });
  await expect(page.locator('.over')).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PGN' }).click()]);
  const text = await (await import('node:fs/promises')).readFile((await d.path())!, 'utf8');
  expect(text).toContain('1. f3 e5 2. g4 Qh4# 0-1'); expect(text).toContain('[Result "0-1"]');
  await page.keyboard.press('`');
  await expect(page.locator('.debug')).toContainText('fps'); await expect(page.locator('.debug')).toContainText('link      off');
  expect(errors).toEqual([]);
});

test('sound plays after the first tap, and mute is separate for effects and ambience', async ({ page }) => {
  await open(page);
  await page.mouse.click(700, 300);
  await expect.poll(() => page.evaluate(() => pawnch.audio.ctx?.state)).toBe('running');
  await page.evaluate(() => { for (const s of ['lift', 'place', 'return', 'check', 'mate', 'draw', 'start', 'swing', 'clash', 'hit', 'slam', 'magic', 'charge', 'step', 'shatter', 'special', 'fall']) pawnch.audio.play(s); pawnch.settings.set('sfxMuted', true); });
  await expect.poll(() => page.evaluate(() => [pawnch.audio.sfx.gain.value < 0.01, pawnch.audio.air.gain.value > 0.01])).toEqual([true, true]);
});
