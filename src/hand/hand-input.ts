import type { Color, Square } from '../core/game';
import { damp, type BoardPoint } from '../core/board-math';
import type { HandCalibration, Settings } from '../core/settings';
import type { InputSink } from '../input/types';
import { DEFAULT_REACH, HandLock, Pinch, quadToUnit, toPose, unitToBoard, type HandFrame, type Landmark, type Point, type Pose, type Quad } from './geometry';
import { OneEuro } from './one-euro';

/** How long a piece floats after tracking drops before it goes home. */
export const LOST_GRACE = 1000;
/** Gaps shorter than this are normal between detector frames. */
const GAP = 160;
const DWELL = 900;

/** What the interaction layer currently has under the hand. */
export interface Probe {
  hover: Square | null;
  held: { from: Square; target: Square | null; legal: boolean } | null;
  /** While a dialog is open: which of its buttons the hand is over, or '' for none. Null when no dialog is open. */
  menu: string | null;
}

export interface HandView {
  visible: boolean;
  lost: boolean;
  /** Displayed aim: exactly what hover and move events carry. */
  aim: BoardPoint;
  /** 21 points relative to the pinch, in palm lengths. x right, y down. */
  shape: Landmark[];
  handedness: 'Left' | 'Right';
  pinch: number;
  ratio: number;
  closed: boolean;
  /** 0 to 1 countdown for the hover grab style. */
  dwell: number;
  /** Unit vector back towards the middle of the camera view, when close to its edge. */
  nudge: Point | null;
  /** Aim speed, in squares per second. */
  speed: number;
}

/**
 * Turns detector frames into input events. `frame` runs at tracking rate and decides
 * the pinch; `update` runs at display rate and moves the aim, so events, silhouette and
 * grab point always share one position.
 */
export class HandInput {
  readonly view: HandView = {
    visible: false, lost: false, aim: { x: 0, z: 0 }, shape: [], handedness: 'Right', pinch: 0, ratio: 1, closed: false, dwell: 0, nudge: null, speed: 0,
  };
  /** Latest raw pose, for calibration. */
  pose: Pose | null = null;
  style: Settings['grabStyle'] = 'hold';
  side: Color = 'w';
  onPress: () => void = () => undefined;
  readonly pinch = new Pinch(2);

  private lock = new HandLock();
  private fx = new OneEuro(1.0, 9);
  private fy = new OneEuro(1.0, 9);
  private fs = new OneEuro(0.6, 0.5);
  private shapeFilters = Array.from({ length: 63 }, () => new OneEuro(2.2, 3));
  private map: (p: Point) => Point = (p) => p;
  private calibration: HandCalibration | null = null;
  private aspect = 0;
  private raw: Point | null = null;
  private clutch: Point = { x: 0, y: 0 };
  private lastRatio = 1;
  private rest = 1;
  private lastSeen = -Infinity;
  private lastFrame = 0;
  private target: BoardPoint = { x: 0, z: 0 };
  private targetShape: Landmark[] = [];
  private pending: ('close' | 'open')[] = [];
  private holding = false;
  private recovering = false;
  private dwellKey = '';
  private dwellFor = 0;
  private blocked: string | null = null;
  private left = false;
  private inMenu = false;

  constructor(private sink: InputSink, private probe: () => Probe) {}

  setCalibration(c: HandCalibration | null): void {
    this.calibration = c;
    if (c) this.pinch.calibrate(c.closed, c.open);
    else { this.pinch.grab = 0.31; this.pinch.release = 0.44; }
    this.aspect = 0;
  }

  reset(): void {
    if (this.holding) this.sink({ type: 'cancel', source: 'hand', point: null, time: performance.now() });
    this.lock.reset(); this.pinch.reset();
    this.holding = this.recovering = false;
    this.pending = [];
    this.raw = this.pose = null;
    this.lastSeen = -Infinity;
    this.view.visible = false;
  }

