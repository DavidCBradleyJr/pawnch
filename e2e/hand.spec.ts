import { expect, test, type Page } from '@playwright/test';
import { fakeHand, frameOf, type FakeHand } from '../tests/fake-hand';
import { fen, open } from './helpers';

/** Plays through the real app with synthetic landmarks in place of the camera. Everything after detection is the shipped code. */
class Player {
  hand: FakeHand = { x: 0.5, y: 0.5, ratio: 0.8 };
  constructor(private page: Page) {}

  static async start(page: Page, begin: () => void) {
    await page.evaluate(begin);
    await page.evaluate(() => {
      const a = window.pawnch as never as { hand: Record<string, unknown>; stage: { renderer: { setAnimationLoop(f: null): void } }; handChanged(): void };
      a.stage.renderer.setAnimationLoop(null);
      (window as never as { t: number }).t = performance.now();
      performance.now = () => (window as never as { t: number }).t;
      a.hand.enabled = true;
      (a.hand.tracker as { mode: string }).mode = 'worker CPU';
      a.handChanged();
    });
    const p = new Player(page);
    await p.move({}, 800);
    return p;
  }
  async move(to: Partial<FakeHand>, ms: number) {
    const from = { ...this.hand }, frames = [];
    const n = Math.round(ms / 33);
    for (let i = 1; i <= n; i++) {
      const u = i / n, e = u * u * (3 - 2 * u);
      for (const k of ['x', 'y', 'ratio'] as const) if (to[k] !== undefined) this.hand[k] = from[k] + (to[k]! - from[k]) * e;
      frames.push(frameOf([fakeHand(this.hand)], 0));
    }
    return this.page.evaluate((list) => {
      const w = window as never as { t: number }, a = window.pawnch as never as { hand: { onFrame(f: unknown): void; input: { view: { aim: { x: number; z: number } } } }; tick(dt: number, t: number): void };
      for (const f of list) { w.t += 16.5; a.tick(1 / 60, w.t / 1000); w.t += 16.5; a.hand.onFrame({ ...f, time: w.t }); a.tick(1 / 60, w.t / 1000); }
      return a.hand.input.view.aim;
    }, frames);
  }
  async aim(sq: string) {
    const s = await this.page.evaluate(() => (window.pawnch.stage.side === 'w' ? 1 : -1));
    const t = { x: (sq.charCodeAt(0) - 100.5) * s, z: (4.5 - Number(sq[1])) * s };
    await this.move({ x: 0.5 + (t.x / 7.7) * 0.4, y: 0.47 + (t.z / 7.7) * 0.34 }, 360);
    for (let i = 0; i < 3; i++) {
      const v = await this.move({}, 130);
      this.hand.x += (t.x - v.x * s) * 0.04; this.hand.y += (t.z - v.z * s) * 0.035;
    }
    await this.move({}, 260);
  }
  async pinch() { await this.move({ ratio: 0.1 }, 170); await this.move({}, 130); }
  async open() { await this.move({ ratio: 0.8 }, 170); await this.move({}, 130); }
  async play(from: string, to: string) { await this.aim(from); await this.pinch(); await this.aim(to); await this.open(); }
  /** Steers until the wanted dialog button is the one the hand is over, then pinches. */
  async press(name: string) {
    for (let i = 0; i < 40; i++) {
      const at = await this.page.evaluate((n) => {
        const c = document.querySelector('.hand-cursor')!.getBoundingClientRect(), b = [...document.querySelectorAll('.dialog button')].find((x) => x.textContent!.includes(n))!;
        const r = b.getBoundingClientRect();
        return { over: b.classList.contains('hand-over'), dx: r.left + r.width / 2 - c.left, dy: r.top + r.height / 2 - c.top };
      }, name);
      if (at.over && Math.hypot(at.dx, at.dy) < 30) break;
      this.hand.x += at.dx * 0.00045; this.hand.y += at.dy * 0.0006;
      await this.move({}, 100);
    }
    await this.pinch(); await this.open();
  }
}

test('silhouette, reticle and grab point coincide in all four corners, open and pinched', async ({ page }) => {
  await open(page);
  const p = await Player.start(page, () => window.pawnch.startLocal('RN2K1NR/PP4PP/8/8/8/8/PP4PP/RN2k1NR w - - 0 1'));
  for (const sq of ['a1', 'h1', 'a8', 'h8']) {
    await p.aim(sq);
    const check = () => page.evaluate((s) => {
      const { hand, stage, interaction } = window.pawnch;
      const u = hand.silhouette.mesh.material.uniforms, pts = u.uP.value as { x: number; y: number }[], a = u.uAnchor.value as { x: number; y: number };
      const tip = { x: a.x + ((pts[4].x + pts[8].x) / 2) * u.uUnit.value, y: a.y + ((pts[4].y + pts[8].y) / 2) * u.uUnit.value };
      const g = stage.toScreen(hand.grab);
      return { gap: Math.hypot(tip.x - g.x, tip.y - g.y), at: { x: hand.grab.x, z: hand.grab.z }, held: interaction.held?.from ?? null, hover: interaction.hover, s };
    }, sq);
    const before = await check();
    expect(before.gap, sq).toBeLessThan(0.5);
    expect(before.at.x).toBeCloseTo(sq.charCodeAt(0) - 100.5, 0);
    await p.pinch();
    const after = await check();
    expect(after.gap, sq).toBeLessThan(0.5);
    if (after.held) expect(after.held).toBe(before.hover);
    await p.open();
  }
});

