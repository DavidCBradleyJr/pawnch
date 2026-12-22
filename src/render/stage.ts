import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clamp, damp, lerp, type BoardPoint } from '../core/board-math';
import type { Color } from '../core/game';
import { Arena } from './arena';
import type { Palette } from './palette';

export type QualityLevel = 0 | 1 | 2;
export type CameraMode = 'arena' | 'hand' | 'top';
export interface CameraShot { pos: THREE.Vector3; look: THREE.Vector3; fov: number }

const ELEVATION: Record<CameraMode, number> = { arena: 0.86, hand: 1.16, top: 1.5707 };

/** Renderer, lights, camera and quality. Owns the canvas; knows nothing about chess rules. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly overlay = new THREE.Scene();
  /** Pixel coordinates, origin top-left. */
  readonly overlayCamera = new THREE.OrthographicCamera(0, 1, 0, 1, -10, 10);
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 80);
  readonly arena: Arena;
  mode: CameraMode = 'arena';
  side: Color = 'w';
  /** A cinematic camera. Blends in and out over the player's own view. */
  shot: CameraShot | null = null;
  shake = 0;
  fps = 60;
  level: QualityLevel = 2;
  locked = false;
  /** True while a hand is tracked, so the board holds still under it. */
  orbitLocked = false;
  width = 1;
  height = 1;
  /** Space covered by UI, in CSS pixels, that the board should keep clear of. */
  insets = { top: 0, right: 0, bottom: 0, left: 0 };

  private yaw = 0;
  private yawOffset = 0;
  private tiltOffset = 0;
  private elevation = ELEVATION.arena;
  private zoomFactor = 1;
  private distance = 14;
  private blend = 0;
  private lastShot: CameraShot | null = null;
  private key: THREE.DirectionalLight;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private slow = 0;
  private fast = 0;
  private flashLight = new THREE.PointLight(0xffffff, 0, 7, 1.6);
  private recordSize: { w: number; h: number } | null = null;
  private ray = new THREE.Raycaster();
  private boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(readonly canvas: HTMLCanvasElement, palette: Palette) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.autoClear = false;

    this.scene.background = new THREE.Color(0x0b0a11);
    this.scene.fog = new THREE.FogExp2(0x0d0b14, 0.034);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.34;
    pmrem.dispose();

    this.arena = new Arena(palette);
    this.scene.add(this.arena.group);
    this.scene.add(new THREE.HemisphereLight(0xb9c8ff, 0x2a1a14, 0.5));
    this.key = new THREE.DirectionalLight(0xffe6c4, 2.7);
    this.key.position.set(-5.5, 11, 3.5);
    this.key.castShadow = true;
    const s = this.key.shadow.camera;
    s.left = s.bottom = -6.2; s.right = s.top = 6.2; s.near = 3; s.far = 24;
    this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.025; this.key.shadow.radius = 3;
    const cool = new THREE.DirectionalLight(0x7fb0ff, 0.55); cool.position.set(8, 5, 7);
    const warm = new THREE.DirectionalLight(0xff7a45, 1.0); warm.position.set(-7, 4, -9);
    this.scene.add(this.key, cool, warm, this.flashLight);
    this.setQuality(2);
  }

  setQuality(level: QualityLevel, locked = this.locked): void {
    this.level = level;
    this.locked = locked;
    const shadow = [0, 1024, 2048][level];
    this.key.castShadow = shadow > 0;
    if (shadow && this.key.shadow.mapSize.x !== shadow) {
      this.key.shadow.mapSize.set(shadow, shadow);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.arena.setDetail(level > 0);
    if (level === 2 && !this.composer) {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.5, 1.05);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }

  resize(): void {
    this.width = this.recordSize?.w ?? Math.max(1, this.canvas.clientWidth);
    this.height = this.recordSize?.h ?? Math.max(1, this.canvas.clientHeight);
    const ratio = this.recordSize ? 1 : Math.min(devicePixelRatio, [0.85, 1.25, 2][this.level]);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.overlayCamera.right = this.width; this.overlayCamera.bottom = this.height;
    this.overlayCamera.updateProjectionMatrix();
    this.distance = this.fit();
  }

  /** Renders at an exact pixel size, for clips. Null goes back to the page. */
  setRecording(size: { w: number; h: number } | null): void { this.recordSize = size; this.resize(); }

  setMode(mode: CameraMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.yawOffset = 0; this.tiltOffset = 0; this.zoomFactor = 1;
    this.arena.setScenery(mode !== 'top');
  }
  setSide(side: Color, snap = false): void {
    this.side = side;
    this.yawOffset = 0;
    if (snap) this.yaw = side === 'w' ? 0 : Math.PI;
  }
  orbit(dx: number, dy: number): void {
    if (this.mode === 'top' || this.orbitLocked) return;
    this.yawOffset -= dx * 0.006;
    this.tiltOffset = clamp(this.tiltOffset + dy * 0.004, -0.55, 0.62);
  }
  zoom(f: number): void { if (!this.orbitLocked) this.zoomFactor = clamp(this.zoomFactor * f, 0.5, 1.5); }

  /** Distance at which the whole board, with standing pieces, fits the free part of the screen. */
  private fit(): number {
    const i = this.insets, key = [this.mode, this.width, this.height, i.top, i.right, i.bottom, i.left].join();
    if (key !== this.fitKey) { this.fitKey = key; this.fitted = this.measure(); }
    return this.fitted;
  }
  /** Tall screens have height to spare, so look down more steeply and fill it. */
  private lean(): number { return this.mode === 'top' ? ELEVATION.top : ELEVATION[this.mode] + (this.width < this.height ? (this.mode === 'arena' ? 0.2 : 0.06) : 0); }
  private fitKey = '';
  private fitted = 14;

  private measure(): number {
    const el = this.lean(), cam = this.camera.clone();
    cam.clearViewOffset();
    cam.aspect = this.width / this.height;
    cam.fov = 38; cam.updateProjectionMatrix();
    const { top, right, bottom, left } = this.recordSize ? { top: 0, right: 0, bottom: 0, left: 0 } : this.insets;
    const fx = clamp((this.width - left - right) / this.width, 0.35, 1), fy = clamp((this.height - top - bottom) / this.height, 0.35, 1);
    const v = new THREE.Vector3();
    let lo = 4, hi = 45;
    for (let i = 0; i < 22; i++) {
      const d = (lo + hi) / 2;
      cam.position.set(0, Math.sin(el) * d, Math.cos(el) * d); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
      let x = 0, yMax = -9, yMin = 9;
      for (const [px, pz, py] of [[4.55, 4.7, 0], [4.55, -4.7, 0], [4, -3.6, this.mode === 'top' ? 0 : 1.3]]) {
        v.set(px, py, pz).project(cam);
        x = Math.max(x, Math.abs(v.x)); yMax = Math.max(yMax, v.y); yMin = Math.min(yMin, v.y);
      }
      if (x > fx * 0.98 || (yMax - yMin) / 2 > fy * 0.98) lo = d; else hi = d;
    }
    // Centre the board in the free area by shifting the lens, not the aim.
    cam.position.set(0, Math.sin(el) * hi, Math.cos(el) * hi); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const a = v.set(4, this.mode === 'top' ? 0 : 1.3, -3.6).project(cam).y, b = v.set(4.55, 0, 4.7).project(cam).y;
    this.centre = { x: (right - left) / 2, y: (bottom - top) / 2 - ((a + b) / 2) * (this.height / 2) };
    return hi;
  }
  private centre = { x: 0, y: 0 };

  flash(at: THREE.Vector3, color: number, intensity: number): void {
    this.flashLight.position.copy(at).add(new THREE.Vector3(0, 0.6, 0));
    this.flashLight.color.set(color);
    this.flashLight.intensity = intensity;
  }

  update(dt: number, time: number): void {
    this.arena.update(time, dt);
    this.flashLight.intensity *= Math.exp(-dt * 9);
    const k = damp(5, dt);
    const targetYaw = (this.side === 'w' ? 0 : Math.PI) + this.yawOffset;
    this.yaw += (targetYaw - this.yaw) * k;
    const el = clamp(this.lean() + this.tiltOffset, 0.28, 1.5707);
    this.elevation += (el - this.elevation) * k;
    this.distance = lerp(this.distance, this.fit() * this.zoomFactor, k);

    const cam = this.camera, e = this.elevation, d = this.distance;
    const pos = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(e) * d, Math.sin(e) * d, Math.cos(this.yaw) * Math.cos(e) * d);
    const look = new THREE.Vector3();
    let fov = 38;
    if (this.shot) this.lastShot = this.shot;
    this.blend = clamp(this.blend + (this.shot ? dt * 3.4 : -dt * 3), 0, 1);
    const w = this.blend * this.blend * (3 - 2 * this.blend);
    if (this.lastShot && w > 0) { pos.lerp(this.lastShot.pos, w); look.lerp(this.lastShot.look, w); fov = lerp(fov, this.lastShot.fov, w); }
    if (this.shake > 0.001) {
      pos.x += Math.sin(time * 91) * this.shake * 0.09; pos.y += Math.sin(time * 117 + 1) * this.shake * 0.08; look.x += Math.sin(time * 77 + 2) * this.shake * 0.05;
      this.shake *= Math.exp(-dt * 7);
    }
    cam.position.copy(pos);
    // Looking straight down, "up" must come from the player's side.
    cam.up.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(e > 1.45 && w === 0 ? 1 : 0).add(e > 1.45 && w === 0 ? new THREE.Vector3() : new THREE.Vector3(0, 1, 0));
    cam.lookAt(look);
    cam.fov = fov;
    const s = 1 - w;
    (this.scene.fog as THREE.FogExp2).density = 0.42 / Math.max(12, pos.length());
    cam.setViewOffset(this.width, this.height, this.centre.x * s, this.centre.y * s, this.width, this.height);
    cam.updateMatrixWorld();
  }

  /** Cuts straight to the cinematic camera, for clips. */
  cutTo(shot: CameraShot): void { this.shot = this.lastShot = shot; this.blend = 1; }
  releaseShot(snap = false): void { this.shot = null; if (snap) this.blend = 0; }

  render(overlay = true): void {
    const r = this.renderer;
    if (this.level === 2 && this.composer) this.composer.render();
    else { r.setRenderTarget(null); r.clear(); r.render(this.scene, this.camera); }
    if (overlay && this.overlay.children.some((c) => c.visible)) r.render(this.overlay, this.overlayCamera);
  }

  /** Lowers or raises quality to hold the frame rate. `target` is 30 on phones, 55 on desktop. */
  adapt(frameMs: number, target: number): void {
    if (frameMs > 400) return; // tab was hidden
    this.fps += (1000 / Math.max(frameMs, 1) - this.fps) * 0.05;
    if (this.locked) return;
    this.slow = this.fps < target ? this.slow + frameMs : 0;
    this.fast = this.fps > target * 1.06 && this.fps > 57 ? this.fast + frameMs : 0;
    if (this.slow > 1800 && this.level > 0) { this.slow = 0; this.demoted = performance.now(); this.setQuality((this.level - 1) as QualityLevel); this.fps = target; }
    // Climb back only once things have been smooth for a long time, so quality does not see-saw.
    else if (this.fast > 20000 && this.level < 2 && performance.now() - this.demoted > 60000) { this.fast = 0; this.setQuality((this.level + 1) as QualityLevel); }
  }
  private demoted = 0;

  ndc(clientX: number, clientY: number): THREE.Vector2 {
    const b = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((clientX - b.left) / b.width) * 2 - 1, -((clientY - b.top) / b.height) * 2 + 1);
  }
  raycaster(clientX: number, clientY: number): THREE.Raycaster { this.ray.setFromCamera(this.ndc(clientX, clientY), this.camera); return this.ray; }
  boardPoint(clientX: number, clientY: number): BoardPoint | null {
    const hit = this.raycaster(clientX, clientY).ray.intersectPlane(this.boardPlane, new THREE.Vector3());
    return hit && Math.abs(hit.x) < 5 && Math.abs(hit.z) < 5 ? { x: hit.x, z: hit.z } : null;
  }
  /** World position to CSS pixels inside the canvas. */
  toScreen(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }
}
