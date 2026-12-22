import * as THREE from 'three';
import type { App } from '../app';
import { damp, lerp, squareToPoint, type BoardPoint } from '../core/board-math';
import { HEIGHT } from '../render/pieces/warriors';
import { h } from '../ui/dom';
import { Calibrator, type CalibrationStep } from './calibrator';
import type { HandFrame } from './geometry';
import { HandInput } from './hand-input';
import { Silhouette, type HandState } from './silhouette';
import { CameraError, HandTracker } from './tracker';

const HOVER_HEIGHT = 1.0;
/** Palm length on the board, in squares. Fixed, so the hand never swells or shrinks with camera distance. */
export const PALM = 0.98;

const STEPS: Record<CalibrationStep, [string, string]> = {
  rest: ['Rest your elbow on the desk', 'Hold your hand up with the fingers relaxed, and keep it still.'],
  'far-left': ['Up and to the left', 'Go only as far as feels easy, then hold still.'],
  'far-right': ['Up and to the right', 'Keep your elbow where it is, then hold still.'],
  'near-right': ['Down and to the right', 'Then hold still.'],
  'near-left': ['Down and to the left', 'Then hold still.'],
  pinch: ['Pinch three times', 'Touch your thumb and index finger, then open them.'],
  done: ['All set', ''],
};
const ARROW: Partial<Record<CalibrationStep, [number, number]>> = { 'far-left': [-1, -1], 'far-right': [1, -1], 'near-right': [1, 1], 'near-left': [-1, 1] };

/** Everything that exists only while the player uses their hand: camera, tracking, silhouette, preview. */
export class HandMode {
  readonly tracker = new HandTracker();
  readonly input: HandInput;
  readonly silhouette = new Silhouette();
  enabled = false;
  /** Pinch point in the 3D scene. The silhouette, reticle and shadow all hang from it. */
  readonly grab = new THREE.Vector3(0, HOVER_HEIGHT, 0);

  private calibrator: Calibrator | null = null;
  private yielded = false;
  private mouseAt = -Infinity;
  private seenAt = -Infinity;
  private over: HTMLButtonElement | null = null;
  private cursor = h('div', { class: 'hand-cursor', hidden: true }, h('i'));
  private preview: HTMLElement;
  private caption = h('span', {});
  private guide: ReturnType<typeof guide> | null = null;

  constructor(private app: App, private ui: HTMLElement) {
    this.input = new HandInput((e) => { if (!this.yielded) app.feed(e); }, () => {
      const i = app.interaction, held = i.held?.source === 'hand' && !i.held.selected ? i.held : null;
      return { hover: i.source === 'hand' ? i.hover : null, held, menu: app.dialogs.open ? (this.over ? this.over.textContent ?? 'button' : '') : null };
    });
    this.input.onPress = () => this.over?.click();
    this.tracker.onFrame = (f) => this.onFrame(f);
    this.tracker.onFatal = (m) => { this.disable(); app.toast(m, true, 8000); };
    this.tracker.video.className = 'camera-feed';
    this.preview = h('div', { class: 'preview panel', hidden: true }, this.caption);
    ui.append(this.preview, this.cursor);
    app.stage.overlay.add(this.silhouette.mesh);
    this.applySettings();
  }

  toggle(): void { if (this.enabled) this.disable(); else this.ask(); }

  /** Asks first, in plain words, before the browser's own camera prompt appears. Calibrating is always the player's choice. */
  private ask(calibrating = false): void {
    const saved = !!this.app.settings.values.calibration;
    const start = (label: string, calibrate: boolean, main: boolean) =>
      h('button', { type: 'button', class: main ? 'btn primary' : 'btn', onclick: () => { this.app.dialogs.close('camera'); void this.enable(calibrate); } }, label);
    this.app.dialogs.show({
      kind: 'camera', title: calibrating ? 'Calibrate your hand' : 'Play with your hand', body: [
        h('p', {}, 'Rest your elbow on the desk, pinch a piece to pick it up, and open your fingers to put it down.'),
        calibrating ? '' : h('p', {}, saved ? 'Your saved calibration will be used.' : 'You can start right away. Calibrating takes 15 seconds and fits the board to your own reach. It is also in Settings.'),
        h('p', { class: 'muted' }, 'Your camera is used only while hand mode is on. The video is read on this device and never leaves it.'),
        h('div', { class: 'actions' }, ...(calibrating
          ? [start('Start camera and calibrate', true, true)]
          : [start('Start playing', false, true), start(saved ? 'Calibrate again' : 'Calibrate first', true, false)])),
      ],
    });
  }

