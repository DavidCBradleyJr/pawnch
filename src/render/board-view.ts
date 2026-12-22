import * as THREE from 'three';
import { Emitter } from '../core/emitter';
import { clamp, damp, dist, pointToSquare, smooth, squareToPoint, type BoardPoint } from '../core/board-math';
import type { Color, MoveRecord, PieceSymbol, Square } from '../core/game';
import type { Interaction } from '../input/interaction';
import { Markers, type Decal } from './markers';
import type { Palette } from './palette';
import { PieceFactory, type PieceMaterial } from './pieces/factory';
import { tokenMesh } from './pieces/tokens';
import { HEIGHT } from './pieces/warriors';
import type { Stage } from './stage';

export interface Placement { type: PieceSymbol; color: Color; square: Square }

export interface PieceView {
  type: PieceSymbol;
  color: Color;
  square: Square;
  root: THREE.Group;
  figure: THREE.Object3D;
  token: THREE.Mesh;
  material: PieceMaterial;
  glide: { from: THREE.Vector3; t: number; dur: number; hop: number; sound: boolean; then?: () => void } | null;
  vel: THREE.Vector3;
  /** A mated king lies on its side. */
  fallen: boolean;
  lean?: number;
}

/** Plays one capture. The board view starts it, updates it and can end it at any moment. */
export interface Performance {
  update(dt: number): boolean;
  /** Jumps to the end. Must leave no trace in the scene. */
  finish(): void;
}
export type FightStarter = (attacker: PieceView, victim: PieceView, rec: MoveRecord) => Performance | null;
export type FinaleStarter = (attacker: PieceView, king: PieceView, rec: MoveRecord) => Performance | null;

/** An opponent's piece carried live over the network, or by the NPC. */
export interface RemoteHold { from: Square; x: number; z: number }

interface ViewEvents {
  land: { type: PieceSymbol };
  /** Every animation for the latest move has finished. */
  settled: MoveRecord;
  promoted: { square: Square };
}

export const CARRY_HEIGHT = 0.5;
const FALLEN = Math.PI / 2 * 0.98;

/** Shows whatever the game says. Its own piece map changes at once; only the visuals take time. */
export class BoardView extends Emitter<ViewEvents> {
  readonly factory: PieceFactory;
  readonly markers: Markers;
  readonly group = new THREE.Group();
  startFight: FightStarter = () => null;
  startFinale: FinaleStarter = () => null;
  /** Which standing pieces should duck out of the camera's way. */
  hidden: ((x: number, z: number) => boolean) | null = null;
  remote: RemoteHold | null = null;
  hint: { from: Square; to: Square } | null = null;
  /** Board state that is only decoration, refreshed by the app after each change. */
  status: { last: MoveRecord | null; checked: Square | null; responders: Square[] } = { last: null, checked: null, responders: [] };
  keyboardCursor: Square | null = null;

  private pieces = new Map<Square, PieceView>();
  private show: Performance | null = null;
  private current: MoveRecord | null = null;
  private flat = false;
  private stars: PieceView[] = [];
  /** Set while everything is being ended at once, so no new cinematic begins. */
  private hurry = false;

  constructor(private stage: Stage, private palette: Palette) {
    super();
    this.factory = new PieceFactory(palette);
    this.markers = new Markers(palette);
    this.group.add(this.markers.group);
    stage.scene.add(this.group);
  }

  at(sq: Square): PieceView | undefined { return this.pieces.get(sq); }
  get all(): Iterable<PieceView> { return this.pieces.values(); }
  get fighting(): boolean { return this.show !== null; }
  get busy(): boolean { return this.show !== null || [...this.pieces.values()].some((p) => p.glide); }

  setPalette(p: Palette): void {
    this.palette = this.markers.palette = p;
    this.factory.setPalette(p);
    this.stage.arena.setPalette(p);
    this.finish();
    const list = [...this.pieces.values()].map(({ type, color, square }) => ({ type, color, square }));
    for (const v of this.pieces.values()) this.dispose(v);
    this.pieces.clear();
    for (const l of list) this.spawn(l);
  }

  setFlat(flat: boolean): void { this.flat = flat; for (const p of this.pieces.values()) this.dress(p); }

