import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandFrame } from './geometry';
import type { FromWorker, ToWorker } from './hand.worker';

export type TrackerMode = 'worker GPU' | 'worker CPU' | 'main thread' | 'off';

export class CameraError extends Error {}

/** Plain-language reasons, each with a way forward. */
function explain(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The camera is blocked, so the mouse and touch stay on. To play by hand, allow the camera for this site in your browser settings and press Hand again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found, so the mouse and touch stay on. Plug one in and press Hand again.';
  if (name === 'NotReadableError') return 'Another app is using the camera. Close it and press Hand again. The mouse and touch still work.';
  if (!navigator.mediaDevices) return 'The camera needs a secure (https) page. The mouse and touch still work.';
  return 'The camera could not start. The mouse and touch still work.';
}

/**
 * Owns the camera and the detector. Frames go to a worker one at a time; anything that
 * arrives while it is busy is dropped, so results are always about the newest picture.
 */
export class HandTracker {
  readonly video = document.createElement('video');
  mode: TrackerMode = 'off';
  /** Detections per second. */
  rate = 0;
  /** Milliseconds spent on the last detection. */
  cost = 0;
  onFrame: (f: HandFrame) => void = () => undefined;
  onFatal: (message: string) => void = () => undefined;

  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private local: HandLandmarker | null = null;
  private busy = false;
  private sentAt = 0;
  private lastTime = 0;
  private lastResult = 0;
  private run = 0;
  /** At most one detection per this many ms. The app raises it when drawing falls behind. */
  minGap = 0;
  /** Only used by the main-thread fallback. */
  private pace = 0;

  constructor() { this.video.playsInline = true; this.video.muted = true; }

  async start(): Promise<void> {
    const run = ++this.run;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 60 } } });
    } catch (e) { throw new CameraError(explain(e)); }
    if (run !== this.run) { this.stopStream(); return; }
    this.stream.getVideoTracks()[0].addEventListener('ended', () => { if (run === this.run) this.onFatal('The camera was disconnected. The mouse and touch still work.'); });
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => undefined);
    await this.prepare(run);
    if (run === this.run) this.loop(run);
  }

  stop(): void {
    this.run++;
    this.stopStream();
    this.worker?.terminate(); this.worker = null;
    this.local?.close(); this.local = null;
    this.mode = 'off'; this.busy = false; this.rate = 0;
  }
  get running(): boolean { return this.stream !== null; }
  get media(): MediaStream | null { return this.stream; }

  private stopStream(): void {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.video.srcObject = null;
  }

  private async prepare(run: number): Promise<void> {
    for (const delegate of ['GPU', 'CPU'] as const) {
      if (await this.tryWorker(delegate)) { this.mode = `worker ${delegate}`; return; }
      if (run !== this.run) return;
    }
    await this.useMainThread();
  }

  private tryWorker(delegate: 'GPU' | 'CPU'): Promise<boolean> {
    this.worker?.terminate();
    return new Promise((resolve) => {
      let worker: Worker;
      try { worker = new Worker(new URL('./hand.worker.ts', import.meta.url), { type: 'module' }); } catch { resolve(false); return; }
      this.worker = worker;
      const timer = setTimeout(() => done(false), 25_000);
      const done = (ok: boolean) => { clearTimeout(timer); if (!ok) { worker.terminate(); if (this.worker === worker) this.worker = null; } resolve(ok); };
      worker.onerror = (e) => { e.preventDefault(); done(false); void this.demote(worker); };
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'ready') done(true);
        else if (data.type === 'failed') { done(false); void this.demote(worker); } else this.receive(data);
      };
      worker.postMessage({ type: 'init', base: document.baseURI, delegate } satisfies ToWorker);
    });
  }

  /** A worker that worked and then broke: step down to the next option without ending hand mode. */
  private async demote(worker: Worker): Promise<void> {
    if (this.mode === 'off' || this.worker !== worker && this.worker !== null) return;
    const run = this.run, was = this.mode;
    this.mode = 'off'; this.busy = false;
    if (was === 'worker GPU' && await this.tryWorker('CPU')) this.mode = 'worker CPU';
    else if (run === this.run) await this.useMainThread();
  }

  private async useMainThread(): Promise<void> {
    try {
      const { createDetector } = await import('./detector');
      this.local = await createDetector(document.baseURI, 'CPU', false);
      this.mode = 'main thread';
      this.pace = 90;
    } catch { this.onFatal('Hand tracking could not start on this device. The mouse and touch still work.'); }
  }

  private receive(r: { hands: HandFrame['hands']; time: number; aspect: number; cost: number }): void {
    this.busy = false;
    this.cost = r.cost;
    const now = performance.now();
    if (this.lastResult) this.rate += (1000 / Math.max(1, now - this.lastResult) - this.rate) * 0.1;
    this.lastResult = now;
    this.onFrame({ hands: r.hands, time: r.time, aspect: r.aspect });
  }

  private loop(run: number): void {
    const next = () => {
      if (run !== this.run) return;
      if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(() => void step()); else requestAnimationFrame(() => void step());
    };
    const step = async () => {
      if (run !== this.run) return;
      const now = performance.now();
      // A detection that never comes back must not freeze tracking for good.
      if (this.busy && now - this.sentAt > 4000) { this.busy = false; if (this.worker) void this.demote(this.worker); }
      if (!this.busy && this.video.videoWidth && now - this.lastTime >= Math.max(this.pace, this.minGap) && now > this.lastTime) {
        this.lastTime = now;
        if (this.worker && this.mode !== 'off') {
          this.busy = true; this.sentAt = now;
          try {
            const bitmap = await createImageBitmap(this.video);
            if (run !== this.run || !this.worker) { bitmap.close(); return; }
            this.worker.postMessage({ type: 'frame', bitmap, time: now } satisfies ToWorker, [bitmap]);
          } catch { this.busy = false; }
        } else if (this.local) {
          const { toHands } = await import('./detector');
          const hands = toHands(this.local.detectForVideo(this.video, now)), cost = performance.now() - now;
          this.pace = Math.max(80, cost * 2.5);
          this.receive({ hands, time: now, aspect: this.video.videoWidth / this.video.videoHeight, cost });
        }
      }
      next();
    };
    next();
  }
}
