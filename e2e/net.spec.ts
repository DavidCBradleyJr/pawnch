import { expect, test, type Browser, type Page } from '@playwright/test';
import { fen, open as openPage, still, xy } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const pawnch: any;
const PATH = '/?debug&relay=ws://localhost:7447';

/** Several games run at once here, so everything works except the final drawing. */
const open: typeof openPage = async (page, ...rest) => {
  await page.addInitScript(() => { let app: any; Object.defineProperty(window, 'pawnch', { get: () => app, set: (a) => { app = a; a.stage.render = () => undefined; } }); });
  return openPage(page, ...rest);
};

/** Two separate browser profiles in one room. */
async function pair(browser: Browser, clock = 'No clock'): Promise<{ a: Page; b: Page; code: string; errors: string[] }> {
  const a = await (await browser.newContext()).newPage(), b = await (await browser.newContext()).newPage();
  const errors = await open(a, {}, PATH), more = await open(b, {}, PATH);
  await a.getByRole('button', { name: 'Play a friend online' }).click(); await a.getByRole('button', { name: 'Mouse or touch' }).click();
  await a.getByText('White', { exact: true }).click(); await a.getByText(clock, { exact: true }).click();
  await a.getByRole('button', { name: 'Create a room' }).click();
  const code = (await a.locator('.code').textContent())!;
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  await b.getByRole('button', { name: 'Play a friend online' }).click(); await b.getByRole('button', { name: 'Mouse or touch' }).click();
  await b.getByLabel('Or join with a code').fill(code.toLowerCase());
  await b.getByRole('button', { name: 'Join' }).click();
  for (const p of [a, b]) await connected(p);
  return { a, b, code, errors: new Proxy(errors, { get: (t, k) => Reflect.get(k === 'length' ? [...t, ...more] : t, k) }) as string[] };
}
const connected = (p: Page) => p.waitForFunction(() => pawnch.online.connected && pawnch.match, null, { timeout: 25000 });
const drag = async (p: Page, from: string, to: string) => {
  await still(p);
  const u = await xy(p, from, 0.3), v = await xy(p, to);
  await p.mouse.move(u.x, u.y); await p.mouse.down(); await p.mouse.move((u.x + v.x) / 2, (u.y + v.y) / 2, { steps: 2 }); await p.mouse.move(v.x, v.y, { steps: 2 }); await p.mouse.up();
};
const both = async (a: Page, b: Page, ply: number) => {
  for (const p of [a, b]) await expect.poll(() => p.evaluate(() => pawnch.match?.game.ply), { timeout: 15000 }).toBe(ply);
  expect(await fen(a)).toBe(await fen(b));
};

test('two windows finish a game with the same position, after each refreshes mid-game', async ({ browser }) => {
  test.setTimeout(120000);
  const { a, b, errors } = await pair(browser, '5 min + 3');
  expect(await a.evaluate(() => [pawnch.stage.side, pawnch.match.mine[0]])).toEqual(['w', 'w']);
  expect(await b.evaluate(() => [pawnch.stage.side, pawnch.match.mine[0]])).toEqual(['b', 'b']);
  await drag(a, 'e2', 'e4'); await both(a, b, 1);
  await drag(b, 'e7', 'e5'); await both(a, b, 2);
  await drag(a, 'f1', 'c4'); await both(a, b, 3);
  await b.reload(); await connected(b); await connected(a); await both(a, b, 3);
  await drag(b, 'b8', 'c6'); await both(a, b, 4);
  await a.reload(); await connected(a); await connected(b); await both(a, b, 4);
  await drag(a, 'd1', 'h5'); await both(a, b, 5);
  await drag(b, 'g8', 'f6'); await both(a, b, 6);
  await drag(a, 'h5', 'f7'); await both(a, b, 7);
  await expect(a.getByRole('heading', { name: 'You win' })).toBeVisible(); await expect(b.getByRole('heading', { name: 'You lose' })).toBeVisible();
  const clocks = await Promise.all([a, b].map((p) => p.evaluate(() => [pawnch.match.clock.remaining('w'), pawnch.match.clock.remaining('b')])));
  for (const i of [0, 1]) expect(Math.abs(clocks[0][i] - clocks[1][i])).toBeLessThan(1500);
  // Rematch with the colours swapped.
  await a.locator('[data-rematch]').click(); await expect(b.getByRole('button', { name: 'Accept the rematch' })).toBeVisible(); await b.locator('[data-rematch]').click();
  await expect.poll(() => a.evaluate(() => [pawnch.match.mine[0], pawnch.match.game.ply])).toEqual(['b', 0]);
  await drag(b, 'd2', 'd4'); await both(a, b, 1);
  expect(errors.length).toBe(0);
});

test('the opponent is seen carrying a piece, and a third player finds the room full', async ({ browser }) => {
  test.setTimeout(90000);
  const { a, b, code } = await pair(browser);
  await still(a);
  const u = await xy(a, 'e2', 0.3), v = await xy(a, 'e4');
  await a.mouse.move(u.x, u.y); await a.mouse.down(); await a.mouse.move((u.x + v.x) / 2, (u.y + v.y) / 2, { steps: 3 }); await a.mouse.move(v.x, v.y, { steps: 3 });
  await expect.poll(() => b.evaluate(() => pawnch.view.remote?.from), { timeout: 10000 }).toBe('e2');
  await expect.poll(() => b.evaluate(() => pawnch.view.at('e2').root.position.y), { timeout: 10000 }).toBeGreaterThan(0.25);
  expect(await b.evaluate(() => pawnch.match.game.ply)).toBe(0);
  const c = await (await browser.newContext()).newPage();
  await open(c, {}, `${PATH}#room=${code}`);
  await c.getByRole('button', { name: 'Mouse or touch' }).click();
  await expect(c.getByRole('heading', { name: 'Room full' })).toBeVisible({ timeout: 25000 });
  await a.mouse.up(); await both(a, b, 1);
  // Draw by agreement still works with a stranger at the door.
  await a.locator('[data-action=draw]').click(); await b.getByRole('button', { name: 'Accept draw' }).click();
  await expect.poll(() => a.evaluate(() => pawnch.match.game.result?.reason)).toBe('agreement');
});

test('leaving shows a clear notice with a way forward', async ({ browser }) => {
  test.setTimeout(90000);
  const { a, b } = await pair(browser);
  await b.context().close();
  await expect(a.locator('.notice')).toBeVisible({ timeout: 25000 });
  await expect(a.locator('.notice button').first()).toBeVisible();
  await expect(a.locator('.status')).toHaveText('Waiting for connection');
});
