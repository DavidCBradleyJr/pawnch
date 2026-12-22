import { expect, test } from '@playwright/test';
import { fen, open } from './helpers';

const START = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const AFTER = 'rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2';
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const pawnch: any;

const capture = (page: import('@playwright/test').Page) => page.evaluate((f) => {
  pawnch.startLocal(f, { initial: 60000, increment: 0 });
  const at = performance.now();
  pawnch.match.game.move({ from: 'e4', to: 'd5' });
  return { at, fen: pawnch.match.game.fen, fighting: pawnch.view.fighting };
}, START);
const settled = (page: import('@playwright/test').Page) => expect.poll(() => page.evaluate(() => pawnch.view.busy), { timeout: 20000 }).toBe(false);
/** Stops real time and steps the animation clock until something is true. */
const stepUntil = (page: import('@playwright/test').Page, what: string) => page.evaluate((w) => {
  const done = new Function(`return ${w}`);
  pawnch.stage.renderer.setAnimationLoop(null);
  let t = performance.now() / 1000, n = 0;
  while (!done()) { if (n++ > 3000) throw new Error(`never: ${w}`); pawnch.tick(1 / 60, (t += 1 / 60)); }
}, what);
/** What the board shows, read from the figures and not from the game. */
const shown = (page: import('@playwright/test').Page) => page.evaluate(() => [...pawnch.view.all].map((p: any) => `${p.color}${p.type}${p.square}@${p.root.position.x.toFixed(2)},${p.root.position.z.toFixed(2)},${p.root.visible}`).sort());

test('full, fast, skipped and disabled fights end in the same position', async ({ page }) => {
  await open(page);
  const seen: string[][] = [];
  for (const how of ['full', 'fast', 'off', 'skip', 'key', 'pinch'] as const) {
    await page.evaluate((m) => pawnch.settings.set('fights', m), how === 'skip' || how === 'key' || how === 'pinch' ? 'full' : how);
    const r = await capture(page);
    expect(r.fen).toBe(AFTER);
    expect(r.fighting).toBe(how !== 'off');
    if (how === 'skip') { await page.mouse.click(500, 300); expect(await page.evaluate(() => pawnch.view.fighting)).toBe(false); }
    if (how === 'pinch') { await page.evaluate(() => pawnch.feed({ type: 'grab', source: 'hand', point: { x: 0, z: 0 }, time: performance.now() })); expect(await page.evaluate(() => pawnch.view.fighting)).toBe(false); }
    if (how === 'key') { await page.keyboard.press('x'); expect(await page.evaluate(() => pawnch.view.fighting)).toBe(false); }
    // Three seconds after the capture the next clock starts, no sooner and no later, whatever the fight does.
    const used = await page.evaluate((at) => { const now = performance.now(); return [60000 - pawnch.match.clock.remaining('b'), Math.max(0, now - at - 3000)]; }, r.at);
    expect(Math.abs(used[0] - used[1])).toBeLessThan(150);
    await settled(page);
    expect(await fen(page)).toBe(AFTER);
    // Ducked pieces rise again; compare once everything is still.
    await page.waitForTimeout(300);
    seen.push(await shown(page));
  }
  for (const s of seen) expect(s).toEqual(seen[0]);
});

test('a swipe lands the finishing blow and is not a skip', async ({ page }) => {
  await open(page, { fights: 'full' });
  await capture(page);
  await stepUntil(page, 'pawnch.director.swipeOpen');
  await page.mouse.move(300, 300); await page.mouse.down(); await page.mouse.move(460, 260, { steps: 3 }); 
  expect(await page.evaluate(() => [pawnch.director.current.empowered, pawnch.view.fighting])).toEqual([true, true]);
  await page.mouse.up();
  expect(await page.evaluate(() => pawnch.view.fighting)).toBe(true);
  await stepUntil(page, '!pawnch.view.busy');
  expect(await fen(page)).toBe(AFTER);
});

test('every fight part runs cleanly for every attacker and defender', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, { fights: 'full' });
  const n = await page.evaluate(() => {
    const a = pawnch, squares: Record<string, [string, string]> = { p: ['e4', 'd5'], n: ['c3', 'd5'], b: ['c4', 'd5'], r: ['d2', 'd5'], q: ['d2', 'd5'], k: ['c4', 'd5'] };
    a.stage.renderer.setAnimationLoop(null);
    let count = 0, now = 0;
    for (const at of 'pnbrqk') for (const v of 'pnbrq') for (let i = 0; i < 4; i++) {
      const rows = Array.from({ length: 8 }, () => Array(8).fill('.')), put = (sq: string, c: string) => { rows[8 - +sq[1]][sq.charCodeAt(0) - 97] = c; };
      put('h8', 'k'); put('d5', v); put(squares[at][0], at.toUpperCase()); put('h2', 'P'); put('h7', 'p'); if (at !== 'k') put('a1', 'K');
      const f = rows.map((r) => r.join('').replace(/\.+/g, (m) => String(m.length))).join('/') + ' w - - 0 1';
      a.startLocal(f);
      const rec = a.match.game.move({ from: squares[at][0], to: squares[at][1] });
      if (!rec || !a.view.fighting) throw new Error(`no fight: ${f}`);
      let guard = 0;
      while (a.view.fighting && guard++ < 2000) { now += 1 / 30; a.tick(1 / 30, now); }
      if (guard >= 2000) throw new Error(`endless: ${at}${v}`);
      if (a.stage.scene.getObjectByName('weapon')) throw new Error('fight figures left in the scene');
      count++;
    }
    return count;
  });
  expect(n).toBe(120);
  expect(errors).toEqual([]);
});

test('checkmate plays the finale, lays the king down, then shows the result', async ({ page }) => {
  await open(page, { fights: 'full' });
  await page.evaluate(() => { pawnch.startLocal('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1'); pawnch.match.game.move({ from: 'd1', to: 'd8' }); });
  expect(await page.evaluate(() => pawnch.match.game.result)).toMatchObject({ winner: 'w' });
  await stepUntil(page, 'pawnch.view.fighting');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => pawnch.view.at('g8').fallen)).toBe(true);
  await expect(page.locator('.dialog')).toBeVisible();
});

test('reduced motion turns fights off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, { fights: 'full' });
  expect((await capture(page)).fighting).toBe(false);
});
