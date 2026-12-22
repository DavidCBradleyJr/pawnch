import type { Color, Square } from './game';

/** A point on the board plane, in squares. a1 is (-3.5, 3.5); h8 is (3.5, -3.5). */
export interface BoardPoint { x: number; z: number }

export function squareToPoint(sq: Square): BoardPoint {
  return { x: sq.charCodeAt(0) - 97 - 3.5, z: 3.5 - (Number(sq[1]) - 1) };
}

export function pointToSquare(p: BoardPoint): Square | null {
  const f = Math.floor(p.x + 4), r = Math.floor(4 - p.z);
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return (String.fromCharCode(97 + f) + (r + 1)) as Square;
}

export const dist = (a: BoardPoint, b: BoardPoint) => Math.hypot(a.x - b.x, a.z - b.z);
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
/** Frame-rate independent blend factor. `rate` is roughly 1 / time constant. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Moves a square by screen directions, from the point of view of `side`. */
export function stepSquare(sq: Square, dx: number, dy: number, side: Color): Square {
  const s = side === 'w' ? 1 : -1;
  const f = clamp(sq.charCodeAt(0) - 97 + dx * s, 0, 7);
  const r = clamp(Number(sq[1]) - 1 + dy * s, 0, 7);
  return (String.fromCharCode(97 + f) + (r + 1)) as Square;
}
