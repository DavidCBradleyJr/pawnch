import * as THREE from 'three';
import type { Landmark } from './geometry';

export type HandState = 'track' | 'piece' | 'hold' | 'illegal' | 'lost';

const COLORS: Record<HandState, number> = { track: 0xffffff, piece: 0x58a6ff, hold: 0xffc93c, illegal: 0xff4438, lost: 0xc8c8d4 };
const SHAPE: Record<HandState, number> = { track: 0, piece: 1, hold: 2, illegal: 3, lost: 4 };
const FADES = 10;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vPx;
uniform vec2 uP[21];
uniform vec2 uAnchor;
uniform float uUnit, uOpacity, uTime, uPinch, uDwell, uAlpha, uReticle;
uniform int uShape;
uniform vec3 uColor;
uniform vec4 uFade[${FADES}];
uniform vec3 uNudge;

float seg(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
float edge(vec2 p, vec2 a, vec2 b, inout float s) {
  vec2 e = b - a, w = p - a;
  bvec3 c = bvec3(p.y >= a.y, p.y < b.y, e.x * w.y > e.y * w.x);
  if (all(c) || all(not(c))) s = -s;
  vec2 d = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-5), 0.0, 1.0);
  return dot(d, d);
}
float palm(vec2 p) {
  float s = 1.0, d = 1e9;
  vec2 a = uP[0] + (uP[17] - uP[5]) * 0.16, b = uP[0] - (uP[17] - uP[5]) * 0.2;
  d = min(d, edge(p, b, uP[1], s)); d = min(d, edge(p, uP[1], uP[5], s)); d = min(d, edge(p, uP[5], uP[9], s));
  d = min(d, edge(p, uP[9], uP[13], s)); d = min(d, edge(p, uP[13], uP[17], s)); d = min(d, edge(p, uP[17], a, s)); d = min(d, edge(p, a, b, s));
  return s * sqrt(d);
}
float finger(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d, float r) {
  return min(min(seg(p, a, b, r * 1.08, r), seg(p, b, c, r, r * 0.92)), seg(p, c, d, r * 0.92, r * 0.76));
}
float ringPart(vec2 q, float r, float w) { return abs(length(q) - r) - w; }