  async enable(calibrate = false): Promise<boolean> {
    if (this.enabled) return true;
    this.enabled = true;
    this.caption.textContent = 'Loading hand tracking';
    this.preview.prepend(this.tracker.video);
    this.applySettings();
    this.app.handChanged();
    try { await this.tracker.start(); } catch (e) {
      this.disable();
      this.app.toast(e instanceof CameraError ? e.message : 'Hand tracking could not start. The mouse and touch still work.', true, 9000);
      return false;
    }
    if (!this.enabled) return false;
    if (calibrate) this.calibrate();
    return true;
  }

  disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.endCalibration();
    this.tracker.stop();
    this.input.reset();
    this.applySettings();
    this.cursor.hidden = true;
    this.mark(null);
    this.app.handChanged();
  }

  /** The mouse or a finger moved: get out of the way until the hand is clearly in use again. */
  standDown(): void {
    this.mouseAt = performance.now();
    if (this.enabled && this.app.interaction.held?.source !== 'hand') this.yielded = true;
  }
  /** True while the hand is what the player is using. */
  get active(): boolean { return this.enabled && !this.yielded && this.input.view.visible; }

  applySettings(): void {
    const s = this.app.settings.values;
    this.input.style = s.grabStyle;
    this.input.setCalibration(s.calibration);
    this.preview.hidden = !this.enabled || !!this.calibrator;
    this.preview.classList.toggle('no-video', !s.showCamera);
    this.ui.classList.toggle('with-preview', !this.preview.hidden && s.showCamera);
  }

  calibrate(): void {
    // Still goes through the explanation and the player's own go-ahead before the camera starts.
    if (!this.enabled) { this.ask(true); return; }
    this.app.dialogs.closeAll();
    this.input.reset();
    this.calibrator = new Calibrator();
    this.guide?.el.remove();
    this.guide = guide(this.tracker.video, () => this.endCalibration());
    this.ui.append(this.guide.el);
    this.applySettings();
  }

  private endCalibration(): void {
    if (!this.calibrator) return;
    this.calibrator = null;
    this.guide?.el.remove();
    this.guide = null;
    this.preview.prepend(this.tracker.video);
    void this.tracker.video.play().catch(() => undefined);
    this.applySettings();
  }

  private onFrame(f: HandFrame): void {
    if (f.hands.length) this.seenAt = performance.now();
    this.input.frame(f);
    const c = this.calibrator, pose = this.input.pose;
    if (!c || !f.hands.length || !pose) return;
    c.feed(pose, f.aspect, f.time);
    this.guide?.update(c);
    if (c.step !== 'done' || !c.result) return;
    this.app.settings.set('calibration', c.result);
    this.app.toast('Calibrated. Pinch a piece to pick it up.');
    this.endCalibration();
  }

  update(dt: number, now: number): void {
    const { stage, view, interaction, dialogs } = this.app, v = this.input.view;
    if (!this.enabled) { this.silhouette.hide(dt); return; }
    this.input.side = stage.side;
    if (this.calibrator) { this.silhouette.hide(dt); this.cursor.hidden = true; return; }
    if (this.yielded && now - this.mouseAt > 500 && v.visible && (v.speed > 0.7 || v.closed)) this.yielded = false;
    const text = this.tracker.mode === 'off' ? 'Loading hand tracking' : now - this.seenAt > 1200 ? 'Raise your hand to play' : 'Stays on this device';
    if (this.caption.textContent !== text) this.caption.textContent = text;

    if (dialogs.open) this.aimAtButtons(v.aim); else { this.cursor.hidden = true; this.mark(null); }
    this.input.update(dt, now);
    if (dialogs.open || !v.visible || this.yielded || view.fighting) { this.silhouette.hide(dt); return; }

    const held = interaction.held?.source === 'hand' ? interaction.held : null;
    const target = held ? view.at(held.from) : interaction.hover ? view.at(interaction.hover) : undefined;
    const flat = stage.mode === 'top';
    // Hold the piece where it is really held, so magnetic snapping moves hand and piece together.
    const p: BoardPoint = held ? held.pos : v.aim;
    let y = HOVER_HEIGHT;
    if (target) {
      const top = HEIGHT[target.type] - 0.06;
      y = held ? top + target.root.position.y : lerp(HOVER_HEIGHT, top, 0.35 + 0.65 * v.pinch);
    }
    this.grab.set(p.x, this.grab.y + ((flat ? 0.12 : y) - this.grab.y) * damp(16, dt), p.z);
    if (!held) view.extraShadows.push({ x: p.x, z: p.z, size: 1.15, opacity: 0.42 });

    const anchor = stage.toScreen(this.grab), unit = this.pixelsPerSquare() * PALM;
    const state: HandState = v.lost ? 'lost' : held ? (held.legal || held.target === held.from ? 'hold' : 'illegal') : interaction.hover ? 'piece' : 'track';
    const px = this.pixelsPerSquare(), clear = [];
    if (held) {
      const at = target ? target.root.position.clone().setY(target.root.position.y + HEIGHT[target.type] * 0.5) : this.grab;
      clear.push({ ...stage.toScreen(at), r: px * 0.62, keep: 0.4 });
      for (const m of held.moves) { const s = squareToPoint(m.to); clear.push({ ...stage.toScreen(new THREE.Vector3(s.x, 0, s.z)), r: px * 0.5, keep: 0.4 }); }
    }
    this.silhouette.show({
      anchor, unit, shape: v.shape, state, pinch: v.pinch, dwell: v.dwell, nudge: v.nudge, opacity: this.app.settings.values.handOpacity, clear, time: now / 1000,
    }, dt);
  }

  private pixelsPerSquare(): number {
    const { stage } = this.app, a = stage.toScreen(this.grab);
    const right = new THREE.Vector3().setFromMatrixColumn(stage.camera.matrixWorld, 0).add(this.grab), b = stage.toScreen(right);
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** Spreads the hand's reach over the open dialog, and sticks to the nearest button. */
  private aimAtButtons(aim: BoardPoint): void {
    const top = this.app.dialogs.top, card = top?.querySelector('.card');
    const shown = !!card && this.input.view.visible && !this.yielded;
    this.cursor.hidden = !shown;
    if (!shown) return this.mark(null);
    const s = this.app.stage.side === 'w' ? 1 : -1, r = card.getBoundingClientRect();
    const x = r.left + r.width / 2 + ((aim.x * s) / 3.4) * (r.width / 2 + 24), y = r.top + r.height / 2 + ((aim.z * s) / 3.4) * (r.height / 2 + 24);
    this.cursor.style.transform = `translate(${x}px, ${y}px)`;
    this.cursor.style.setProperty('--ring', String(this.input.view.dwell || this.input.view.pinch));
    let best: HTMLButtonElement | null = null, bestD = 70;
    for (const b of top!.querySelectorAll<HTMLButtonElement>('button:not([disabled])')) {
      const q = b.getBoundingClientRect(), d = Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)) - (b === this.over ? 14 : 0);
      if (d < bestD) { bestD = d; best = b; }
    }
    this.mark(best);
  }
  private mark(b: HTMLButtonElement | null): void {
    if (this.over === b) return;
    this.over?.classList.remove('hand-over');
    (this.over = b)?.classList.add('hand-over');
  }
}

