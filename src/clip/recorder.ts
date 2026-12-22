import * as THREE from 'three';
import type { App } from '../app';
import type { Clip } from '../anim/director';
import { Game } from '../core/game';
import { squareToPoint } from '../core/board-math';

const TYPES = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const LEAD = 0.45, TAIL = 0.7, FPS = 30;
export type Shape = 'vertical' | 'landscape';
const SIZE: Record<Shape, { w: number; h: number }> = { vertical: { w: 720, h: 1280 }, landscape: { w: 1280, h: 720 } };

const format = () => (typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype) ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t)));
export const canRecord = (): boolean => format() !== undefined;

/** Plays the last cinematic again and films the board canvas. The camera feed is never part of that canvas. */
export class ClipRecorder {
  private run: { step(dt: number, t: number): void } | null = null;
  constructor(private app: App) {}

  get active(): boolean { return this.run !== null; }
  /** Drives the replay instead of the normal frame. */
  frame(dt: number, t: number): void { this.run?.step(dt, t); }

  async record(clip: Clip, before: string, shape: Shape, onprogress: (u: number) => void): Promise<File> {
    const { stage, view, director, audio, interaction } = this.app, type = format();
    if (!type || this.run) throw new Error('This browser cannot record video.');
    interaction.abandon();
    view.finish();
    const size = SIZE[shape], label = caption(size, 'PAWNCH');
    // Put the board back to how it stood, and take the two actors off it.
    view.sync(new Game(before).board(), false);
    view.status = { last: null, checked: null, responders: [] };
    view.hint = null; view.remote = null;
    const stars = clip.kind === 'fight' ? [clip.spec.from, clip.spec.at] : [clip.spec.attacker, clip.spec.king];
    for (const p of view.all) { const q = squareToPoint(p.square); if (stars.some((s) => Math.hypot(s.x - q.x, s.z - q.z) < 0.1)) p.root.visible = false; }
    const others = stage.overlay.children.filter((c) => c.visible);
    for (const c of others) c.visible = false;
    stage.overlay.add(label);
    stage.setRecording(size);

    const stream = stage.canvas.captureStream(FPS), sound = audio.tap();
    for (const a of sound?.stream.getAudioTracks() ?? []) stream.addTrack(a);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 }), parts: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    const show = director.replay(clip);
    let clock = 0, ended = 0;
    try {
      await new Promise<void>((done, fail) => {
        rec.onstop = () => done();
        rec.onerror = () => fail(new Error('The browser stopped recording.'));
        view.hidden = (x, z) => show.hides(x, z);
        show.update(0.0001);
        if (stage.shot) stage.cutTo(stage.shot);
        for (let i = 0; i < 12; i++) view.update(0.05, i * 0.05, interaction); // bystanders are already out of the way
        rec.start(500);
        this.run = {
          step: (dt, t) => {
            clock += dt;
            if (clock > LEAD && !ended && !show.update(dt)) { ended = clock; if (stage.shot) stage.cutTo(stage.shot); }
            view.update(dt, t, interaction);
            director.update(dt);
            stage.update(dt, t);
            stage.render(true);
            onprogress(Math.min(1, clock / (LEAD + show.score.end + TAIL + 0.3)));
            if (ended && clock - ended > TAIL && rec.state === 'recording') rec.stop();
          },
        };
      });
    } finally {
      this.run = null;
      show.finish();
      for (const t of stream.getTracks()) t.stop();
      sound?.stop();
      view.hidden = null;
      stage.overlay.remove(label); label.material.map?.dispose(); label.material.dispose();
      for (const c of others) c.visible = true;
      stage.setRecording(null);
      stage.releaseShot(true);
      this.app.restoreBoard();
    }
    const kind = type.split(';')[0];
    return new File(parts, `pawnch-${clip.kind === 'fight' ? 'fight' : 'checkmate'}.${kind === 'video/mp4' ? 'mp4' : 'webm'}`, { type: kind });
  }
}

function caption({ w, h }: { w: number; h: number }, text: string) {
  const c = document.createElement('canvas'), g = ((c.width = 512), (c.height = 96), c.getContext('2d')!);
  g.font = "900 72px 'Archivo Variable', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#efe5cf'; g.shadowColor = '#000'; g.shadowBlur = 14;
  g.fillText(text, 256, 50);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  // The overlay's y axis points down, so the picture is flipped to match.
  const m = new THREE.Mesh(new THREE.PlaneGeometry(256, -48), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, side: THREE.DoubleSide, toneMapped: false, opacity: 0.85 }));
  m.position.set(w / 2, h - (h > w ? 110 : 44), 0);
  return m;
}
