import * as THREE from 'three';
import type { Color, PieceSymbol } from '../core/game';
import type { Fx } from '../render/fx';
import type { PieceFactory, Rig } from '../render/pieces/factory';
import type { Stage } from '../render/stage';
import { Score, type Ease } from './score';

export type SoundCue = 'swing' | 'clash' | 'hit' | 'slam' | 'magic' | 'charge' | 'step' | 'shatter' | 'special' | 'fall';
export interface Theatre { stage: Stage; fx: Fx; factory: PieceFactory; sound(cue: SoundCue, gain?: number): void }

/** Rotations in radians, by joint name. Joints a figure lacks are ignored. */
export type Pose = Record<string, [number, number, number]>;
export const HALF = Math.PI / 2;
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One figure on the fight's own axis: `at` is [forward, sideways, up], with the defender's square at 0. */
export class Fighter {
  readonly rig: Rig;
  forward = 0;
  readonly spark: number;
  readonly colors: number[];
  constructor(private scene: Scene, readonly id: string, readonly type: PieceSymbol, readonly color: Color, forward: number, readonly yaw: number) {
    this.rig = scene.theatre.factory.rig(type, color);
    this.forward = forward;
    const army = scene.theatre.factory.army(color);
    this.spark = army.spark;
    this.colors = [army.body[0], army.body[0], army.trim[0], army.cloth[0]];
    scene.score.key(`${id}.at`, 0, [forward, 0, 0]).key(`${id}.face`, 0, [0]).key(`${id}.tilt`, 0, [0, 0]).key(`${id}.scale`, 0, [1]).key(`${id}.flash`, 0, [0]);
    scene.group.add(this.rig.root);
  }

  private ch(name: string): string { return `${this.id}.${name}`; }
  /** Travel to a spot, arriving at `t`. */
  go(t: number, forward: number, side = 0, up = 0, ease: Ease = 'smooth'): this { this.forward = forward; this.scene.score.key(this.ch('at'), t, [forward, side, up], ease); return this; }
  stay(t: number): this { this.scene.score.hold(this.ch('at'), t); return this; }
  face(t: number, yaw: number, ease: Ease = 'smooth'): this { this.scene.score.key(this.ch('face'), t, [yaw], ease); return this; }
  tilt(t: number, pitch: number, roll = 0, ease: Ease = 'smooth'): this { this.scene.score.key(this.ch('tilt'), t, [pitch, roll], ease); return this; }
  scale(t: number, s: number, ease: Ease = 'smooth'): this { this.scene.score.key(this.ch('scale'), t, [s], ease); return this; }
  glow(t: number, v: number, ease: Ease = 'smooth'): this { this.scene.score.key(this.ch('flash'), t, [v], ease); return this; }

  private touched = new Set<string>();
  pose(t: number, pose: Pose, ease: Ease = 'smooth'): this {
    for (const [name, v] of Object.entries(pose)) {
      const rest = this.rig.rest[name];
      if (!rest) continue;
      const c = this.ch(`j.${name}`);
      if (!this.touched.has(name)) { this.touched.add(name); this.scene.score.key(c, 0, [rest.rot.x, rest.rot.y, rest.rot.z]); }
      this.scene.score.key(c, t, v, ease);
    }
    return this;
  }
  /** Every joint moved so far waits here until `t`, so the next pose starts then and not earlier. */
  wait(t: number): this { for (const n of this.touched) this.scene.score.hold(this.ch(`j.${n}`), t); for (const c of ['face', 'tilt', 'at']) this.scene.score.hold(this.ch(c), t); return this; }
  relax(t: number, ease: Ease = 'smooth'): this {
    for (const n of this.touched) { const r = this.rig.rest[n].rot; this.scene.score.key(this.ch(`j.${n}`), t, [r.x, r.y, r.z], ease); }
    return this.tilt(t, 0, 0, ease);
  }
  /**
   * Right or left arm with its weapon. `up` 0 hangs, -HALF points ahead, -3 is overhead.
   * `aim` is where the weapon points: 0 up, HALF ahead, PI down, negative back over the shoulder.
   */
  arm(t: number, side: 'R' | 'L', up: number, bend: number, aim: number, ease: Ease = 'smooth', spread = 0.1): this {
    const s = side === 'R' ? -1 : 1, w = side === 'R' ? 'weapon' : 'offhand', down = this.type === 'k' ? Math.PI : 0;
    return this.pose(t, { [`arm${side}`]: [up, 0, s * spread], [`fore${side}`]: [bend, 0, 0], [w]: [aim - down - up - bend, 0, -s * spread] }, ease);
  }