  frame(f: HandFrame): void {
    const hand = this.lock.pick(f.hands, f.time);
    if (!hand) return;
    if (f.aspect !== this.aspect) {
      this.aspect = f.aspect;
      const corners = this.calibration?.corners ?? DEFAULT_REACH;
      this.map = quadToUnit(corners.map(([x, y]) => ({ x: x * f.aspect, y })) as Quad);
    }
    const pose = toPose(hand, f.aspect);
    this.pose = pose;
    const gone = f.time - this.lastSeen > GAP;
    if (gone) {
      this.fx.reset(); this.fy.reset(); this.fs.reset();
      for (const s of this.shapeFilters) s.reset();
      this.raw = null; this.clutch = { x: 0, y: 0 };
      this.lastRatio = pose.ratio;
      if (this.holding) this.recovering = true;
      else this.pinch.reset();
    }
    const dt = Math.max(1e-3, (f.time - this.lastFrame) / 1000);
    this.lastSeen = this.lastFrame = f.time;

    // While the fingers open or close, the midpoint drifts even if the hand is still.
    // Absorb most of that drift, then give it back gradually as the hand really moves.
    const p = { x: this.fx.next(pose.mid.x, f.time), y: this.fy.next(pose.mid.y, f.time) };
    if (this.raw) {
      const dx = p.x - this.raw.x, dy = p.y - this.raw.y, move = Math.hypot(dx, dy);
      const rate = Math.abs(pose.ratio - this.lastRatio) / dt;
      let grip = Math.min(1, Math.max(0, (rate - 0.7) / 1.3)) * 0.9;
      // Fingers clearly leaving their resting grip means a drop is coming: hold the aim until it does.
      this.rest += (pose.ratio - this.rest) * (pose.ratio < this.rest ? 0.5 : 1 - Math.exp(-dt * 1.6));
      if (this.pinch.closed && pose.ratio > this.rest + (this.pinch.release - this.rest) * 0.4) grip = 1;
      this.clutch.x -= dx * grip; this.clutch.y -= dy * grip;
      const back = Math.exp(-(move * (1 - grip) / pose.size) * 1.1);
      this.clutch.x *= back; this.clutch.y *= back;
    }
    this.raw = p;
    this.lastRatio = pose.ratio;
    this.target = unitToBoard(this.map({ x: p.x + this.clutch.x, y: p.y + this.clutch.y }), this.side);

    const size = this.fs.next(pose.size, f.time);
    let i = 0;
    const shape = pose.points.map((q) => {
      const n = (v: number) => this.shapeFilters[i++].next(v, f.time);
      return { x: n((q.x - pose.mid.x) / size), y: n((q.y - pose.mid.y) / size), z: n(q.z / size) };
    });
    // Filtering bends the shape slightly; re-centre so the fingertips still meet at the pinch point.
    const cx = (shape[4].x + shape[8].x) / 2, cy = (shape[4].y + shape[8].y) / 2;
    this.targetShape = shape.map((q) => ({ x: q.x - cx, y: q.y - cy, z: q.z }));
    if (gone || !this.view.shape.length) { this.view.shape = this.targetShape; if (!this.holding) this.view.aim = this.target; }

    this.view.ratio = pose.ratio;
    this.view.handedness = pose.handedness;
    const mx = pose.mid.x / f.aspect, my = pose.mid.y;
    const near = mx < 0.09 || mx > 0.91 || my < 0.08 || my > 0.88;
    const len = Math.hypot(0.5 - mx, 0.5 - my) || 1;
    this.view.nudge = near ? { x: (0.5 - mx) / len, y: (0.5 - my) / len } : null;

    const change = this.pinch.next(pose.ratio);
    if (change) this.pending.push(change);
    else if (this.recovering && this.pinch.closed && pose.ratio < this.pinch.release) this.recovering = false;
  }

