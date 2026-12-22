import * as THREE from 'three';
import type { LegalMove, MoveKind, Square } from '../core/game';
import { squareToPoint } from '../core/board-math';
import type { Palette } from './palette';

type Icon = MoveKind | 'capturePromotion' | 'fill' | 'frame' | 'cross' | 'check' | 'shadow' | 'corners';

function draw(icon: Icon): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = el.height = 128;
  const c = el.getContext('2d')!;
  c.translate(64, 64);
  c.strokeStyle = c.fillStyle = '#fff';
  c.lineCap = c.lineJoin = 'round';
  const disc = (r: number) => { c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); };
  const ring = (r: number, w: number) => { c.lineWidth = w; c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); };
  const line = (w: number, ...p: number[]) => { c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };
  switch (icon) {
    case 'quiet': disc(17); break;
    case 'capture': ring(52, 9); break;
    // Two towers with a swap bar: king and rook trade places.
    case 'castle': ring(40, 5); line(9, -15, 16, -15, -16); line(9, 15, 16, 15, -16); line(5, -22, 18, 22, 18); line(5, -22, -18, -8, -18); line(5, 8, -18, 22, -18); break;
    // A broken ring with an arrow past it: the captured pawn stands elsewhere.
    case 'enpassant': c.lineWidth = 9; c.setLineDash([26, 15]); c.beginPath(); c.arc(0, 0, 50, 0, 7); c.stroke(); c.setLineDash([]); line(9, 0, 22, 0, -20); line(9, -16, -5, 0, -22, 16, -5); break;
    // Rising chevrons: the pawn goes up in rank.
    case 'promotion': line(10, -24, 4, 0, -20, 24, 4); line(10, -24, 28, 0, 4, 24, 28); break;
    case 'capturePromotion': ring(52, 9); line(9, -20, 3, 0, -17, 20, 3); line(9, -20, 23, 0, 3, 20, 23); break;
    case 'fill': c.fillRect(-64, -64, 128, 128); break;
    case 'frame': c.lineWidth = 9; c.strokeRect(-57, -57, 114, 114); break;
    case 'corners': for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); line(9, -56, -28, -56, -56, -28, -56); } break;
    case 'cross': c.lineWidth = 7; c.strokeRect(-57, -57, 114, 114); line(11, -24, -24, 24, 24); line(11, 24, -24, -24, 24); break;
    case 'check': { const g = c.createRadialGradient(0, 0, 18, 0, 0, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.55, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,.12)'); c.fillStyle = g; c.fillRect(-64, -64, 128, 128); break; }
    case 'shadow': { const g = c.createRadialGradient(0, 0, 6, 0, 0, 62); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.5, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(-64, -64, 128, 128); break; }
  }
  const t = new THREE.CanvasTexture(el);
  t.anisotropy = 4;
  return t;
}

interface Decal { icon: Icon; square: Square; color: string; opacity: number; size?: number; y?: number; pulse?: number }

/** Flat signs on the squares: moves, last move, check, target. Shape always differs, not only colour. */
export class Markers {
  readonly group = new THREE.Group();
  private pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private textures = new Map<Icon, THREE.Texture>();
  private plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private shadows: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private moves: LegalMove[] = [];
  private appear = 1;

  constructor(public palette: Palette) {}

  private tex(i: Icon): THREE.Texture {
    let t = this.textures.get(i);
    if (!t) this.textures.set(i, (t = draw(i)));
    return t;
  }

  private mesh(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
    const m = new THREE.Mesh(this.plane, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    this.group.add(m);
    return m;
  }

  /** Redraws every decal. Called once per frame with the full wanted state. */
  show(decals: Decal[], moves: LegalMove[], time: number, dt: number): void {
    if (moves.length !== this.moves.length || moves[0]?.from !== this.moves[0]?.from) this.appear = 0;
    this.moves = moves;
    this.appear = Math.min(1, this.appear + dt * 7);
    const p = this.palette;
    const all: Decal[] = [...decals, ...moves.map((m): Decal => {
      const icon: Icon = m.promotion && m.capture ? 'capturePromotion' : m.kind;
      const color = m.promotion ? p.promotion : p[m.kind === 'promotion' ? 'promotion' : m.kind];
      const big = icon !== 'quiet';
      return { icon, square: m.to, color, opacity: 0.95, size: (big ? 0.94 : 0.9) * (0.6 + 0.4 * this.appear), y: 0.016 };
    })];
    all.forEach((d, i) => {
      const m = (this.pool[i] ??= this.mesh());
      const { x, z } = squareToPoint(d.square);
      const map = this.tex(d.icon);
      if (m.material.map !== map) { m.material.map = map; m.material.needsUpdate = true; }
      m.material.color.set(d.color);
      m.material.opacity = d.opacity * (d.pulse ? 0.7 + 0.3 * Math.sin(time * d.pulse) : 1);
      m.position.set(x, (d.y ?? 0.008) + i * 0.0002, z);
      m.scale.setScalar(d.size ?? 0.98);
      m.renderOrder = i;
      m.visible = true;
    });
    for (let i = all.length; i < this.pool.length; i++) this.pool[i].visible = false;
  }

  /** Soft contact shadows straight below lifted pieces and hands. */
  setShadows(list: { x: number; z: number; size: number; opacity: number }[]): void {
    list.forEach((s, i) => {
      const m = (this.shadows[i] ??= this.mesh());
      if (!m.material.map) { m.material.map = this.tex('shadow'); m.material.color.set(0x000000); m.renderOrder = 60; }
      m.position.set(s.x, 0.03, s.z); m.scale.setScalar(s.size); m.material.opacity = s.opacity; m.visible = true;
    });
    for (let i = list.length; i < this.shadows.length; i++) this.shadows[i].visible = false;
  }
}
export type { Decal };
