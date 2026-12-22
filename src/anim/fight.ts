import * as THREE from 'three';
import type { Color, PieceSymbol } from '../core/game';
import { ENTRANCES, EXCHANGES, FINISHERS, GUARD, guard } from './moves';
import type { FightPlan } from './picker';
import { Fighter, HALF, Scene, wrap, type SoundCue, type Theatre } from './scene';

/** Everything needed to play a fight, or to play it again for a clip. */
export interface FightSpec {
  plan: FightPlan;
  colors: { a: Color; v: Color };
  /** Where the attacker's figure is right now. */
  start: { x: number; y: number; z: number };
  from: { x: number; z: number };
  /** The defender's square. En passant puts it beside `to`. */
  at: { x: number; z: number };
  to: { x: number; z: number };
}
export const standingYaw = (type: PieceSymbol, color: Color) => (color === 'w' ? Math.PI : 0) + (type === 'n' ? 0.8 : 0);

export class Fight extends Scene {
  readonly a: Fighter;
  readonly v: Fighter;
  reach: number;
  private impact: number;
  private broken = false;
  private side: number;

  constructor(theatre: Theatre, readonly spec: FightSpec) {
    const dir = new THREE.Vector3(spec.at.x - spec.from.x, 0, spec.at.z - spec.from.z).normalize();
    super(theatre, new THREE.Vector3(spec.at.x, 0, spec.at.z), dir);
    const { plan } = spec, yaw = Math.atan2(dir.x, dir.z), local = this.local(spec.start.x, spec.start.z);
    this.a = new Fighter(this, 'a', plan.attacker, spec.colors.a, local.f, yaw);
    this.v = new Fighter(this, 'v', plan.victim, spec.colors.v, 0, yaw + Math.PI);
    this.fighters = [this.a, this.v];
    this.reach = GUARD[plan.attacker];
    // Film from the side the player is already on, so the board does not flip over.
    const cam = theatre.stage.camera.position;
    this.side = this.local(cam.x, cam.z).s >= 0 ? 1 : -1;

    const { a, v, score } = this, e1 = plan.entranceTime, e2 = e1 + plan.exchangeTime, hit = (this.impact = e2 + plan.finisherTime);
    // A carried piece is already above the defender: spring back to a starting mark first.
    const back = Math.min(0.2, e1 * 0.4), mark = -Math.min(Math.max(this.reach + 0.7, Math.hypot(spec.at.x - spec.from.x, spec.at.z - spec.from.z)), this.reach + 1.6);
    score.key('a.at', 0, [local.f, local.s, spec.start.y]);
    a.go(back, mark, 0, 0, 'out');
    v.face(0, wrap(standingYaw(v.type, v.color) - v.yaw)).face(e1 * 0.8, 0);
    a.face(0, wrap(standingYaw(a.type, a.color) - yaw)).face(back, 0);
    this.ready(e1);
    ENTRANCES[plan.entrance](this, back, e1);
    if (plan.exchangeTime) EXCHANGES[plan.exchange](this, e1, e2);
    a.wait(e2); v.wait(e2);
    this.window = [e2 - 0.05, hit - 0.02];
    FINISHERS[plan.finisher](this, e2, hit);
    this.at(hit, () => this.shatter());
    // Walk onto the captured square and become a chess piece again.
    const end = hit + plan.outro, to = this.local(spec.to.x, spec.to.z), hold = hit + plan.outro * 0.42;
    a.wait(hold); a.go(end - 0.03, to.f, to.s, 0).face(end - 0.03, wrap(standingYaw(a.type, a.color) - yaw + 0)).relax(end - 0.03);
    this.at(end - 0.28, () => { if (!this.held) theatre.stage.releaseShot(); });
    score.end = end;
  }
  /** Clips keep the cinematic camera to the last frame. */
  held = false;

  private local(x: number, z: number): { f: number; s: number } {
    const dx = x - this.origin.x, dz = z - this.origin.z;
    return { f: dx * this.dir.x + dz * this.dir.z, s: -dx * this.dir.z + dz * this.dir.x };
  }
  get fx() { return this.theatre.fx; }
  at(t: number, fn: () => void): void { this.score.cue(t, fn); }
  sound(t: number, cue: SoundCue, gain = 1): void { this.at(t, () => this.theatre.sound(cue, gain)); }
  dust(t: number, who: Fighter, strength: number): void { this.at(t, () => this.fx.dust(who.point(0), 5 * strength, 0.7 * strength)); this.sound(t, 'step', 0.4 * strength); }

