import * as THREE from 'three';
import type { Color, PieceSymbol } from '../core/game';
import { standingYaw } from './fight';
import { guard } from './moves';
import { Fighter, HALF, Scene, wrap, type Theatre } from './scene';

export interface FinaleSpec {
  attacker: { type: PieceSymbol; color: Color; x: number; z: number };
  king: { color: Color; x: number; z: number };
}

/** Checkmate. Nothing is captured: the king drops his sword and falls on his own square. */
export class Finale extends Scene {
  readonly a: Fighter;
  readonly k: Fighter;
  private reachF: number;
  private side: number;
  private strike = 1.75;
  held = false;

  constructor(theatre: Theatre, readonly spec: FinaleSpec, short: boolean) {
    const dir = new THREE.Vector3(spec.king.x - spec.attacker.x, 0, spec.king.z - spec.attacker.z), far = dir.length();
    dir.normalize();
    super(theatre, new THREE.Vector3(spec.king.x, 0, spec.king.z), dir);
    const yaw = Math.atan2(dir.x, dir.z), rate = short ? 0.5 : 1, T = (t: number) => t * rate;
    this.reachF = far;
    this.strike = T(1.75);
    const a = (this.a = new Fighter(this, 'a', spec.attacker.type, spec.attacker.color, -far, yaw));
    const k = (this.k = new Fighter(this, 'v', 'k', spec.king.color, 0, yaw + Math.PI));
    this.fighters = [a, k];
    const cam = theatre.stage.camera.position, dx = cam.x - spec.king.x, dz = cam.z - spec.king.z;
    this.side = -dx * dir.z + dz * dir.x >= 0 ? 1 : -1;
    const { score } = this, { fx } = theatre, sound = theatre.sound.bind(theatre), tell: [string, number] = a.type === 'r' ? ['foreR', -0.2] : ['weapon', a.type === 'k' ? -0.5 : 0.5];

    a.face(0, wrap(standingYaw(a.type, a.color) - yaw)).face(T(0.5), 0);
    k.face(0, wrap(standingYaw('k', k.color) - k.yaw)).face(T(0.6), 0);
    guard(a, T(0.5)); guard(k, T(0.7));
    // The mating piece raises its weapon and calls down the verdict.
    a.arm(T(1.35), 'R', -2.95, -0.1, 0.05, 'out').pose(T(1.35), { torso: [-0.2, 0, 0], armL: [-0.6, 0, 0.7], legL: [-1.8, 0, 0], legR: [-1.5, 0, 0] }).tilt(T(1.35), a.type === 'n' ? -0.5 : -0.08);
    for (const t of [0.6, 0.9, 1.2]) score.cue(T(t), () => { const p = a.tip(...tell); fx.burst(p, a.spark, 0.3, 0.3); fx.spark(p, a.spark, 14, 2); });
    score.cue(T(0.7), () => sound('charge'));
    a.arm(this.strike - T(0.25), 'R', -0.9, -0.1, 1.8, 'in').pose(this.strike - T(0.25), { torso: [0.35, 0, 0], legL: [-0.8, 0, 0], legR: [-0.8, 0, 0] }, 'in').tilt(this.strike - T(0.25), 0.1, 0, 'in');
    score.cue(this.strike - T(0.25), () => { fx.shockwave(a.point(0), a.spark, 1.6); fx.dust(a.point(0), 14, 1.4); this.stop(0.06, 0.7); sound('slam'); });
    const waves = Math.max(3, Math.round(far * 1.6));
    for (let i = 1; i <= waves; i++) score.cue(this.strike - T(0.25) + (T(0.25) * i) / waves, () => { const p = this.place(-far + (far * i) / waves, 0, 0); fx.spark(p, a.spark, 14, 4, new THREE.Vector3(0, 1, 0)); fx.shockwave(p, a.spark, 0.5, 0.35); });

    this.window = [T(1.2), this.strike - 0.02];
    score.cue(this.strike, () => {
      const p = k.point(0.7, 0.2), power = this.empowered ? 1.8 : 1;
      fx.spark(p, a.spark, 60 * power, 6, dir); fx.spark(p, 0xffffff, 24 * power, 5); fx.burst(p, a.spark, 0.8 * power, 0.3); fx.shockwave(k.point(0), a.spark, 2.2 * power, 0.7);
      fx.chips(p, [0x9fb4c8, k.colors[2]], 16 * power, 3, 0.04, dir.clone().multiplyScalar(2));
      theatre.stage.flash(p, a.spark, 30); this.stop(0.12, power); this.slowMotion(this.empowered ? 0.25 : 0.5); sound('hit');
      if (this.empowered) for (const [c, s] of [[0xffffff, 2.2], [a.spark, 2.7]] as const) fx.slash(p, Math.atan2(cam.x - p.x, cam.z - p.z), Math.atan2(-this.swipe.y, this.swipe.x) - Math.PI, c, s, 0.6);
    });
    // Staggers, sinks to his knees, and topples like a resigned king.
    const s = this.strike;
    k.wait(s); k.glow(s - 0.01, 0).glow(s, 0.9).glow(s + 0.2, 0);
    k.tilt(s + T(0.25), -0.32, 0.05, 'out').arm(s + T(0.25), 'R', -1.5, -0.2, 0.4, 'out', 0.9).pose(s + T(0.25), { armL: [-1.2, 0, 0.9], head: [-0.4, 0, 0], cape: [-0.4, 0, 0] }, 'out').go(s + T(0.25), 0.06, 0, 0, 'out');
    k.tilt(s + T(0.85), 0.14, -0.05).pose(s + T(0.85), { torso: [0.55, 0, 0], head: [0.5, 0, 0], armR: [0.1, 0, -0.2], foreR: [-0.2, 0, 0], armL: [0.1, 0, 0.2], foreL: [-0.2, 0, 0], cape: [0.4, 0, 0] });
    k.wait(s + T(1.15)); k.tilt(s + T(1.7), 0.14, HALF * 0.98 * -this.side, 'in').go(s + T(1.7), 0.05, 0, 0.17, 'in');
    score.cue(s + T(1.7), () => { fx.dust(k.point(0.7), 22, 1.6); fx.shockwave(k.point(0.7), k.spark, 1.2); this.stop(0.05, 0.7); sound('fall'); });
    a.wait(s + T(0.9)); a.arm(s + T(1.5), 'R', -3, -0.05, 0.05).pose(s + T(1.5), { torso: [-0.12, 0, 0] });
    score.end = s + T(2.6);
    score.cue(score.end - 0.3, () => { if (!this.held) theatre.stage.releaseShot(); });
  }

