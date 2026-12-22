import { beforeEach, describe, expect, it } from 'vitest';
import { pointToSquare, squareToPoint } from '../src/core/board-math';
import { Game, type MoveInput, type Square } from '../src/core/game';
import { Calibrator } from '../src/hand/calibrator';
import { DEFAULT_REACH, HandLock, Pinch, quadToUnit, toPose, unitToBoard } from '../src/hand/geometry';
import { HandInput, LOST_GRACE } from '../src/hand/hand-input';
import { OneEuro } from '../src/hand/one-euro';
import { Interaction } from '../src/input/interaction';
import { fakeHand, frameOf, type FakeHand } from './fake-hand';

/** Seeded noise, so failures repeat. */
function noise(seed = 1) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; }; }

/** Runs the whole hand pipeline: tracking at 30 Hz with jitter, display at 60 Hz. */
class Rig {
  game: Game; ui: Interaction; input: HandInput; commits: MoveInput[] = []; returns: Square[] = []; now = 1000; pressed = 0; menu: string | null = null;
  hand: FakeHand = { x: 0.5, y: 0.47, ratio: 0.8 };
  visible = true;
  jitter = noise();
  auto = true;

  constructor(fen?: string) {
    this.game = new Game(fen);
    this.ui = new Interaction({ legal: () => this.game.legal, confirmMoves: () => false });
    this.ui.on('commit', (m) => { this.commits.push(m); if (this.auto) this.game.move(m); });
    this.ui.on('return', (r) => this.returns.push(r.square));
    this.input = new HandInput((e) => this.ui.handle(e), () => ({ hover: this.ui.hover, held: this.ui.held, menu: this.menu }));
    this.input.onPress = () => { this.pressed++; };
  }
  /** Where the hand must be for its aim to land on a board point. */
  static aimFor(p: { x: number; z: number }) {
    const u = { x: p.x / 7.7 + 0.5, y: p.z / 7.7 + 0.5 };
    // Invert the reach map numerically.
    const map = quadToUnit(DEFAULT_REACH.map(([x, y]) => ({ x, y })) as never);
    let g = { x: 0.5, y: 0.47 };
    for (let i = 0; i < 60; i++) { const f = map(g); g = { x: g.x + (u.x - f.x) * 0.36, y: g.y + (u.y - f.y) * 0.3 }; }
    return g;
  }
  run(ms: number, each?: (u: number) => void) {
    const steps = Math.round(ms / 16.67);
    for (let i = 1; i <= steps; i++) {
      this.now += 16.67;
      each?.(i / steps);
      if (this.visible && i % 2 === 0) {
        const n = 0.0016;
        this.input.frame(frameOf([fakeHand({ ...this.hand, x: this.hand.x + this.jitter() * n, y: this.hand.y + this.jitter() * n, ratio: this.hand.ratio + this.jitter() * 0.03 })], this.now));
      }
      this.input.update(1 / 60, this.now);
    }
  }
  /** Moves like a person watching the reticle: one sweep, then small corrections. */
  go(sq: Square, ms = 450) {
    const s = this.input.side === 'w' ? 1 : -1, c = squareToPoint(sq), t = { x: c.x * s, z: c.z * s };
    const a = { ...this.hand }, b = Rig.aimFor(t);
    this.run(ms, (u) => { const e = u * u * (3 - 2 * u); this.hand.x = a.x + (b.x - a.x) * e; this.hand.y = a.y + (b.y - a.y) * e; });
    for (let i = 0; i < 3; i++) {
      const v = this.input.view.aim;
      this.hand.x += (t.x - v.x * s) * 0.04; this.hand.y += (t.z - v.z * s) * 0.03;
      this.run(130);
    }
  }
  fingers(ratio: number, ms = 170) { const a = this.hand.ratio; this.run(ms, (u) => { this.hand.ratio = a + (ratio - a) * u; }); this.run(120); }
  play(from: Square, to: Square) { this.go(from); this.fingers(0.12); this.go(to); this.fingers(0.8); }
}

let rig: Rig;
beforeEach(() => { rig = new Rig(); });

