import type { Color } from '../core/game';
import type { BoardPoint } from '../core/board-math';

export interface Landmark { x: number; y: number; z: number }
export interface Point { x: number; y: number }

/** One hand as the detector reports it, in image coordinates from 0 to 1, not mirrored. */
export interface DetectedHand { landmarks: Landmark[]; handedness: 'Left' | 'Right' }
export interface HandFrame {
  hands: DetectedHand[];
  /** Capture time on the performance.now() clock. */
  time: number;
  /** Image width divided by height. */
  aspect: number;
}

/** One hand after mirroring and scaling: units are image heights, x grows to the player's right. */
export interface Pose {
  points: Landmark[];
  mid: Point;
  size: number;
  ratio: number;
  handedness: 'Left' | 'Right';
}

const d3 = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function toPose(h: DetectedHand, aspect: number): Pose {
  const points = h.landmarks.map((p) => ({ x: (1 - p.x) * aspect, y: p.y, z: p.z * aspect }));
  // Two palm measures, so the size holds up whether the hand tips forward or turns sideways.
  const size = Math.max(d3(points[0], points[9]), d3(points[5], points[17]) * 1.35, 1e-4);
  const [a, b] = [points[4], points[8]];
  return { points, size, ratio: d3(a, b) / size, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, handedness: h.handedness };
}

export type Quad = [Point, Point, Point, Point];

/** Comfortable default reach, in camera fractions, for an elbow resting below a laptop camera. */
export const DEFAULT_REACH: [number, number][] = [[0.3, 0.3], [0.7, 0.3], [0.68, 0.64], [0.32, 0.64]];

/** Perspective transform that sends a four-cornered area to the unit square. */
export function quadToUnit(q: Quad): (p: Point) => Point {
  // Unit square to quad (Heckbert), then invert the 3x3.
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x, c = p0.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y, f = p0.y;
  const m = [e - f * h, c * h - b, b * f - c * e, f * g - d, a - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  return ({ x, y }) => {
    const w = m[6] * x + m[7] * y + m[8] || 1e-9;
    return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
  };
}

/** The reach corners land just outside the corner squares' centres, so edges are easy to reach. */
const HALF_SPAN = 3.85;

export function unitToBoard(p: Point, side: Color): BoardPoint {
  const s = side === 'w' ? 1 : -1;
  const lim = (v: number) => Math.max(-4.7, Math.min(4.7, v));
  return { x: s * lim((p.x - 0.5) * 2 * HALF_SPAN), z: s * lim((p.y - 0.5) * 2 * HALF_SPAN) };
}

/** Keeps following the first hand shown. Other hands are ignored until it has been gone for a while. */
export class HandLock {
  private last: { x: number; y: number; time: number; handedness: string } | null = null;
  static readonly FORGET = 700;

  pick(hands: DetectedHand[], time: number): DetectedHand | null {
    if (this.last && time - this.last.time > HandLock.FORGET) this.last = null;
    let best: DetectedHand | null = null, bestD = Infinity;
    for (const h of hands) {
      if (!this.last) { best = h; break; }
      const w = h.landmarks[9], d = Math.hypot(w.x - this.last.x, w.y - this.last.y) + (h.handedness === this.last.handedness ? 0 : 0.12);
      if (d < bestD) { bestD = d; best = h; }
    }
    // A jump across the picture is a different hand, not the same one moving.
    if (best && this.last && bestD > 0.24 + (time - this.last.time) * 0.0006) best = null;
    if (best) this.last = { x: best.landmarks[9].x, y: best.landmarks[9].y, time, handedness: best.handedness };
    return best;
  }
  reset(): void { this.last = null; }
}

/** Pinch state with separate thresholds for closing and opening, and a short run of agreeing frames. */
export class Pinch {
  closed = false;
  private run = 0;
  grab = 0.31;
  release = 0.44;

  constructor(private frames = 2) {}

  /** Fits the thresholds to one player's hand. */
  calibrate(closed: number, open: number): void {
    const span = Math.max(0.25, open - closed);
    this.grab = closed + span * 0.3;
    this.release = closed + span * 0.5;
  }

  /** Returns 'close' or 'open' on the frame the state changes. */
  next(ratio: number): 'close' | 'open' | null {
    const want = this.closed ? ratio < this.release : ratio < this.grab;
    if (want === this.closed) { this.run = 0; return null; }
    if (++this.run < this.frames) return null;
    this.run = 0;
    this.closed = want;
    return want ? 'close' : 'open';
  }
  /** 0 with fingers wide open, 1 at the point of grabbing. */
  progress(ratio: number): number { return Math.max(0, Math.min(1, 1 - (ratio - this.grab) / Math.max(0.2, this.grab * 1.2))); }
  reset(): void { this.closed = false; this.run = 0; }
}
