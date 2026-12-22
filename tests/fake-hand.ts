import type { DetectedHand, HandFrame, Landmark } from '../src/hand/geometry';

/** A right hand, palm to the camera, in palm lengths from the wrist. x is already mirrored, as the player sees it. */
const BASE: [number, number][] = [
  [0, 0], [-0.35, -0.2], [-0.6, -0.5], [-0.72, -0.8], [-0.75, -1.05],
  [-0.33, -0.95], [-0.42, -1.3], [-0.46, -1.52], [-0.48, -1.72],
  [0, -1], [0, -1.42], [0, -1.68], [0, -1.9],
  [0.28, -0.92], [0.33, -1.28], [0.36, -1.5], [0.38, -1.7],
  [0.52, -0.78], [0.62, -1.05], [0.68, -1.2], [0.73, -1.36],
];

export interface FakeHand { x: number; y: number; ratio: number; size?: number; handedness?: 'Left' | 'Right'; bias?: number }

/**
 * Builds detector output for a hand whose pinch midpoint, with fingers open, would be at (x, y) in
 * mirrored camera fractions. Closing moves the index `bias` of the way and the thumb the rest, so
 * the midpoint drifts as it does on a real hand.
 */
export function fakeHand({ x, y, ratio, size = 0.17, handedness = 'Right', bias = 0.75 }: FakeHand, aspect = 4 / 3): DetectedHand {
  const pts = BASE.map(([a, b]) => ({ x: a, y: b }));
  const t = pts[4], i = pts[8], gap = Math.hypot(t.x - i.x, t.y - i.y), mid = { x: (t.x + i.x) / 2, y: (t.y + i.y) / 2 };
  const ux = (t.x - i.x) / gap, uy = (t.y - i.y) / gap, need = gap - ratio;
  const move = (k: number, d: number) => { pts[k] = { x: pts[k].x + ux * d, y: pts[k].y + uy * d }; };
  move(8, need * bias); move(7, need * bias * 0.6); move(6, need * bias * 0.2); move(4, -need * (1 - bias)); move(3, -need * (1 - bias) * 0.5);
  const landmarks: Landmark[] = pts.map((p) => ({ x: 1 - (x + ((p.x - mid.x) * size) / aspect), y: y + (p.y - mid.y) * size, z: 0 }));
  return { landmarks, handedness };
}
export const frameOf = (hands: DetectedHand[], time: number, aspect = 4 / 3): HandFrame => ({ hands, time, aspect });