  /** During fights the flat view shows real figures, so there is something to watch. */
  private dress(p: PieceView): void {
    const figures = !this.flat || this.show !== null;
    p.figure.visible = figures;
    p.token.visible = !figures;
  }

  spawn({ type, color, square }: Placement): PieceView {
    const material = this.factory.material(color);
    const root = new THREE.Group();
    const figure = this.factory.idle(type, color, material);
    const token = tokenMesh(type, color, this.palette);
    // Knights stand at an angle so the horse's profile, their whole identity, faces the players.
    figure.rotation.y = (color === 'w' ? Math.PI : 0) + (type === 'n' ? 0.8 : 0);
    root.add(figure, token);
    const p = squareToPoint(square);
    root.position.set(p.x, 0, p.z);
    this.group.add(root);
    const v: PieceView = { type, color, square, root, figure, token, material, glide: null, vel: new THREE.Vector3(), fallen: false };
    this.pieces.set(square, v);
    this.dress(v);
    return v;
  }

  dispose(p: PieceView): void {
    this.group.remove(p.root);
    p.material.dispose();
    (p.token.material as THREE.Material).dispose();
  }

  /** Matches the display to a full position, reusing pieces so undo looks like a move. */
  sync(list: Placement[], animate = true): void {
    this.finish();
    for (const p of this.pieces.values()) p.fallen = false;
    const wanted = new Map(list.map((l) => [l.square, l]));
    const spare: PieceView[] = [];
    for (const [sq, p] of [...this.pieces]) {
      const w = wanted.get(sq);
      if (w && w.type === p.type && w.color === p.color) wanted.delete(sq);
      else { spare.push(p); this.pieces.delete(sq); }
    }
    for (const w of wanted.values()) {
      const same = spare.filter((p) => p.type === w.type && p.color === w.color)
        .sort((a, b) => dist(squareToPoint(a.square), squareToPoint(w.square)) - dist(squareToPoint(b.square), squareToPoint(w.square)))[0];
      if (!same || !animate) { this.spawn(w); continue; }
      spare.splice(spare.indexOf(same), 1);
      same.square = w.square;
      this.pieces.set(w.square, same);
      this.glide(same, 0.35, 0.3, false);
    }
    for (const p of spare) this.dispose(p);
  }

  /** Shows a move the game has already made. Anything still playing is finished first. */
  applyMove(rec: MoveRecord): void {
    this.finish();
    const mover = this.pieces.get(rec.from);
    if (!mover) return;
    const victim = rec.capturedSquare ? this.pieces.get(rec.capturedSquare) : undefined;
    this.pieces.delete(rec.from);
    if (rec.capturedSquare) this.pieces.delete(rec.capturedSquare);
    mover.square = rec.to;
    this.pieces.set(rec.to, mover);
    this.current = rec;

    const settle = () => { if (this.current === rec) { this.current = null; this.emit('settled', rec); } };
    const done = () => {
      const actor = rec.promotion ? this.promote(mover, rec.promotion) : mover;
      const king = rec.checkmate ? [...this.pieces.values()].find((p) => p.type === 'k' && p.color !== rec.color) : undefined;
      if (!king) return settle();
      const perf = this.hurry ? null : this.startFinale(actor, king, rec);
      if (!perf) { king.fallen = true; return settle(); }
      this.perform(perf, [actor, king], () => { king.fallen = true; king.lean = king.root.rotation.z = FALLEN; settle(); });
    };
    if (rec.castle) {
      const rook = this.pieces.get(rec.castle.from);
      if (rook) {
        this.pieces.delete(rec.castle.from);
        rook.square = rec.castle.to;
        this.pieces.set(rec.castle.to, rook);
        this.glide(rook, 0.5, 0.75, true);
      }
    }
    const perf = victim ? this.startFight(mover, victim, rec) : null;
    if (perf && victim) return this.perform(perf, [mover, victim], () => { this.dispose(victim); done(); });
    if (victim) this.dispose(victim);
    const p = squareToPoint(rec.to), away = Math.hypot(mover.root.position.x - p.x, mover.root.position.z - p.z);
    const carried = away < 0.7;
    this.glide(mover, carried ? 0.14 : 0.3 + Math.min(0.3, away * 0.05), carried ? 0 : rec.piece === 'n' ? 0.9 : 0.35, true, done);
  }