  /** Runs every display frame. */
  update(dt: number, now: number): void {
    const v = this.view, seen = now - this.lastSeen, probe = this.probe();
    v.lost = seen > GAP;
    v.visible = seen < LOST_GRACE;
    v.closed = this.pinch.closed;
    this.holding = probe.held !== null && this.holding;

    if (v.lost) {
      v.nudge = null; v.speed = 0; v.dwell = 0; this.dwellFor = 0;
      this.pending = [];
      if (seen >= LOST_GRACE) {
        if (this.holding) { this.holding = false; this.recovering = false; this.sink({ type: 'cancel', source: 'hand', point: null, time: now }); }
        else if (probe.hover) this.sink({ type: 'hover', source: 'hand', point: null, time: now });
        this.pinch.reset();
      }
      return;
    }

    const k = damp(26, dt), old = v.aim;
    v.aim = { x: old.x + (this.target.x - old.x) * k, z: old.z + (this.target.z - old.z) * k };
    v.speed += (Math.hypot(v.aim.x - old.x, v.aim.z - old.z) / Math.max(dt, 1e-3) - v.speed) * damp(14, dt);
    v.shape = v.shape.map((p, i) => { const q = this.targetShape[i]; return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k }; });
    // Interpolating keeps the fingertips' midpoint at zero, because both ends have it at zero.
    v.pinch += (this.pinch.progress(v.ratio) - v.pinch) * damp(22, dt);

    const changes = this.pending.splice(0);
    if (probe.menu !== null) {
      if (this.style === 'hover') this.dwell(dt, now, probe); else if (changes.includes('close')) this.onPress();
      return;
    }
    this.sink({ type: this.holding ? 'move' : 'hover', source: 'hand', point: v.aim, time: now });
    if (this.style === 'hover') return this.dwell(dt, now, this.probe());
    v.dwell = 0;
    for (const c of changes) {
      if (this.recovering) {
        // The fingers opened while nobody was watching. That is not a decision to play.
        this.recovering = false;
        if (c === 'open') { this.give('cancel', now); continue; }
      }
      if (this.style === 'hold') this.give(c === 'close' ? 'grab' : 'release', now);
      else if (c === 'close') this.give(this.holding ? 'release' : 'grab', now);
    }
  }

  private give(type: 'grab' | 'release' | 'cancel', time: number): void {
    if (type !== 'grab' && !this.holding) return;
    this.sink({ type, source: 'hand', point: type === 'cancel' ? null : this.view.aim, time });
    this.holding = type === 'grab' && this.probe().held !== null;
    this.left = false;
  }

  /** Hover style: keep still to grab, keep still to drop. */
  private dwell(dt: number, now: number, probe: Probe): void {
    const h = probe.held;
    if (this.recovering) this.recovering = false;
    let key = '';
    if (probe.menu !== null) {
      key = probe.menu && `menu:${probe.menu}`;
      // A dialog that opens under a resting hand must not press itself.
      if (!this.inMenu) this.blocked = key;
    }
    else if (h) {
      if (h.target !== h.from) this.left = true;
      if (h.target && (h.legal || (h.target === h.from && this.left))) key = `drop:${h.target}`;
    } else if (probe.hover) key = `grab:${probe.hover}`;
    this.inMenu = probe.menu !== null;
    if (this.blocked && key !== this.blocked) this.blocked = null;
    if (key !== this.dwellKey) { this.dwellKey = key; this.dwellFor = 0; }
    const still = this.view.speed < 1.6;
    this.dwellFor = key && key !== this.blocked ? Math.max(0, this.dwellFor + (still ? dt : -dt * 2) * 1000) : 0;
    this.view.dwell = Math.min(1, Math.max(0, (this.dwellFor - 150) / (DWELL - 150)));
    if (this.dwellFor < DWELL) return;
    this.dwellFor = 0;
    this.view.dwell = 0;
    if (probe.menu !== null) return this.onPress();
    const at = h?.target ?? probe.hover;
    this.give(h ? 'release' : 'grab', now);
    // Do not snatch the piece straight back up after setting it down.
    if (h) this.blocked = `grab:${at}`;
  }
}
