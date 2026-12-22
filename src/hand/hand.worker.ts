import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { createDetector, toHands, type Delegate } from './detector';

export type ToWorker = { type: 'init'; base: string; delegate: Delegate } | { type: 'frame'; bitmap: ImageBitmap; time: number };
export type FromWorker =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'hands'; hands: ReturnType<typeof toHands>; time: number; aspect: number; cost: number };

const post = (m: FromWorker) => postMessage(m);
let detector: HandLandmarker | null = null;

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'init') {
    try {
      detector?.close();
      detector = await createDetector(data.base, data.delegate, true);
      post({ type: 'ready' });
    } catch (e) { post({ type: 'failed', message: String(e) }); }
    return;
  }
  const { bitmap, time } = data;
  try {
    if (!detector) return;
    const start = performance.now(), aspect = bitmap.width / bitmap.height;
    const hands = toHands(detector.detectForVideo(bitmap, time));
    post({ type: 'hands', hands, time, aspect, cost: performance.now() - start });
  } catch (e) { post({ type: 'failed', message: String(e) }); } finally { bitmap.close(); }
};
