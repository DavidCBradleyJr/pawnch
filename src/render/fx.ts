import * as THREE from 'three';

const DEBRIS = 420, SPARKS = 500;
interface Bit { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; size: number; life: number; max: number; floor: boolean }
interface Loose { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; t: number; life: number; s: THREE.Vector3 }
interface Timed { o: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; t: number; life: number; step: (u: number, o: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>) => void }

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Short-lived effects from fixed pools, so a long game allocates nothing new. */
export class Fx {
  readonly group = new THREE.Group();
  /** 0 to 1. Lower quality throws fewer particles. */
  density = 1;

  private debris: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private sparkGeo = new THREE.BufferGeometry();
  private sparks: { p: THREE.Vector3; v: THREE.Vector3; c: THREE.Color; life: number; max: number; g: number }[] = [];
  private loose: Loose[] = [];
  private timed: Timed[] = [];
  private spare: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]> = {};
  private geos: Record<string, THREE.BufferGeometry> = {
    ring: new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2),
    disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
    ball: new THREE.PlaneGeometry(2.6, 2.6),
    bubble: new THREE.PlaneGeometry(2.2, 2.2),
    beam: new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2),
    arc: slashGeometry(),
  };
  /** Soft round lights that always face the camera. */
  private maps: Record<string, THREE.Texture> = {
    ball: radial([[0, 1], [0.18, 0.95], [0.4, 0.35], [1, 0]]),
    bubble: radial([[0, 0.12], [0.6, 0.16], [0.84, 0.45], [0.92, 1], [1, 0]]),
  };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor(private camera: THREE.Camera) {
    this.debris = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 }), DEBRIS);
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debris.setColorAt(0, new THREE.Color(1, 1, 1));
    this.debris.count = 0; this.debris.frustumCulled = false; this.debris.castShadow = true;
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3));
    const lines = new THREE.LineSegments(this.sparkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    lines.frustumCulled = false;
    this.group.add(this.debris, lines);
  }

  /** Solid chips that bounce on the board. */
  chips(at: THREE.Vector3, colors: number[], n: number, speed = 2.4, size = 0.05, push = new THREE.Vector3()): void {
    for (let i = 0; i < n * this.density; i++) {
      if (this.bits.length >= DEBRIS) this.bits.shift();
      const a = rand(0, 6.28), up = rand(0.3, 1.3);
      const b: Bit = {
        p: at.clone().add(new THREE.Vector3(rand(-0.15, 0.15), rand(-0.2, 0.3), rand(-0.15, 0.15))),
        v: new THREE.Vector3(Math.cos(a) * speed * rand(0.2, 1), up * speed, Math.sin(a) * speed * rand(0.2, 1)).add(push),
        r: new THREE.Euler(rand(0, 6), rand(0, 6), 0), w: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)),
        size: size * rand(0.4, 1.4), life: 0, max: rand(0.7, 1.5), floor: Math.abs(at.x) < 4.4 && Math.abs(at.z) < 4.4,
      };
      this.bits.push(b);
      (b as Bit & { c: THREE.Color }).c = new THREE.Color(colors[Math.floor(Math.random() * colors.length)]);
    }
  }

  /** Bright streaks. */
  spark(at: THREE.Vector3, color: number, n: number, speed = 4, dir?: THREE.Vector3, gravity = 6): void {
    for (let i = 0; i < n * this.density; i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.4, 1.2), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1));
      if (dir) v.addScaledVector(dir, speed * 0.7);
      this.sparks.push({ p: at.clone(), v, c: new THREE.Color(color), life: 0, max: rand(0.18, 0.55), g: gravity });
    }
  }

  private take(kind: string, color: number, opacity: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const m = (this.spare[kind] ??= []).pop() ?? new THREE.Mesh(this.geos[kind], new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, map: this.maps[kind] ?? null }));
    m.userData.kind = kind;
    m.material.color.set(color); m.material.opacity = opacity;
    m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.setScalar(1);
    this.group.add(m);
    return m;
  }
  private timedMesh(kind: string, color: number, life: number, step: Timed['step'], opacity = 1): Timed['o'] {
    const o = this.take(kind, color, opacity);
    this.timed.push({ o, t: 0, life, step });
    step(0, o);
    return o;
  }

  shockwave(at: THREE.Vector3, color: number, radius = 1.4, life = 0.45): void {
    this.timedMesh('ring', color, life, (u, o) => { o.position.set(at.x, 0.05, at.z); o.scale.setScalar(0.1 + radius * (1 - (1 - u) ** 3)); o.material.opacity = 0.9 * (1 - u); });
  }
  burst(at: THREE.Vector3, color: number, radius = 0.5, life = 0.22): void {
    this.timedMesh('ball', color, life, (u, o) => { o.position.copy(at); o.scale.setScalar(radius * (0.3 + 0.7 * Math.sqrt(u))); o.material.opacity = 0.75 * (1 - u) ** 1.5; });
  }
  /** A ward: a bubble that flares where it was hit. */
  ward(at: THREE.Vector3, color: number): void {
    this.timedMesh('bubble', color, 0.5, (u, o) => { o.position.copy(at); o.scale.setScalar(0.72 + 0.04 * Math.sin(u * 20)); o.material.opacity = 0.9 * (1 - u); });
  }
  /** `turn` tilts the cut around the view from attacker to defender. */
  slash(at: THREE.Vector3, yaw: number, turn: number, color: number, size = 0.8, life = 0.2): void {
    this.timedMesh('arc', color, life, (u, o) => { o.position.copy(at); o.rotation.set(0, yaw, turn, 'YXZ'); o.scale.setScalar(size * (0.8 + 0.3 * u)); o.material.opacity = 1 - u * u; });
  }
  beam(a: THREE.Vector3, b: THREE.Vector3, color: number, width = 0.08, life = 0.35): void {
    for (const [w, c, k] of [[1, color, 0.6], [0.45, 0xffffff, 0.95]] as const) {
      const o = this.timedMesh('beam', c, life, (u, m) => { const s = width * w * Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.12)); m.scale.set(s, s, a.distanceTo(b)); m.material.opacity = k * (1 - u ** 3); });
      o.position.copy(a); o.lookAt(b);
    }
  }
  /** A glowing ball that flies from a to b. `arc` lifts the middle of its path. */
  orb(a: THREE.Vector3, b: THREE.Vector3, color: number, life: number, size = 0.09, arc = 0.2, side = 0): void {
    const dir = b.clone().sub(a), perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    this.timedMesh('ball', color, life, (u, o) => {
      o.position.lerpVectors(a, b, u * u * (3 - 2 * u)).addScaledVector(perp, Math.sin(Math.PI * u) * side); o.position.y += Math.sin(Math.PI * u) * arc;
      o.scale.setScalar(size); o.material.opacity = 0.95;
      if (u > 0 && u < 1 && Math.random() < 0.7) this.spark(o.position, color, 1, 0.8, undefined, 0);
    });
  }
  dust(at: THREE.Vector3, n = 10, strength = 1): void { this.chips(new THREE.Vector3(at.x, 0.05, at.z), [0x6b5d50, 0x8b7a66, 0x4a4038], n, 1.3 * strength, 0.026); this.shockwave(at, 0x8a7a66, 0.55 * strength + 0.25, 0.35); }

  /** Breaks a figure into its own parts and throws them. The figure keeps its object; only copies fly. */
  shatter(root: THREE.Object3D, colors: number[], glow: number, push: THREE.Vector3, power = 1): void {
    root.updateMatrixWorld(true);
    const at = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld).add(new THREE.Vector3(0, 0.55, 0));
    root.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const o = new THREE.Mesh(m.geometry as THREE.BufferGeometry, (m.material as THREE.Material));
      m.matrixWorld.decompose(o.position, o.quaternion, o.scale);
      o.castShadow = true;
      this.group.add(o);
      const v = o.position.clone().sub(at).multiplyScalar(3.2 * power).add(new THREE.Vector3(rand(-1, 1), rand(1.2, 3), rand(-1, 1))).addScaledVector(push, rand(0.6, 1.3));
      this.loose.push({ o, v, w: new THREE.Vector3(rand(-8, 8), rand(-8, 8), rand(-8, 8)), t: 0, life: rand(0.75, 1.1), s: o.scale.clone() });
    });
    this.chips(at, colors, 70 * power, 3 * power, 0.055, push.clone().multiplyScalar(0.8));
    this.spark(at, glow, 60 * power, 5.5 * power);
    this.burst(at, glow, 0.75 * power, 0.28);
    this.shockwave(at, glow, 1.7 * power, 0.55);
  }

  update(dt: number): void {
    const g = 9.8;
    this.bits = this.bits.filter((b) => (b.life += dt) < b.max);
    this.bits.forEach((b, i) => {
      b.v.y -= g * dt; b.p.addScaledVector(b.v, dt);
      if (b.floor && b.p.y < 0.02 && b.v.y < 0) { b.p.y = 0.02; b.v.y *= -0.35; b.v.x *= 0.6; b.v.z *= 0.6; b.w.multiplyScalar(0.5); }
      b.r.x += b.w.x * dt; b.r.y += b.w.y * dt; b.r.z += b.w.z * dt;
      const s = b.size * Math.min(1, (1 - b.life / b.max) * 3);
      this.debris.setMatrixAt(i, this.m.compose(b.p, this.q.setFromEuler(b.r), new THREE.Vector3(s, s, s)));
      this.debris.setColorAt(i, (b as Bit & { c: THREE.Color }).c);
    });
    this.debris.count = this.bits.length;
    this.debris.instanceMatrix.needsUpdate = true;
    this.debris.instanceColor!.needsUpdate = true;

    this.sparks = this.sparks.filter((s) => (s.life += dt) < s.max);
    const pos = this.sparkGeo.attributes.position as THREE.BufferAttribute, col = this.sparkGeo.attributes.color as THREE.BufferAttribute;
    this.sparks.forEach((s, i) => {
      s.v.y -= s.g * dt; s.p.addScaledVector(s.v, dt);
      const k = 1 - s.life / s.max, t = 0.035;
      pos.setXYZ(i * 2, s.p.x, s.p.y, s.p.z); pos.setXYZ(i * 2 + 1, s.p.x - s.v.x * t, s.p.y - s.v.y * t, s.p.z - s.v.z * t);
      col.setXYZ(i * 2, s.c.r * k * 2 + k * 0.4, s.c.g * k * 2 + k * 0.4, s.c.b * k * 2 + k * 0.4); col.setXYZ(i * 2 + 1, 0, 0, 0);
    });
    this.sparkGeo.setDrawRange(0, this.sparks.length * 2);
    pos.needsUpdate = col.needsUpdate = true;

    this.loose = this.loose.filter((l) => {
      l.t += dt;
      if (l.t >= l.life) { this.group.remove(l.o); return false; }
      l.v.y -= g * dt; l.o.position.addScaledVector(l.v, dt);
      if (l.o.position.y < 0.05 && l.v.y < 0) { l.v.y *= -0.3; l.v.x *= 0.6; l.v.z *= 0.6; l.o.position.y = 0.05; }
      l.o.rotateX(l.w.x * dt); l.o.rotateY(l.w.y * dt);
      l.o.scale.copy(l.s).multiplyScalar(Math.min(1, (1 - l.t / l.life) * 2.2));
      return true;
    });
    this.timed = this.timed.filter((e) => {
      e.t += dt;
      const u = e.t / e.life;
      if (u < 1) { e.step(u, e.o); if (e.o.material.map) e.o.quaternion.copy(this.camera.quaternion); return true; }
      this.group.remove(e.o); (this.spare[e.o.userData.kind as string] ??= []).push(e.o);
      return false;
    });
  }

  clear(): void { this.bits = []; this.sparks = []; for (const l of this.loose) l.life = 0; for (const e of this.timed) e.t = e.life; this.update(0); }
  get active(): boolean { return this.bits.length + this.sparks.length + this.loose.length + this.timed.length > 0; }
}

function radial(stops: [number, number][]): THREE.Texture {
  const c = document.createElement('canvas'), g = (c.width = c.height = 128, c.getContext('2d')!), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of stops) r.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** A crescent, fat in the middle and sharp at both ends. */
function slashGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape(), n = 20, pt = (i: number, r: number) => { const a = -1.15 + (2.3 * i) / n; return [Math.sin(a) * r, Math.cos(a) * r - 0.6] as const; };
  s.moveTo(...pt(0, 1));
  for (let i = 1; i <= n; i++) s.lineTo(...pt(i, 1));
  for (let i = n - 1; i > 0; i--) s.lineTo(...pt(i, 1 - 0.2 * Math.sin((Math.PI * i) / n)));
  return new THREE.ShapeGeometry(s);
}
