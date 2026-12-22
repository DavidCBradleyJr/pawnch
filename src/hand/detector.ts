import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { DetectedHand } from './geometry';

// The runtime reports ordinary start-up notes through console.error. Keep real errors, quiet the notes.
const report = console.error.bind(console);
console.error = (...a: unknown[]) => (/^(INFO|I\d{4}|W\d{4})/.test(String(a[0])) ? console.debug(...a) : report(...a));

export type Delegate = 'GPU' | 'CPU';

/** Loads the self-hosted hand model. `base` is the site root, so nothing comes from a third party. */
export async function createDetector(base: string, delegate: Delegate, inWorker: boolean): Promise<HandLandmarker> {
  const files = await FilesetResolver.forVisionTasks(new URL('mediapipe', base).href, inWorker);
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('models/hand_landmarker.task', base).href, delegate },
    runningMode: 'VIDEO',
    // Two, so a second hand can be recognised and ignored instead of stealing the lock.
    numHands: 2,
    minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
}

export const toHands = (r: HandLandmarkerResult): DetectedHand[] => r.landmarks.map((landmarks, i) => ({
  landmarks: landmarks.map(({ x, y, z }) => ({ x, y, z })),
  handedness: r.handedness[i]?.[0]?.categoryName === 'Left' ? 'Left' : 'Right',
}));