  /** Energy gathers on the weapon: the tell before a finisher. */
  charge(t: number, who: Fighter, joint = 'weapon', y = 0.5): void {
    this.at(t, () => {
      const p = who.tip(joint, y);
      this.fx.burst(p, who.spark, 0.22, 0.3);
      for (let i = 0; i < 5; i++) { const r = i * 1.26; this.fx.orb(p.clone().add(new THREE.Vector3(Math.cos(r) * 0.5, Math.sin(r * 2) * 0.35, Math.sin(r) * 0.5)), p, who.spark, 0.16, 0.025, 0); }
    });
    who.glow(t, 0).glow(t + 0.1, 0.1).glow(t + 0.3, 0);
  }

  /** The basic attack of any piece, for exchanges and counters. */
  swing(who: Fighter, t: number, k: number, i: number): void {
    const w = t + (k - t) * 0.5, odd = i % 2 === 1;
    this.sound(w, 'swing', 0.6);
    switch (who.type) {
      case 'p': who.arm(w, 'R', 0.2, -1.5, HALF).arm(k, 'R', -1.4, -0.1, HALF, 'in'); break;
      case 'n': who.arm(w, 'R', -0.3, -1.3, HALF).tilt(w, -0.25).arm(k, 'R', -1.2, -0.3, HALF, 'in').tilt(k, 0.12, 0, 'in'); break;
      case 'b': who.arm(w, 'R', -2.4, -0.4, -0.3).arm(k, 'R', -1.4, 0, 1.4, 'in'); break;
      case 'r': who.pose(w, { armR: [-2.6, 0, -0.2], foreR: [-0.6, 0, 0] }).pose(k, { armR: [-1.2, 0, 0.1], foreR: [-0.1, 0, 0], torso: [0.25, 0.3, 0] }, 'in'); break;
      case 'q': who.pose(w, { torso: [0, odd ? 0.7 : -0.7, 0] }).arm(w, odd ? 'L' : 'R', -2.0, -0.9, -0.2).arm(k, odd ? 'L' : 'R', -1.35, 0, 1.5, 'in').pose(k, { torso: [0.1, odd ? -0.7 : 0.7, 0] }, 'in'); break;
      case 'k':
        if (odd) who.arm(w, 'R', -1.2, -0.3, 1.2).pose(w, { torso: [0, -1.1, 0], armL: [-1.2, 0, -0.4] }).pose(k, { torso: [0.1, 0.7, 0], cape: [0.6, 0, 0.3] }, 'in').arm(k, 'R', -1.3, -0.1, 1.5, 'in');
        else who.arm(w, 'R', -2.7, -0.4, -0.5).pose(w, { armL: [-2.6, 0, -0.35], torso: [-0.15, 0, 0] }).arm(k, 'R', -1.0, -0.1, 1.7, 'in').pose(k, { armL: [-1.0, 0, -0.35], torso: [0.35, 0, 0], cape: [0.7, 0, 0] }, 'in');
    }
  }
  /** `by` turns a blow from `from` aside. */
  parry(t: number, by: Fighter, from: Fighter): void {
    this.at(t, () => { const p = by.point(0.65, 0.35); this.fx.spark(p, 0xffe0a0, 26, 4.5); this.fx.burst(p, from.spark, 0.25, 0.15); this.stop(0.06, 0.35); this.theatre.stage.flash(p, 0xffe0a0, 10); });
    this.sound(t, 'clash');
  }

