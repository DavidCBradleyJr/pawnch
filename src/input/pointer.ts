import type { Square } from '../core/game';
import type { BoardPoint } from '../core/board-math';
import type { InputSink } from './types';

export interface PointerView {
  /** Where a screen position meets the board plane, or null when far off the board. */
  boardPoint(clientX: number, clientY: number): BoardPoint | null;
  /** The frontmost piece under a screen position whose square passes `filter`. */
  pickPiece(clientX: number, clientY: number, filter: (sq: Square) => boolean): Square | null;
  orbit(dx: number, dy: number): void;
  zoom(factor: number): void;
}

export interface PointerHooks {
  /** Squares worth picking right now: movable pieces, or targets of the selected piece. */
  interesting(sq: Square): boolean;
  isHolding(): boolean;
  /** Offered every press first. Return true to swallow the gesture, as fights do. */
  intercept(phase: 'down' | 'move' | 'up', e: PointerEvent): boolean;
  /** Any mouse or touch activity, so other input modes can stand down. */
  active(source: 'mouse' | 'touch'): void;
}

const TOUCH_LIFT = 46;

/** Mouse and touch. Drags pieces, or orbits and zooms when the press lands on empty space. */
export class PointerInput {
  private pointers = new Map<number, { x: number; y: number }>();
  private mode: 'none' | 'piece' | 'orbit' | 'pinch' | 'swallowed' = 'none';
  private start = { x: 0, y: 0, t: 0 };
  private moved = 0;
  private pinchDist = 0;
  private dragSince = 0;
  private abort = new AbortController();

  constructor(private el: HTMLElement, private view: PointerView, private hooks: PointerHooks, private sink: InputSink) {
    const opts = { signal: this.abort.signal };
    el.addEventListener('pointerdown', this.down, opts);
    el.addEventListener('pointermove', this.move, opts);
    el.addEventListener('pointerup', this.up, opts);
    el.addEventListener('pointercancel', this.cancel, opts);
    el.addEventListener('pointerleave', (e) => {
      if (this.mode === 'none' && e.pointerType === 'mouse') this.sink({ type: 'hover', source: 'mouse', point: null, time: performance.now() });
    }, opts);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.view.zoom(Math.exp(e.deltaY * 0.0012)); }, { ...opts, passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
  }

  dispose(): void { this.abort.abort(); }

  private src(e: PointerEvent): 'mouse' | 'touch' { return e.pointerType === 'mouse' ? 'mouse' : 'touch'; }

  private send(type: 'hover' | 'grab' | 'move' | 'release', e: PointerEvent, tap = false): void {
    const source = this.src(e);
    // The held piece rides above the finger, easing up over the first moments of the drag.
    const dragging = source === 'touch' && (type === 'move' || (type === 'release' && !tap));
    if (dragging) this.dragSince ||= performance.now();
    const lift = dragging ? TOUCH_LIFT * Math.min(1, (performance.now() - this.dragSince) / 140) : 0;
    const x = e.clientX, y = e.clientY - lift;
    const square = type === 'hover' || type === 'grab' ? this.view.pickPiece(x, y, (s) => this.hooks.interesting(s)) ?? undefined : undefined;
    this.sink({ type, source, point: this.view.boardPoint(x, y), square, tap, time: performance.now() });
  }

  private down = (e: PointerEvent): void => {
    this.hooks.active(this.src(e));
    this.el.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      if (this.mode === 'piece') this.sink({ type: 'cancel', source: this.src(e), point: null, time: performance.now() });
      this.mode = 'pinch';
      this.pinchDist = this.spread();
      return;
    }
    if (this.pointers.size > 2) return;
    this.start = { x: e.clientX, y: e.clientY, t: performance.now() };
    this.moved = 0;
    this.dragSince = 0;
    if (this.hooks.intercept('down', e)) { this.mode = 'swallowed'; return; }
    if (e.button === 0) this.send('grab', e);
    this.mode = e.button === 0 && this.hooks.isHolding() ? 'piece' : 'orbit';
  };

  private move = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) this.hooks.active('mouse');
      if (e.pointerType === 'mouse') this.send('hover', e);
      return;
    }
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.moved = Math.max(this.moved, Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y));
    if (this.mode === 'swallowed') this.hooks.intercept('move', e);
    else if (this.mode === 'piece') { if (this.moved > this.slop(e)) this.send('move', e); }
    else if (this.mode === 'orbit') this.view.orbit(dx, dy);
    else if (this.mode === 'pinch') {
      const d = this.spread();
      if (d > 0 && this.pinchDist > 0) this.view.zoom(this.pinchDist / d);
      this.pinchDist = d;
      this.view.orbit(dx / 2, dy / 2);
    }
  };

  private up = (e: PointerEvent): void => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.mode === 'swallowed') this.hooks.intercept('up', e);
    else if (this.mode === 'piece') {
      const tap = this.moved <= this.slop(e) && performance.now() - this.start.t < 450;
      this.send('release', e, tap);
    }
    if (!this.pointers.size) this.mode = 'none';
  };

  private cancel = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.mode === 'piece') this.sink({ type: 'cancel', source: this.src(e), point: null, time: performance.now() });
    if (!this.pointers.size) this.mode = 'none';
  };

  private slop(e: PointerEvent): number { return e.pointerType === 'mouse' ? 5 : 12; }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}