test('a whole game, promotion and the end screen, using only the hand', async ({ page }) => {
  const errors = await open(page);
  const p = await Player.start(page, () => window.pawnch.startLocal('7k/P5pp/8/8/8/8/8/K7 w - - 0 1'));
  await p.play('a7', 'a8');
  await expect(page.locator('.promotion')).toBeVisible();
  await p.press('Rook');
  expect(await fen(page)).toMatch(/^R6k/);
  expect(await page.evaluate(() => window.pawnch.match!.game.result)).toEqual({ winner: 'w', reason: 'checkmate' });
  await expect(page.locator('.over')).toBeVisible();
  await p.press('Play again');
  expect(await page.evaluate(() => window.pawnch.match!.game.ply)).toBe(0);
  expect(errors).toEqual([]);
});

test('hand and mouse can take turns in one game', async ({ page }) => {
  await open(page, { quality: 'low' });
  const p = await Player.start(page, () => window.pawnch.startLocal());
  await p.play('e2', 'e4');
  expect(await fen(page)).toContain('4P3');
  await page.evaluate(() => {
    const send = (type: string, sq: string) => window.pawnch.interaction.handle({ type: type as 'grab', source: 'mouse', square: sq as 'e7', point: null, time: performance.now() });
    window.pawnch.hand.standDown();
    send('grab', 'e7'); send('move', 'e5'); send('release', 'e5');
  });
  expect(await fen(page)).toContain('4p3');
  await p.move({}, 600);
  await p.play('g1', 'f3');
  expect(await fen(page)).toContain('5N2');
});

test('camera refused: clear message, mouse still works', async ({ page }) => {
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); });
  await open(page);
  await page.evaluate(() => window.pawnch.startLocal());
  await page.getByRole('button', { name: 'Hand' }).click();
  await expect(page.getByText('never leaves it')).toBeVisible();
  // The mirroring is for the camera picture only, and the dimmed backdrop fills the page.
  const dialog = page.locator('[data-dialog=camera]');
  await expect(dialog).toHaveCSS('scale', 'none');
  expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize()! });
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByText('The camera is blocked')).toBeVisible();
  expect(await page.evaluate(() => window.pawnch.hand.enabled)).toBe(false);
});

test('real detector in the worker, and the camera stops with hand mode', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith('http://localhost')) external.push(r.url()); });
  const errors = await open(page);
  await page.evaluate(() => window.pawnch.startLocal());
  await page.getByRole('button', { name: 'Hand' }).click();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await page.waitForFunction(() => window.pawnch.hand.tracker.rate > 0, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.pawnch.hand.tracker.mode)).toContain('worker');
  // Nobody is made to calibrate, and it is there for those who want it.
  const guide = page.getByRole('dialog', { name: 'Calibrate your hand' });
  await expect(guide).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
  await expect(guide).toBeVisible();
  await guide.getByRole('button', { name: 'Skip' }).click();
  await expect(guide).toHaveCount(0);
  await page.evaluate(() => { (window as never as { track: MediaStreamTrack }).track = window.pawnch.hand.tracker.media!.getTracks()[0]; });
  await page.getByRole('button', { name: 'Hand' }).click();
  expect(await page.evaluate(() => (window as never as { track: MediaStreamTrack }).track.readyState)).toBe('ended');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('calibrating is a choice when hand mode starts, and a saved calibration can be cleared', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.pawnch.startLocal());
  await page.getByRole('button', { name: 'Hand' }).click();
  await page.getByRole('button', { name: 'Calibrate first' }).click();
  await expect(page.getByRole('dialog', { name: 'Calibrate your hand' })).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => {
    window.pawnch.hand.disable();
    window.pawnch.settings.set('calibration', { corners: [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]], closed: 0.15, open: 0.8 });
  });
  await page.getByRole('button', { name: 'Hand' }).click();
  await expect(page.getByText('Your saved calibration will be used')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Use standard hand settings' }).click();
  expect(await page.evaluate(() => window.pawnch.settings.values.calibration)).toBeNull();
});

test('starting a game asks about the webcam, and the camera runs only during the game', async ({ page }) => {
  await open(page);
  const on = () => page.evaluate(() => window.pawnch.hand.enabled);
  await page.getByRole('button', { name: 'Fight the computer' }).click();
  await page.getByRole('button', { name: 'Use my webcam' }).click();
  expect(await on()).toBe(false);
  await page.getByRole('button', { name: 'Start' }).click();
  expect(await on()).toBe(true);
  await page.evaluate(() => window.pawnch.quitToMenu());
  expect(await on()).toBe(false);
  await page.getByRole('button', { name: 'Fight the computer' }).click();
  await page.getByRole('button', { name: 'Mouse or touch' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  expect(await on()).toBe(false);
  await page.evaluate(() => window.pawnch.quitToMenu());
  await page.getByRole('button', { name: 'Play a friend online' }).click();
  await page.getByRole('button', { name: 'Use my webcam' }).click();
  await expect(page.getByRole('button', { name: 'Create a room' })).toBeVisible();
});