  /** The defender's guard, in its own style. */
  private ready(t: number): void { guard(this.v, t); }
  block(t: number, who: Fighter): void {
    switch (who.type) {
      case 'p': who.pose(t, { armL: [-1.5, 0, -0.35], foreL: [-0.5, 0, -0.4], torso: [0.1, -0.5, 0] }, 'out').tilt(t, 0.12); break;
      case 'n': who.tilt(t, -0.35, 0, 'out').pose(t, { legL: [-1.7, 0, 0], legR: [-1.4, 0, 0], neck: [-0.25, 0.3, 0] }, 'out'); break;
      case 'b': who.pose(t, { armL: [-1.6, 0, 0], foreL: [0, 0, 0] }, 'out').arm(t, 'R', -1.3, -0.4, -0.4, 'out'); this.at(t, () => this.fx.ward(who.point(0.6), who.spark)); break;
      case 'r': who.pose(t, { armR: [-1.6, 0, 0.45], armL: [-1.6, 0, -0.45], foreR: [-1.2, 0, 0], foreL: [-1.2, 0, 0] }, 'out'); break;
      case 'q': who.arm(t, 'R', -1.3, -0.6, 0.2, 'out', -0.3).arm(t, 'L', -1.3, -0.6, 0.2, 'out', -0.3); break;
      case 'k': who.arm(t, 'R', -1.5, -0.6, 0.7, 'out').pose(t, { armL: [-1.4, 0, -0.4] }, 'out');
    }
  }

  /** The defender takes a blow it survives. Each type takes it differently. */
  hit(t: number, weight: 'light' | 'heavy'): void {
    const { v, a } = this, big = weight === 'heavy', push = big ? 0.16 : 0.07, r = t + (big ? 0.12 : 0.07), back = t + (big ? 0.3 : 0.2);
    this.block(t - 0.03, v);
    const slide = Math.min(0.32, v.forward + push * (v.type === 'r' ? 0.35 : v.type === 'p' ? 1.4 : 1));
    v.stay(t).go(r, slide, 0, 0, 'out');
    switch (v.type) {
      case 'p': v.tilt(r, big ? -0.5 : -0.28, 0.1, 'out').pose(r, { head: [-0.3, 0, 0.2] }, 'out'); break;
      case 'n': v.tilt(r, big ? -0.7 : -0.4, -0.08, 'out').pose(r, { neck: [-0.45, 0.35, 0], torso: [-0.25, 0, 0.1] }, 'out'); break;
      case 'b': v.go(r, slide, 0, big ? 0.22 : 0.1, 'out').tilt(r, -0.25, 0, 'out').pose(r, { head: [-0.2, 0.3, 0] }, 'out'); break;
      case 'r': v.tilt(r, -0.08, big ? 0.1 : 0.05, 'out').pose(r, { torso: [-0.12, 0.2, 0] }, 'out'); break;
      case 'q': v.tilt(r, -0.2, 0.16, 'out').pose(r, { torso: [-0.15, big ? 0.9 : 0.5, 0], head: [0, -0.4, 0] }, 'out'); break;
      case 'k': v.tilt(r, big ? -0.22 : -0.1, 0, 'out').pose(r, { torso: [-0.2, 0.2, 0], cape: [-0.35, 0, 0] }, 'out');
    }
    v.tilt(back, 0, 0).go(back, slide, 0, 0);
    v.glow(t - 0.01, 0).glow(t, big ? 0.32 : 0.14).glow(t + 0.1, 0);
    this.at(t, () => {
      const p = v.point(0.62, 0.24);
      this.fx.spark(p, big ? 0xffe2a8 : a.spark, big ? 34 : 14, big ? 5 : 3.6, this.dir);
      this.fx.burst(p, a.spark, big ? 0.4 : 0.2, 0.16);
      if (v.type === 'r' || big) this.fx.chips(p, v.colors, v.type === 'r' ? 12 : 6, 2, 0.035);
      this.stop(big ? 0.075 : 0.03, big ? 0.6 : 0.22);
      this.theatre.stage.flash(p, a.spark, big ? 14 : 6);
    });
    this.sound(t, big ? 'hit' : 'clash', big ? 1 : 0.6);
  }

  private shatter(): void {
    const { v, a } = this, swiped = this.empowered, power = (this.spec.plan.long ? 1.1 : 0.9) * (swiped ? 1.45 : 1), p = v.point(0.6);
    this.fx.shatter(v.rig.root, v.colors, v.spark, this.dir.clone().multiplyScalar(2.2 * power).setY(1), power);
    v.rig.root.visible = false;
    this.broken = true;
    this.fx.spark(p, a.spark, 40 * power, 6, this.dir);
    this.theatre.stage.flash(p, a.spark, 26 * power);
    this.stop(this.spec.plan.long ? 0.1 : 0.06, 0.9 * power);
    this.theatre.sound('shatter');
    if (swiped) {
      // The cut follows the direction of the player's own swipe across the screen.
      const yaw = Math.atan2(this.theatre.stage.camera.position.x - p.x, this.theatre.stage.camera.position.z - p.z), turn = Math.atan2(-this.swipe.y, this.swipe.x);
      this.fx.slash(p, yaw, turn - Math.PI, 0xffffff, 2.1, 0.45); this.fx.slash(p, yaw, turn - Math.PI, a.spark, 2.5, 0.6);
      this.fx.shockwave(p, 0xffffff, 3, 0.7); this.fx.shockwave(p, a.spark, 2.2, 0.9); this.fx.spark(p, 0xffffff, 60, 8);
      this.slowMotion(0.25);
    } else if (this.spec.plan.long) this.slowMotion(0.45);
  }