void main() {
  vec2 p = (vPx - uAnchor) / uUnit;
  float dPalm = palm(p) - 0.13;
  float f0 = min(seg(p, uP[1], uP[2], 0.19, 0.15), min(seg(p, uP[2], uP[3], 0.15, 0.125), seg(p, uP[3], uP[4], 0.125, 0.1)));
  float f1 = finger(p, uP[5], uP[6], uP[7], uP[8], 0.125);
  float f2 = finger(p, uP[9], uP[10], uP[11], uP[12], 0.13);
  float f3 = finger(p, uP[13], uP[14], uP[15], uP[16], 0.12);
  float f4 = finger(p, uP[17], uP[18], uP[19], uP[20], 0.102);
  vec2 down = normalize(uP[0] - uP[9] + vec2(1e-4));
  float arm = seg(p, uP[0], uP[0] + down * 0.95, 0.24, 0.3);
  float fingers = smin(smin(smin(f1, f2, 0.035), f3, 0.035), f4, 0.035);
  float d = smin(smin(dPalm, fingers, 0.11), f0, 0.13);
  d = smin(d, arm, 0.22);

  float px = 1.0 / uUnit;
  float inside = smoothstep(px, -px, d);
  // Rounded shading from the distance field, plus soft creases where fingers cross the palm.
  float body = 0.72 + 0.28 * smoothstep(-0.02, -0.16, d);
  float inner = min(min(f1, f2), min(f3, min(f4, f0)));
  float crease = smoothstep(0.03, 0.0, abs(inner)) * smoothstep(-0.02, -0.09, d) * 0.35;
  float line = exp(-pow(d / 0.03, 2.0));
  float glow = d > 0.0 ? exp(-d * 7.0) * 0.7 : 0.0;
  float armFade = 1.0 - smoothstep(0.15, 0.95, dot(p - uP[0], down));

  float fade = 1.0;
  for (int i = 0; i < ${FADES}; i++) if (uFade[i].z > 0.0) fade *= mix(uFade[i].w, 1.0, smoothstep(uFade[i].z * 0.55, uFade[i].z * 1.25, distance(vPx, uFade[i].xy)));

  float pulse = uShape == 4 ? 0.45 + 0.3 * sin(uTime * 7.0) : 1.0;
  float alpha = (inside * uOpacity * (body - crease) + (line * 0.95 + glow * 0.5) * min(1.0, uOpacity * 2.0)) * fade * armFade * pulse;
  vec3 fill = mix(uColor, vec3(1.0), 0.35);
  vec3 col = mix(fill, uColor, clamp(line + glow, 0.0, 1.0));

  // Reticle, in CSS pixels, exactly on the pinch point.
  vec2 q = vPx - uAnchor;
  float r = 1e3, aa = 0.8;
  if (uShape == 0) r = min(ringPart(q, 7.0, 1.2), length(q) - 1.8);
  else if (uShape == 1) { vec2 a = abs(q); r = max(max(a.x, a.y) - 12.5, -(max(a.x, a.y) - 10.0)); r = max(r, 6.0 - min(a.x, a.y)); r = min(r, length(q) - 2.2); }
  else if (uShape == 2) { float m = abs(q.x) + abs(q.y); r = min(abs(m - 13.0) - 1.6, m - 5.5); }
  else if (uShape == 3) { vec2 a = abs(vec2(q.x + q.y, q.x - q.y)) * 0.7071; r = min(max(a.x - 1.7, a.y - 11.0), max(a.y - 1.7, a.x - 11.0)); }
  else { float an = atan(q.y, q.x) + uTime; r = max(ringPart(q, 10.0, 1.2), 0.4 - abs(fract(an * 0.9549) - 0.5) * 6.0); }
  float mark = smoothstep(aa, -aa, r);
  // Closes in as the fingers do. Meets the reticle at the moment of grabbing.
  float closing = uShape == 2 ? 0.0 : smoothstep(aa, -aa, ringPart(q, mix(44.0, 15.0, uPinch), 1.3)) * (0.35 + 0.65 * uPinch);
  float turn = fract(atan(q.x, -q.y) / 6.28318 + 1.0);
  float dwell = uDwell > 0.0 ? smoothstep(aa, -aa, ringPart(q, 24.0, 3.2)) * (turn < uDwell ? 1.0 : 0.22) : 0.0;
  float arrow = 0.0;
  if (uNudge.z > 0.0) {
    vec2 n = uNudge.xy, t = vec2(-n.y, n.x), c = q - n * (78.0 + 7.0 * sin(uTime * 8.0));
    float u = dot(c, n), v = abs(dot(c, t));
    arrow = max(smoothstep(aa, -aa, max(abs(u + v - 16.0) - 3.2, v - 17.0)), smoothstep(aa, -aa, max(v - 3.0, abs(u) - 15.0)));
  }
  float hud = max(max(mark, closing), max(dwell, arrow)) * uReticle;
  float halo = exp(-max(r, 0.0) * 0.35) * 0.55 * uReticle;
  vec3 out3 = mix(col, vec3(0.0), halo * (1.0 - hud) * 0.8);
  out3 = mix(out3, uColor, hud);
  float a = max(max(alpha, hud * pulse), halo * 0.6);
  gl_FragColor = vec4(out3, a * uAlpha);
  #include <colorspace_fragment>
}`;

export interface SilhouetteFrame {
  /** Pinch point on screen, in CSS pixels. */
  anchor: { x: number; y: number };
  /** Palm length on screen, in CSS pixels. */
  unit: number;
  shape: Landmark[];
  state: HandState;
  pinch: number;
  dwell: number;
  nudge: { x: number; y: number } | null;
  opacity: number;
  /** Places where the hand must not hide what matters: position, radius, remaining opacity. */
  clear: { x: number; y: number; r: number; keep: number }[];
  time: number;
}

/** The hand, drawn as one distance field so 21 points read as a single smooth shape. */
export class Silhouette {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private u: Record<string, THREE.IUniform>;
  private color = new THREE.Color(0xffffff);
  private alpha = 0;

  constructor(private ghost: number | null = null) {
    this.u = {
      uP: { value: Array.from({ length: 21 }, () => new THREE.Vector2()) }, uAnchor: { value: new THREE.Vector2() }, uUnit: { value: 100 },
      uOpacity: { value: 0.35 }, uTime: { value: 0 }, uPinch: { value: 0 }, uDwell: { value: 0 }, uAlpha: { value: 0 }, uReticle: { value: ghost === null ? 1 : 0 },
      uShape: { value: 0 }, uColor: { value: this.color }, uNudge: { value: new THREE.Vector3() }, uFade: { value: Array.from({ length: FADES }, () => new THREE.Vector4()) },
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vPx; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPx = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: FRAGMENT,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  hide(dt: number): void { this.fade(0, dt); }

  show(f: SilhouetteFrame, dt: number): void {
    const u = this.u, pts = u.uP.value as THREE.Vector2[];
    let x0 = -0.5, x1 = 0.5, y0 = -0.5, y1 = 0.5;
    f.shape.forEach((p, i) => { pts[i].set(p.x, p.y); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
    // Room for the forearm and the glow.
    x0 -= 0.75; x1 += 0.75; y0 -= 0.6; y1 += 1.1;
    const pad = Math.max(0, 100 / f.unit);
    x0 = Math.min(x0, -pad); x1 = Math.max(x1, pad); y0 = Math.min(y0, -pad); y1 = Math.max(y1, pad);
    this.mesh.scale.set((x1 - x0) * f.unit, (y1 - y0) * f.unit, 1);
    this.mesh.position.set(f.anchor.x + ((x0 + x1) / 2) * f.unit, f.anchor.y + ((y0 + y1) / 2) * f.unit, 0);
    (u.uAnchor.value as THREE.Vector2).set(f.anchor.x, f.anchor.y);
    u.uUnit.value = f.unit; u.uOpacity.value = f.opacity; u.uTime.value = f.time; u.uPinch.value = f.pinch; u.uDwell.value = f.dwell;
    u.uShape.value = SHAPE[f.state];
    this.color.lerp(new THREE.Color(this.ghost ?? COLORS[f.state]), 1 - Math.exp(-dt * 18));
    (u.uNudge.value as THREE.Vector3).set(f.nudge?.x ?? 0, f.nudge?.y ?? 0, f.nudge ? 1 : 0);
    const near = [...f.clear].sort((a, b) => Math.hypot(a.x - f.anchor.x, a.y - f.anchor.y) - Math.hypot(b.x - f.anchor.x, b.y - f.anchor.y));
    (u.uFade.value as THREE.Vector4[]).forEach((v, i) => { const c = near[i]; v.set(c?.x ?? 0, c?.y ?? 0, c?.r ?? 0, c?.keep ?? 1); });
    this.fade(1, dt);
  }

  private fade(to: number, dt: number): void {
    this.alpha += (to - this.alpha) * (1 - Math.exp(-dt * 12));
    this.u.uAlpha.value = this.alpha;
    this.mesh.visible = this.alpha > 0.01;
  }
}
