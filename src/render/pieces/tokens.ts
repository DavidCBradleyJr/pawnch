import * as THREE from 'three';
import type { Color, PieceSymbol } from '../../core/game';
import type { Palette } from '../palette';

type Ctx = CanvasRenderingContext2D;
const poly = (c: Ctx, pts: number[][]) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
const base = (c: Ctx, w = 27) => { c.beginPath(); c.roundRect(50 - w, 78, w * 2, 11, 3); };

/** Flat symbols on a 100 by 100 grid, for the top-down view and the captured list. */
const GLYPH: Record<PieceSymbol, ((c: Ctx) => void)[]> = {
  p: [(c) => { c.beginPath(); c.moveTo(43, 44); c.lineTo(57, 44); c.quadraticCurveTo(58, 64, 70, 78); c.lineTo(30, 78); c.quadraticCurveTo(42, 64, 43, 44); c.closePath(); }, (c) => { c.beginPath(); c.arc(50, 33, 14, 0, 7); }, (c) => base(c, 23)],
  r: [(c) => poly(c, [[34, 42], [66, 42], [69, 78], [31, 78]]), (c) => poly(c, [[26, 18], [37, 18], [37, 26], [44.5, 26], [44.5, 18], [55.5, 18], [55.5, 26], [63, 26], [63, 18], [74, 18], [74, 35], [67, 43], [33, 43], [26, 35]]), (c) => base(c)],
  n: [(c) => { c.beginPath(); c.moveTo(31, 78); c.bezierCurveTo(24, 50, 32, 28, 48, 21); c.lineTo(51, 11); c.lineTo(59, 21); c.bezierCurveTo(70, 26, 78, 40, 81, 49); c.quadraticCurveTo(80, 60, 70, 58); c.quadraticCurveTo(61, 50, 53, 51); c.bezierCurveTo(60, 58, 69, 66, 69, 78); c.closePath(); }, (c) => base(c)],
  b: [(c) => { c.beginPath(); c.moveTo(43, 60); c.lineTo(57, 60); c.lineTo(66, 78); c.lineTo(34, 78); c.closePath(); }, (c) => { c.beginPath(); c.moveTo(50, 17); c.bezierCurveTo(72, 34, 72, 50, 60, 62); c.lineTo(40, 62); c.bezierCurveTo(28, 50, 28, 34, 50, 17); c.closePath(); }, (c) => { c.beginPath(); c.arc(50, 14, 5, 0, 7); }, (c) => base(c)],
  q: [(c) => poly(c, [[34, 78], [22, 31], [36, 50], [39, 24], [50, 47], [61, 24], [64, 50], [78, 31], [66, 78]]), ...[[21, 28], [38.5, 20], [50, 41], [61.5, 20], [79, 28]].map(([x, y], i) => (c: Ctx) => { c.beginPath(); c.arc(x, i === 2 ? 17 : y, i === 2 ? 0.01 : 5.5, 0, 7); }), (c) => base(c)],
  k: [(c) => { c.beginPath(); c.moveTo(35, 78); c.bezierCurveTo(12, 56, 26, 36, 50, 48); c.bezierCurveTo(74, 36, 88, 56, 65, 78); c.closePath(); }, (c) => poly(c, [[46, 44], [46, 29], [37, 29], [37, 21], [46, 21], [46, 12], [54, 12], [54, 21], [63, 21], [63, 29], [54, 29], [54, 44]]), (c) => base(c)],
};

export function drawToken(c: Ctx, type: PieceSymbol, fill: string, stroke: string): void {
  c.lineJoin = 'round'; c.strokeStyle = stroke; c.fillStyle = fill; c.lineWidth = 9;
  for (const part of GLYPH[type]) { part(c); c.stroke(); }
  for (const part of GLYPH[type]) { part(c); c.fill(); }
}

export const tokenColors = (color: Color): [string, string] => (color === 'w' ? ['#fbf5e6', '#1b1720'] : ['#1d1b24', '#f0e6d2']);

/** Inline image for the UI. */
const urls = new Map<string, string>();
export function tokenUrl(type: PieceSymbol, color: Color): string {
  const key = type + color;
  let url = urls.get(key);
  if (!url) {
    const el = document.createElement('canvas');
    el.width = el.height = 100;
    drawToken(el.getContext('2d')!, type, ...tokenColors(color));
    urls.set(key, (url = el.toDataURL()));
  }
  return url;
}

const textures = new Map<string, THREE.CanvasTexture>();
const plane = new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2);

export function tokenMesh(type: PieceSymbol, color: Color, palette: Palette): THREE.Mesh {
  const rim = `#${palette.army[color].rim.toString(16).padStart(6, '0')}`, key = type + color + rim;
  let t = textures.get(key);
  if (!t) {
    const el = document.createElement('canvas');
    el.width = el.height = 256;
    const c = el.getContext('2d')!;
    c.scale(2.56, 2.56);
    drawToken(c, type, ...tokenColors(color));
    t = new THREE.CanvasTexture(el);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    textures.set(key, t);
  }
  const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, depthWrite: false }));
  m.position.y = 0.06;
  m.renderOrder = 100;
  return m;
}
