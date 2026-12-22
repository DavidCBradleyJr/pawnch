import type { HandCalibration } from '../core/settings';
import type { Pose } from './geometry';

export type CalibrationStep = 'rest' | 'far-left' | 'far-right' | 'near-right' | 'near-left' | 'pinch' | 'done';
const CORNERS: CalibrationStep[] = ['far-left', 'far-right', 'near-right', 'near-left'];
const DIR: Record<string, [number, number]> = { 'far-left': [-1, -1], 'far-right': [1, -1], 'near-right': [1, 1], 'near-left': [-1, 1] };

const STEADY_SPEED = 0.16; // image heights per second
const MIN_REACH = 0.045;

/** Learns one player's comfortable reach and pinch. Fed with poses, returns what to show. */
export class Calibrator {
  step: CalibrationStep = 'rest';
  /** 0 to 1 within the current step. */
  progress = 0;
  pinches = 0;
  result: HandCalibration | null = null;
  /** Current position within the learned area, for the on-screen guide. */
  at: { x: number; y: number } = { x: 0.5, y: 0.5 };
  readonly corners: [number, number][] = [];

  private centre = { x: 0, y: 0 };
  private steady = 0;
  private last: { x: number; y: number; t: number } | null = null;
  private speed = 1;
  private open = 0.7;
  private lows: number[] = [];
  private low = 1;
  private down = false;

  feed(pose: Pose, aspect: number, time: number): void {
    const x = pose.mid.x / aspect, y = pose.mid.y;
    const dt = this.last ? Math.min(0.2, (time - this.last.t) / 1000) : 0;
    if (this.last && dt > 0) this.speed += (Math.hypot((x - this.last.x) * aspect, y - this.last.y) / dt - this.speed) * 0.4;
    this.last = { x, y, t: time };
    this.at = { x, y };
    if (this.step === 'pinch') return this.pinch(pose.ratio);
    if (this.step === 'done') return;

    let ok = this.speed < STEADY_SPEED;
    if (this.step !== 'rest') {
      const [sx, sy] = DIR[this.step];
      ok &&= (x - this.centre.x) * sx > MIN_REACH && (y - this.centre.y) * sy > MIN_REACH * 0.6;
    }
    this.steady = ok ? this.steady + dt : Math.max(0, this.steady - dt * 2);
    this.progress = Math.min(1, this.steady / 0.55);
    if (this.progress < 1) return;
    this.steady = this.progress = 0;
    if (this.step === 'rest') { this.centre = { x, y }; this.open = Math.max(0.45, pose.ratio); this.step = 'far-left'; return; }
    this.corners.push([x, y]);
    this.step = CORNERS[this.corners.length] ?? 'pinch';
  }

  private pinch(ratio: number): void {
    // Relative thresholds, because the real ones are what we are here to learn.
    this.open = Math.max(this.open * 0.995, ratio);
    if (!this.down && ratio < this.open * 0.55) { this.down = true; this.low = ratio; }
    if (this.down) {
      this.low = Math.min(this.low, ratio);
      if (ratio > this.low + (this.open - this.low) * 0.55) { this.down = false; this.lows.push(this.low); this.pinches++; }
    }
    this.progress = this.pinches / 3;
    if (this.pinches < 3) return;
    this.lows.sort((a, b) => a - b);
    this.result = { corners: squareUp(this.corners), closed: this.lows[1], open: this.open };
    this.step = 'done';
  }
}

/** Shrinks the area slightly so corners need no stretching, and repairs corners that would fold it over. */
export function squareUp(c: [number, number][]): [number, number][] {
  const cx = c.reduce((s, p) => s + p[0], 0) / 4, cy = c.reduce((s, p) => s + p[1], 0) / 4;
  const [a, b, d, e] = c;
  const convex = [[a, b, d], [b, d, e], [d, e, a], [e, a, b]].every(([p, q, r]) => (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > 1e-4);
  const quad = convex ? c : ((): [number, number][] => {
    const l = (a[0] + e[0]) / 2, r = (b[0] + d[0]) / 2, t = (a[1] + b[1]) / 2, m = (d[1] + e[1]) / 2;
    return [[l, t], [r, t], [r, m], [l, m]];
  })();
  return quad.map(([x, y]) => [cx + (x - cx) * 0.96, cy + (y - cy) * 0.96]);
}