  hides(x: number, z: number): boolean {
    const c = this.theatre.stage.shot, kx = this.origin.x, kz = this.origin.z;
    if (Math.hypot(x - kx, z - kz) < 1.5) return true;
    const dx = x - kx, dz = z - kz, f = dx * this.dir.x + dz * this.dir.z, s = -dx * this.dir.z + dz * this.dir.x;
    if (f < 0 && f > -this.reachF && Math.abs(s) < 0.8) return true;
    if (!c) return false;
    if (Math.hypot(c.pos.x - x, c.pos.z - z) < 1.8) return true;
    const ex = c.pos.x - c.look.x, ez = c.pos.z - c.look.z, u = ((x - c.look.x) * ex + (z - c.look.z) * ez) / (ex * ex + ez * ez);
    return u > 0 && u < 1.1 && Math.hypot(x - c.look.x - u * ex, z - c.look.z - u * ez) < 1.1;
  }

  protected camera(t: number): void {
    if (t > this.score.end - 0.3 && !this.held) return;
    const { stage } = this.theatre, tall = Math.max(1, 1.2 / (stage.width / stage.height)) ** 0.5, k = this.side;
    const cut = this.strike * 0.72, look = new THREE.Vector3(), pos = new THREE.Vector3();
    if (t < cut) {
      // Low and close on the mating piece, looking past it at the king.
      const u = t / cut;
      this.place(-this.reachF + 0.2, 0, 0.75, look); this.place(-this.reachF + 2.4 - u * 0.4, (2.1 - u * 0.3) * k, 0.65 + u * 0.3, pos);
    } else {
      const u = (t - cut) / (this.score.end - cut), g = -0.9 + u * 1.3;
      this.place(-0.1, 0, 0.62 - u * 0.25, look); this.place(-0.1 + Math.sin(g) * (3.4 - u * 0.5), Math.cos(g) * (3.4 - u * 0.5) * k, 0.8 + u * 1.1, pos);
    }
    stage.shot = { pos: pos.sub(look).multiplyScalar(tall).add(look), look, fov: 40 };
  }
}