  /** Other pieces near the action or in the way of the camera duck into the board. */
  hides(x: number, z: number): boolean {
    const { f, s } = this.local(x, z);
    if (f > -this.reach - 0.5 && f < 0.95 && Math.abs(s) < 0.8) return true;
    const c = this.theatre.stage.shot?.pos;
    if (!c) return false;
    if (Math.hypot(c.x - x, c.z - z) < 2.1) return true;
    const e = this.local(c.x, c.z), m = -this.reach / 2, u = ((f - m) * (e.f - m) + s * e.s) / ((e.f - m) ** 2 + e.s ** 2);
    return u > 0 && u < 1.15 && Math.hypot(f - m - u * (e.f - m), s - u * e.s) < 1.15 + u * 0.7;
  }

  /** Smoothed centre, spread and height of the action, so leaps and charges stay in frame. */
  private focus: { mid: number; gap: number; up: number } | null = null;

  protected camera(t: number, dt: number): void {
    const { plan } = this.spec, stage = this.theatre.stage;
    if (t > this.score.end - 0.28 && !this.held) return;
    const u = Math.min(1, t / this.score.end), k = this.side, body = this.a.rig.root.position, f = Math.max(-3.2, this.local(body.x, body.z).f);
    const want = { mid: this.broken ? f * 0.3 : Math.min(f, 0) * 0.48, gap: Math.max(0, Math.abs(f) - this.reach), up: Math.max(0, body.y - 0.3) }, now = (this.focus ??= want), q = 1 - Math.exp(-dt * 11);
    now.mid += (want.mid - now.mid) * q; now.gap += (want.gap - now.gap) * q; now.up += (want.up - now.up) * q;
    const mid = now.mid;
    const tall = Math.max(1, 1.25 / (stage.width / stage.height)), far = (plan.long ? 1 : plan.exchangeTime ? 1.12 : 1.45) * tall ** 0.62 * (this.reach > 1.4 ? 1.18 : 1) * (1 + now.gap * 0.22 * tall + now.up * 0.3);
    let pos: [number, number, number], look: [number, number, number] = [mid, 0, 0.55], fov = 38;
    switch (plan.camera) {
      case 'side': pos = [mid - 0.5 + u * 0.9, 3.5 - u * 0.5, 1.15 - u * 0.2]; break;
      case 'shoulder': pos = [-this.reach - 2.1 + u * 0.5, 1.5 + u * 0.7, 1.75 - u * 0.35]; look = [mid + 0.35, 0, 0.5]; fov = 42; break;
      case 'orbit': { const g = -0.75 + u * 1.45; pos = [mid + Math.sin(g) * 3.4, Math.cos(g) * 3.4, 1.4]; break; }
      case 'hero': pos = [1.7 + u * 0.35, 2.3 - u * 0.2, 0.5 + u * 0.25]; look = [mid - 0.1, 0, 0.62]; fov = 44; break;
      case 'crane': pos = [mid + 0.3, 2.5 + u * 0.8, 3.6 - u * 2.3]; break;
    }
    look[2] += now.up * 0.42;
    const target = this.place(look[0], look[1], look[2]), p = this.place(pos[0], pos[1] * k, pos[2] + now.up * 0.2).sub(target).multiplyScalar(far).add(target);
    if (t > this.impact) { const z = Math.min(1, (t - this.impact) * 3); p.lerp(target, 0.1 * z); }
    p.y = Math.max(0.35, p.y);
    // The first frame may jump; after that the camera only ever drifts.
    stage.shot = { pos: p, look: target, fov };
  }
}