function guide(video: HTMLVideoElement, onskip: () => void) {
  const title = h('h2', {}), text = h('p', { class: 'muted' }), bar = h('i'), dot = h('b', { class: 'dot', hidden: true }), arrow = h('b', { class: 'arrow', hidden: true });
  const el = h('div', { class: 'guide panel', role: 'dialog', 'aria-label': 'Calibrate your hand' },
    h('div', { class: 'view' }, video, dot, arrow), h('div', { class: 'say' }, title, text, h('div', { class: 'meter' }, bar)),
    h('button', { type: 'button', class: 'btn', onclick: onskip }, 'Skip'));
  void video.play().catch(() => undefined);
  const update = (c: Calibrator) => {
    [title.textContent, text.textContent] = STEPS[c.step];
    if (c.step === 'pinch') text.textContent = `${STEPS.pinch[1]} ${c.pinches} of 3`;
    bar.style.width = `${c.progress * 100}%`;
    dot.hidden = false;
    dot.style.left = `${c.at.x * 100}%`; dot.style.top = `${c.at.y * 100}%`;
    const a = ARROW[c.step];
    arrow.hidden = !a;
    if (a) { arrow.style.left = `${c.at.x * 100 + a[0] * 12}%`; arrow.style.top = `${c.at.y * 100 + a[1] * 15}%`; arrow.style.rotate = `${Math.atan2(a[1], a[0])}rad`; }
  };
  [title.textContent, text.textContent] = STEPS.rest;
  return { el, update };
}