  apply(): void {
    const s = this.scene, sc = s.score, at = sc.sample(this.ch('at'), sc.time)!, tilt = sc.sample(this.ch('tilt'), sc.time)!, r = this.rig.root;
    s.place(at[0], at[1], at[2], r.position);
    r.rotation.set(tilt[0], this.yaw + sc.sample(this.ch('face'), sc.time)![0], tilt[1], 'YXZ');
    r.scale.setScalar(Math.max(0.001, sc.sample(this.ch('scale'), sc.time)![0]));
    this.rig.material.userData.uniforms.uFlash.value = sc.sample(this.ch('flash'), sc.time)![0];
    for (const n of this.touched) { const v = sc.sample(this.ch(`j.${n}`), sc.time)!; this.rig.joints[n].rotation.set(v[0], v[1], v[2]); }
  }
  /** World position of this fighter now, `y` above its feet and `ahead` in front of it. */
  point(y = 0.55, ahead = 0): THREE.Vector3 { return new THREE.Vector3(0, y, ahead).applyMatrix4(this.rig.root.matrixWorld); }
  tip(joint = 'weapon', y = 0.5): THREE.Vector3 {
    const j = this.rig.joints[joint];
    return j ? new THREE.Vector3(0, y, 0).applyMatrix4(j.matrixWorld) : this.point(0.6, 0.3);
  }
}

/** Figures, timeline and camera for one cinematic. Never touches the game. */
export abstract class Scene {
  readonly score = new Score();
  readonly group = new THREE.Group();
  protected fighters: Fighter[] = [];
  protected clock = 0;
  private freeze = 0;
  private slow = 1;
  private over = false;
  /** Seconds between which a swipe lands the finishing blow. */
  window: [number, number] = [0, 0];
  empowered = false;
  swipe = { x: 1, y: 0 };

  constructor(readonly theatre: Theatre, readonly origin: THREE.Vector3, readonly dir: THREE.Vector3) { theatre.stage.scene.add(this.group); }

  /** Fight space to world space. */
  place(forward: number, side: number, up: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.origin.x + this.dir.x * forward - this.dir.z * side, up, this.origin.z + this.dir.z * forward + this.dir.x * side);
  }

  /** Time stands still for an instant, which is what makes a blow feel heavy. */
  stop(seconds: number, shake: number): void { this.freeze = Math.max(this.freeze, seconds); this.theatre.stage.shake = Math.max(this.theatre.stage.shake, shake); }

  get swipeOpen(): boolean { return !this.over && !this.empowered && this.score.time >= this.window[0] && this.score.time <= this.window[1]; }
  land(x: number, y: number): boolean {
    if (!this.swipeOpen) return false;
    const d = Math.hypot(x, y) || 1;
    this.swipe = { x: x / d, y: y / d };
    this.empowered = true;
    this.theatre.sound('special');
    return true;
  }

  protected abstract camera(u: number, dt: number): void;

  update(dt: number): boolean {
    if (this.over) return false;
    this.clock += dt;
    let step = dt;
    if (this.freeze > 0) { const f = Math.min(this.freeze, dt); this.freeze -= f; step = dt - f; }
    this.slow += (1 - this.slow) * Math.min(1, dt * 5);
    // Small steps keep fast swings and their cues in the right order on a slow phone.
    const alive = this.score.advance(step * this.slow);
    if (!alive) { this.finish(); return false; }
    for (const f of this.fighters) f.apply();
    this.group.updateMatrixWorld(true);
    this.camera(this.score.time, dt);
    return true;
  }
  protected slowMotion(factor: number): void { this.slow = factor; }

  finish(): void {
    if (this.over) return;
    this.over = true;
    this.theatre.stage.scene.remove(this.group);
    for (const f of this.fighters) f.rig.material.dispose();
    this.theatre.stage.releaseShot();
  }
}
