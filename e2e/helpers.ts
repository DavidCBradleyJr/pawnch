import type { Page } from '@playwright/test';
import type { App } from '../src/app';

declare global { interface Window { pawnch: App } }

/** Opens the game with graphics low, because test machines draw in software. */
export async function open(page: Page, settings: Record<string, unknown> = {}, path = '/?debug'): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((s) => {
    if (!localStorage.getItem('pawnch.settings.v1')) localStorage.setItem('pawnch.settings.v1', JSON.stringify(s));
  }, { quality: 'low', fights: 'off', ...settings });
  await page.goto(path);
  await page.waitForFunction(() => window.pawnch);
  return errors;
}

/** Page coordinates of the middle of a square, or of the piece on it. */
export const xy = (page: Page, sq: string, height = 0) => page.evaluate(([s, y]) => {
  const { stage } = window.pawnch;
  const v = stage.camera.position.clone().set((s as string).charCodeAt(0) - 100.5, y as number, 4.5 - Number((s as string)[1]));
  return stage.toScreen(v);
}, [sq, height] as const);

export const fen = (page: Page) => page.evaluate(() => window.pawnch.match?.game.fen ?? '');
/** Runs the animation clock forward until the camera and pieces are at rest. Software rendering is too slow to wait for. */
export const still = (page: Page) => page.evaluate(() => {
  const app = window.pawnch as unknown as { tick(dt: number, t: number): void; stage: { render(): void } };
  for (let i = 0; i < 60; i++) app.tick(0.05, performance.now() / 1000);
});