describe('building blocks', () => {
  it('one euro steadies a still hand and keeps up with a fast one', () => {
    const f = new OneEuro(1, 9), r = noise(3);
    let still = 0;
    for (let i = 0; i < 90; i++) { const v = f.next(0.5 + r() * 0.01, i * 33); if (i > 30) still = Math.max(still, Math.abs(v - 0.5)); }
    expect(still).toBeLessThan(0.0025);
    let v = 0;
    for (let i = 90; i < 105; i++) v = f.next(0.5 + (i - 89) * 0.03, i * 33);
    expect(0.95 - v).toBeLessThan(0.07);
  });

  it('pinch uses two thresholds and needs consistent frames', () => {
    const p = new Pinch(2);
    expect([0.2, 0.6, 0.2, 0.6].map((r) => p.next(r))).toEqual([null, null, null, null]);
    expect([0.2, 0.2].map((r) => p.next(r))).toEqual([null, 'close']);
    expect([0.38, 0.4, 0.38].map((r) => p.next(r))).toEqual([null, null, null]);
    expect([0.6, 0.6].map((r) => p.next(r))).toEqual([null, 'open']);
  });

  it('measures the pinch relative to hand size, so distance from the camera does not matter', () => {
    const near = toPose(fakeHand({ x: 0.5, y: 0.5, ratio: 0.3, size: 0.3 }), 4 / 3), far = toPose(fakeHand({ x: 0.5, y: 0.5, ratio: 0.3, size: 0.1 }), 4 / 3);
    expect(near.ratio).toBeCloseTo(far.ratio, 5);
  });

  it('maps the four reach corners to the four board corners, from either side', () => {
    const q = [{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.25 }, { x: 0.7, y: 0.7 }, { x: 0.3, y: 0.66 }] as const;
    const m = quadToUnit([...q]);
    const squares = q.map((p) => pointToSquare(unitToBoard(m(p), 'w')));
    expect(squares).toEqual(['a8', 'h8', 'h1', 'a1']);
    expect(q.map((p) => pointToSquare(unitToBoard(m(p), 'b')))).toEqual(['h1', 'a1', 'a8', 'h8']);
  });

  it('locks onto the first hand and ignores others until it leaves', () => {
    const lock = new HandLock(), a = fakeHand({ x: 0.3, y: 0.5, ratio: 0.8 }), b = fakeHand({ x: 0.75, y: 0.5, ratio: 0.8, handedness: 'Left' });
    expect(lock.pick([a], 0)).toBe(a);
    expect(lock.pick([b, a], 33)).toBe(a);
    expect(lock.pick([b], 66)).toBeNull();
    expect(lock.pick([b], 66 + HandLock.FORGET)).toBe(b);
  });
});

