import type { Color } from './game';
import { other } from './game';

export interface TimeControl { initial: number; increment: number }
/** After every capture the next player gets this long before their clock starts, whatever their animation setting. */
export const CAPTURE_GRACE = 3000;

/** Chess clock. Never told about animations, so they cannot affect it. */
export class ChessClock {
  private left: Record<Color, number>;
  private running: Color | null = null;
  private since = 0;

  constructor(readonly control: TimeControl, private now: () => number = () => performance.now()) {
    this.left = { w: control.initial, b: control.initial };
  }

  /** `color` has just moved. Starts the opponent's clock, after the grace period if it was a capture. */
  moved(color: Color, capture: boolean): void {
    this.settle();
    this.left[color] += this.control.increment;
    this.start(other(color), capture ? CAPTURE_GRACE : 0);
  }
  start(color: Color, delay = 0): void { this.settle(); this.running = color; this.since = this.now() + delay; }
  stop(): void { this.settle(); this.running = null; }

  /** Holds everything still, including any grace period, until `resume`. */
  pause(): void { if (!this.running) return; this.held = this.grace; this.stop(); }
  resume(turn: Color): void { this.start(turn, this.held); this.held = 0; }
  private held = 0;

  remaining(color: Color): number {
    const used = this.running === color ? Math.max(0, this.now() - this.since) : 0;
    return Math.max(0, this.left[color] - used);
  }
  set(color: Color, ms: number): void {
    this.left[color] = ms;
    if (this.running === color) this.since = Math.max(this.since, this.now());
  }
  get active(): Color | null { return this.running; }
  /** Grace time still to run, in ms. */
  get grace(): number { return this.running ? Math.max(0, this.since - this.now()) : 0; }

  private settle(): void {
    if (!this.running) return;
    this.left[this.running] = this.remaining(this.running);
    this.since = Math.max(this.since, this.now());
  }
}
