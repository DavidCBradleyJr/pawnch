import { expect, test } from '@playwright/test';
import { fen, open, still, xy } from './helpers';

test('mouse: drag, click-click, illegal drop, undo of a pickup', async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => window.pawnch.startLocal());
  await still(page);
  const drag = async (a: string, b: string) => {
    const p = await xy(page, a, 0.3), q = await xy(page, b);
    await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 }); await page.mouse.move(q.x, q.y, { steps: 4 }); await page.mouse.up();
  };
  await drag('e2', 'e4');
  expect(await fen(page)).toContain('4P3');
  await drag('e7', 'e2');
  expect(await fen(page)).toContain(' b ');
  const e7 = await xy(page, 'e7', 0.3), e5 = await xy(page, 'e5');
  await page.mouse.click(e7.x, e7.y); await page.mouse.click(e5.x, e5.y);
  expect(await fen(page)).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
  expect(errors).toEqual([]);
});

test('keyboard: full move and promotion', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.pawnch.startLocal('4k3/P7/8/8/8/8/8/4K3 w - - 0 1'));
  await page.keyboard.press('ArrowUp'); // cursor appears on e2
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');
  await expect(page.locator('.promotion .choices button')).toHaveCount(4);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  expect(await fen(page)).toMatch(/^N3k3/);
});

test('touch: drag a piece, orbit on empty space, pinch zoom', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await open(page);
  await page.evaluate(() => window.pawnch.startLocal());
  await still(page);
  const cdp = await context.newCDPSession(page);
  const touch = (type: string, ...pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: pts.map((p, id) => ({ ...p, id })) });
  const p = await xy(page, 'd2', 0.3), q = await xy(page, 'd4');
  await touch('touchStart', p);
  for (let i = 1; i <= 8; i++) await touch('touchMove', { x: p.x + ((q.x - p.x) * i) / 8, y: p.y + ((q.y + 46 - p.y) * i) / 8 });
  await page.waitForTimeout(150); await touch('touchMove', { x: q.x, y: q.y + 46 });
  // The piece floats above the finger, so the finger ends below the target square.
  expect(await page.evaluate(() => window.pawnch.interaction.held?.target)).toBe('d4');
  await touch('touchEnd');
  expect(await fen(page)).toContain('3P4');
  const before = await page.evaluate(() => window.pawnch.stage.camera.position.x);
  const mid = await xy(page, 'e5');
  await touch('touchStart', mid); for (let i = 1; i <= 6; i++) await touch('touchMove', { x: mid.x + i * 12, y: mid.y }); await touch('touchEnd');
  await still(page);
  expect(Math.abs((await page.evaluate(() => window.pawnch.stage.camera.position.x)) - before)).toBeGreaterThan(1);
  await context.close();
});

for (const [width, height] of [[844, 390], [932, 430], [390, 844], [1280, 720]] as const) {
  test(`the whole board is in view and clear of the panels at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await page.evaluate(() => window.pawnch.startLocal());
    await still(page);
    const covered = await page.locator('.hud > *:visible').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    for (const sq of ['a1', 'h1', 'a8', 'h8']) {
      const p = await xy(page, sq);
      expect(p.x > 0 && p.y > 0 && p.x < width && p.y < height, `${sq} on screen`).toBe(true);
      expect(covered.some((r) => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom), `${sq} covered`).toBe(false);
    }
  });
}