describe('playing by hand', () => {
  it('reaches every square with small movements', () => {
    let minX = 1, maxX = 0, minY = 1, maxY = 0;
    for (const f of 'abcdefgh') for (const r of '12345678') {
      const sq = (f + r) as Square, p = Rig.aimFor(squareToPoint(sq));
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      rig.hand.x = p.x; rig.hand.y = p.y;
      rig.run(700);
      expect(pointToSquare(rig.input.view.aim), sq).toBe(sq);
    }
    // Less than half the picture in each direction.
    expect(maxX - minX).toBeLessThan(0.45);
    expect(maxY - minY).toBeLessThan(0.4);
  });

  it('plays a move by pinching, carrying and opening', () => {
    rig.play('e2', 'e4');
    expect(rig.commits).toEqual([{ from: 'e2', to: 'e4' }]);
  });

  it('pinching never moves the target to a neighbour, in the corners and the middle', () => {
    for (const [fen, sq] of [['4k3/8/8/8/8/8/PP6/RN2K3 w - - 0 1', 'a1'], ['4k3/8/8/8/8/8/6PP/4K1NR w - - 0 1', 'h1'], ['RN2K3/PP6/8/8/8/8/8/4k3 w - - 0 1', 'a8'], ['4K1NR/6PP/8/8/8/8/8/4k3 w - - 0 1', 'h8'], ['4k3/8/8/2QQQ3/2QQQ3/2QQQ3/8/7K w - - 0 1', 'd4']] as [string, Square][]) {
      for (const bias of [0, 0.5, 1]) {
        rig = new Rig(fen);
        // Make every neighbour a candidate, whether or not chess lets it move.
        const all = rig.game.board().map((p) => ({ from: p.square, to: 'e5' as Square, kind: 'quiet' as const, capture: false, promotion: false }));
        rig.ui = new Interaction({ legal: () => all, confirmMoves: () => false });
        rig.hand.bias = bias;
        rig.go(sq);
        expect(rig.ui.hover, `${sq} aim`).toBe(sq);
        rig.run(200, (u) => { rig.hand.ratio = 0.8 - 0.7 * u; if (!rig.ui.held) expect(rig.ui.hover, `${sq} closing`).toBe(sq); });
        rig.run(150);
        expect(rig.ui.held?.from, `${sq} bias ${bias}`).toBe(sq);
      }
    }
  });

  it('opening the fingers never shifts the drop square', () => {
    for (const bias of [0, 0.5, 1]) for (const to of ['a5', 'd4', 'h4', 'a8'] as Square[]) {
      rig = new Rig('4k3/8/8/8/8/8/8/K2Q4 w - - 0 1');
      if (!rig.game.legalFrom('d1').some((m) => m.to === to)) continue;
      rig.hand.bias = bias;
      rig.play('d1', to);
      expect(rig.commits, `${to} bias ${bias}`).toEqual([{ from: 'd1', to }]);
    }
  });

  it('floats the piece for a second when tracking drops, then sends it home without moving', () => {
    rig.go('e2'); rig.fingers(0.12); rig.go('e4');
    rig.visible = false;
    rig.run(LOST_GRACE - 150);
    expect(rig.ui.held?.from).toBe('e2');
    rig.run(400);
    expect(rig.ui.held).toBeNull();
    expect(rig.commits).toEqual([]);
    expect(rig.returns).toEqual(['e2']);
  });

  it('carries on if tracking returns with the fingers still closed', () => {
    rig.go('e2'); rig.fingers(0.12); rig.go('e4');
    rig.visible = false; rig.run(600); rig.visible = true; rig.run(500);
    expect(rig.ui.held?.from).toBe('e2');
    rig.fingers(0.8);
    expect(rig.commits).toEqual([{ from: 'e2', to: 'e4' }]);
  });

  it('never plays a move when tracking returns with the fingers already open', () => {
    rig.go('e2'); rig.fingers(0.12); rig.go('e4');
    rig.visible = false; rig.run(500); rig.hand.ratio = 0.8; rig.visible = true; rig.run(800);
    expect(rig.commits).toEqual([]);
    expect(rig.ui.held).toBeNull();
  });

  it('never moves whatever moment tracking is lost', () => {
    for (let cut = 0; cut < 2600; cut += 90) {
      rig = new Rig();
      const stop = rig.now + cut;
      const orig = rig.run.bind(rig);
      rig.run = (ms, each) => orig(ms, (u) => { each?.(u); if (rig.now > stop) rig.visible = false; });
      rig.go('e2'); rig.fingers(0.12); rig.go('e4');
      rig.run(1500);
      expect(rig.commits, `cut at ${cut}`).toEqual([]);
    }
  });

  it('lowering the hand pauses input and keeps the game', () => {
    rig.go('d2');
    rig.visible = false; rig.run(5000);
    expect(rig.ui.hover).toBeNull();
    expect(rig.game.result).toBeNull();
    rig.visible = true;
    rig.play('d2', 'd4');
    expect(rig.commits).toHaveLength(1);
  });

  it('toggle style: pinch to grab, pinch again to drop', () => {
    rig.input.style = 'toggle';
    rig.go('g1'); rig.fingers(0.12); rig.fingers(0.8);
    expect(rig.ui.held?.from).toBe('g1');
    rig.go('f3');
    expect(rig.commits).toEqual([]);
    rig.fingers(0.12);
    expect(rig.commits).toEqual([{ from: 'g1', to: 'f3' }]);
  });

  it('hover style: needs no pinch, shows a countdown, and does not grab the piece again', () => {
    rig.input.style = 'hover';
    rig.auto = false;
    rig.go('e2');
    expect(rig.input.view.dwell).toBeGreaterThan(0);
    rig.run(1100);
    expect(rig.ui.held?.from).toBe('e2');
    rig.run(2000);
    expect(rig.ui.held?.from).toBe('e2');
    rig.go('e4'); rig.run(1100);
    expect(rig.commits).toEqual([{ from: 'e2', to: 'e4' }]);
  });

  it('presses dialog buttons instead of moving pieces while a dialog is open', () => {
    rig.menu = 'q';
    rig.go('e2'); rig.fingers(0.12); rig.fingers(0.8);
    expect(rig.pressed).toBe(1);
    expect(rig.ui.held).toBeNull();
  });

  it('keeps the silhouette pinch point exactly on the aim', () => {
    rig.go('c3'); rig.fingers(0.3);
    const s = rig.input.view.shape;
    expect(s).toHaveLength(21);
    expect((s[4].x + s[8].x) / 2).toBeCloseTo(0, 6);
    expect((s[4].y + s[8].y) / 2).toBeCloseTo(0, 6);
  });

  it('mirrors: moving right in front of the camera moves the aim right, for both sides', () => {
    for (const side of ['w', 'b'] as const) {
      rig = new Rig(); rig.input.side = side;
      rig.hand.x = 0.4; rig.run(500); const a = rig.input.view.aim.x;
      rig.hand.x = 0.6; rig.run(500); const b = rig.input.view.aim.x;
      expect(Math.sign(b - a)).toBe(side === 'w' ? 1 : -1);
    }
  });

  it('points back to the centre near the edge of the picture', () => {
    rig.hand.x = 0.95; rig.run(300);
    expect(rig.input.view.nudge!.x).toBeLessThan(-0.9);
  });

  it('plays a complete game to checkmate using only the hand', () => {
    const line = 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'.split(' ');
    for (const [i, m] of line.entries()) {
      rig.input.side = rig.game.turn; rig.run(300);
      rig.play(m.slice(0, 2) as Square, m.slice(2) as Square);
      expect(rig.commits[i], `move ${i + 1}`).toEqual({ from: m.slice(0, 2), to: m.slice(2) });
    }
    expect(rig.game.result).toEqual({ winner: 'w', reason: 'checkmate' });
  });
});