  private perform(perf: Performance, stars: PieceView[], then: () => void): void {
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      this.show = null; this.stars = [];
      for (const p of stars) this.rest(p);
      for (const p of this.pieces.values()) this.dress(p);
      then();
    };
    this.stars = stars;
    this.show = { update: (dt) => { if (perf.update(dt)) return true; end(); return false; }, finish: () => { perf.finish(); end(); } };
    for (const p of [...this.pieces.values(), ...stars]) { p.glide = p.glide && stars.includes(p) ? null : p.glide; this.dress(p); }
  }

  /** Ends every running animation right now, leaving the exact final position. */
  finish(): void {
    this.hurry = true;
    this.show?.finish();
    for (const p of [...this.pieces.values()]) {
      const g = p.glide;
      if (!g) continue;
      p.glide = null;
      this.rest(p);
      g.then?.();
    }
    this.hurry = false;
  }
  skipFight(): void { this.show?.finish(); }

  private rest(p: PieceView): void {
    const { x, z } = squareToPoint(p.square);
    p.root.position.set(x, 0, z);
    p.root.rotation.set(0, 0, 0);
    p.root.scale.setScalar(1);
    p.root.visible = true;
    p.vel.set(0, 0, 0);
  }

  private promote(p: PieceView, to: PieceSymbol): PieceView {
    this.dispose(p);
    const fresh = this.spawn({ type: to, color: p.color, square: p.square });
    fresh.root.scale.setScalar(0.2);
    this.glide(fresh, 0.45, 0.25, false);
    this.emit('promoted', { square: p.square });
    return fresh;
  }

  glide(p: PieceView, dur: number, hop: number, sound: boolean, then?: () => void): void {
    p.glide = { from: p.root.position.clone(), t: 0, dur, hop, sound, then };
  }

  pick(clientX: number, clientY: number, filter: (sq: Square) => boolean): Square | null {
    const ray = this.stage.raycaster(clientX, clientY);
    if (this.flat) {
      const p = this.stage.boardPoint(clientX, clientY), sq = p && pointToSquare(p);
      return sq && this.pieces.has(sq) && filter(sq) ? sq : null;
    }
    // Upright capsules are kinder targets than exact meshes, and much cheaper.
    let best: Square | null = null, bestD = Infinity;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), hit = new THREE.Vector3(), seg = new THREE.Vector3();
    for (const [sq, p] of this.pieces) {
      if (!filter(sq)) continue;
      a.copy(p.root.position).setY(0.1); b.copy(a).setY(HEIGHT[p.type] - 0.12);
      if (ray.ray.distanceSqToSegment(a, b, hit, seg) > 0.27 ** 2) continue;
      const d = hit.distanceTo(ray.ray.origin);
      if (d < bestD) { bestD = d; best = sq; }
    }
    return best;
  }

  update(dt: number, time: number, ui: Interaction): void {
    this.show?.update(dt);
    const held = ui.held, chosen = held ?? (ui.pending ? { from: ui.pending.from, pos: squareToPoint(ui.pending.to), selected: false } : null);
    const shadows: { x: number; z: number; size: number; opacity: number }[] = [];
    const movers = new Set(this.status.responders);

    for (const [sq, p] of this.pieces) {
      const pos = p.root.position, home = squareToPoint(sq);
      const glow = p.material.userData.uniforms.uGlow.value;
      const mine = chosen?.from === sq, remote = this.remote?.from === sq ? this.remote : null;
      if (p.glide) this.stepGlide(p, dt, home);
      else if (!this.stars.includes(p)) {
        let x = home.x, y = 0, z = home.z;
        if (mine && chosen) { x = chosen.pos.x; z = chosen.pos.z; y = chosen.selected ? 0.2 + Math.sin(time * 3) * 0.03 : CARRY_HEIGHT; }
        else if (remote) { x = remote.x; z = remote.z; y = CARRY_HEIGHT; }
        if (this.show && this.hidden?.(home.x, home.z)) y = -HEIGHT[p.type] - 0.15;
        const k = damp(mine || remote ? 20 : 11, dt), ox = pos.x, oz = pos.z;
        pos.x += (x - pos.x) * k; pos.z += (z - pos.z) * k; pos.y += (y - pos.y) * damp(y > pos.y ? 14 : 12, dt);
        const lifted = clamp(pos.y / CARRY_HEIGHT, 0, 1);
        p.vel.x += ((pos.x - ox) / Math.max(dt, 1e-3) - p.vel.x) * damp(9, dt);
        p.vel.z += ((pos.z - oz) / Math.max(dt, 1e-3) - p.vel.z) * damp(9, dt);
        // Lean into the motion like something hanging from the fingers.
        p.root.rotation.x = clamp(p.vel.z * 0.05, -0.45, 0.45) * lifted;
        p.root.rotation.z = clamp(-p.vel.x * 0.05, -0.45, 0.45) * lifted;
        if (p.fallen) { p.root.rotation.z = p.lean = (p.lean ?? 0) + (FALLEN - (p.lean ?? 0)) * damp(6, dt); pos.y = Math.max(pos.y, 0.17 * Math.min(1, p.lean / FALLEN)); }
        else p.lean = 0;
      }
      if (pos.y > 0.04 && p.root.visible) shadows.push({ x: pos.x, z: pos.z, size: 0.95 - pos.y * 0.2, opacity: 0.62 - pos.y * 0.2 });
      if (mine) glow.set(this.palette.promotion).multiplyScalar(0.55);
      else if (ui.hover === sq) glow.set(this.palette.cursor).multiplyScalar(0.8);
      else if (movers.has(sq) && !held) glow.set(this.palette.responder).multiplyScalar(0.3 + 0.18 * Math.sin(time * 4));
      else glow.multiplyScalar(Math.exp(-dt * 10));
    }
    this.markers.setShadows([...shadows, ...this.extraShadows]);
    this.markers.show(this.decals(ui), held && !this.show ? held.moves : [], time, dt);
  }
  extraShadows: { x: number; z: number; size: number; opacity: number }[] = [];

  private decals(ui: Interaction): Decal[] {
    const p = this.palette, d: Decal[] = [], { last, checked, responders } = this.status, h = ui.held;
    if (last) d.push({ icon: 'fill', square: last.from, color: p.last, opacity: 0.2 }, { icon: 'fill', square: last.to, color: p.last, opacity: 0.32 });
    if (checked) d.push({ icon: 'check', square: checked, color: p.check, opacity: 0.9, pulse: 6 });
    if (checked && !h) for (const s of responders) d.push({ icon: 'corners', square: s, color: p.responder, opacity: 0.8 });
    if (this.hint) d.push({ icon: 'corners', square: this.hint.from, color: p.promotion, opacity: 1, pulse: 5 }, { icon: 'frame', square: this.hint.to, color: p.promotion, opacity: 1, pulse: 5 });
    if (ui.hover) d.push({ icon: 'corners', square: ui.hover, color: p.cursor, opacity: 0.95 });
    if (this.keyboardCursor) d.push({ icon: 'frame', square: this.keyboardCursor, color: p.cursor, opacity: 1 });
    if (h) {
      d.push({ icon: 'fill', square: h.from, color: p.promotion, opacity: 0.28 });
      if (h.target && h.target !== h.from) d.push(h.legal ? { icon: 'frame', square: h.target, color: p.target, opacity: 1 } : { icon: 'cross', square: h.target, color: p.illegal, opacity: 0.85 });
    }
    return d;
  }

  private stepGlide(p: PieceView, dt: number, home: BoardPoint): void {
    const g = p.glide!;
    g.t = Math.min(1, g.t + dt / g.dur);
    const u = smooth(g.t);
    p.root.position.set(g.from.x + (home.x - g.from.x) * u, g.from.y * (1 - u) + Math.sin(Math.PI * g.t) * g.hop, g.from.z + (home.z - g.from.z) * u);
    p.root.rotation.set(0, 0, 0);
    if (p.root.scale.x < 1) p.root.scale.setScalar(Math.max(p.root.scale.x, u));
    if (g.t < 1) return;
    p.glide = null;
    this.rest(p);
    if (g.sound) this.emit('land', { type: p.type });
    g.then?.();
  }
}