describe('calibration', () => {
  it('learns reach and pinch in under 15 seconds, and the result reaches the corners', () => {
    const c = new Calibrator(), hand: FakeHand = { x: 0.5, y: 0.55, ratio: 0.72 }, r = noise(9);
    let t = 0;
    const hold = (ms: number, to: Partial<FakeHand>) => {
      const from = { ...hand };
      for (let e = 0; e <= ms; e += 33) {
        const u = Math.min(1, e / Math.min(ms, 500));
        for (const k of ['x', 'y', 'ratio'] as const) if (to[k] !== undefined) hand[k] = from[k] + (to[k]! - from[k]) * u;
        t += 33;
        c.feed(toPose(fakeHand({ ...hand, x: hand.x + r() * 0.002, y: hand.y + r() * 0.002 }), 4 / 3), 4 / 3, t);
      }
    };
    hold(1200, {});
    expect(c.step).toBe('far-left');
    for (const [x, y] of [[0.36, 0.42], [0.63, 0.4], [0.61, 0.62], [0.38, 0.63]]) hold(1500, { x, y });
    expect(c.step).toBe('pinch');
    for (let i = 0; i < 3; i++) { hold(350, { ratio: 0.15 }); hold(350, { ratio: 0.7 }); }
    expect(c.step).toBe('done');
    expect(t).toBeLessThan(15000);
    const m = quadToUnit(c.result!.corners.map(([x, y]) => ({ x: x * 4 / 3, y })) as never);
    expect(pointToSquare(unitToBoard(m({ x: 0.36 * 4 / 3, y: 0.42 }), 'w'))).toBe('a8');
    const p = new Pinch(); p.calibrate(c.result!.closed, c.result!.open);
    expect(p.grab).toBeGreaterThan(0.2);
    expect(p.release).toBeLessThan(0.6);
  });
});
