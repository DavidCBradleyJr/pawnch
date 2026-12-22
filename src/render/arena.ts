import * as THREE from 'three';
import type { Palette } from './palette';

/** Small seeded generator so textures look the same on every load. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Grey stone with veins, multiplied by each square's colour. */
const stone = (seed: number, veins: number) => canvas(256, 256, (c) => {
  const r = seeded(seed);
  c.fillStyle = '#e4e4e4'; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const v = 200 + r() * 55;
    c.fillStyle = `rgba(${v},${v},${v},.22)`;
    c.beginPath(); c.arc(r() * 256, r() * 256, 1 + r() * 9, 0, 7); c.fill();
  }
  for (let i = 0; i < veins; i++) {
    c.strokeStyle = `rgba(${r() < 0.5 ? '110,105,100' : '255,255,255'},${0.12 + r() * 0.25})`;
    c.lineWidth = 0.5 + r() * 1.6;
    let x = r() * 256, y = r() * 256, a = r() * 7;
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 22; k++) { a += (r() - 0.5) * 0.9; x += Math.cos(a) * 11; y += Math.sin(a) * 11; c.lineTo(x, y); }
    c.stroke();
  }
});

const flameTexture = () => canvas(64, 64, (c) => {
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.25, 'rgba(255,170,70,.8)');
  g.addColorStop(0.6, 'rgba(230,70,20,.25)'); g.addColorStop(1, 'rgba(120,20,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
});

/** The board, its frame and the ring of ruins around it. Nothing here affects play. */
export class Arena {
  readonly group = new THREE.Group();
  private squares: THREE.InstancedMesh;
  private flames: THREE.Sprite[] = [];
  private lights: THREE.PointLight[] = [];
  private embers: THREE.Points;
  private banners: THREE.MeshStandardMaterial[] = [];
  private scenery = new THREE.Group();

  constructor(palette: Palette) {
    const squareGeo = new THREE.BoxGeometry(0.992, 0.12, 0.992);
    this.squares = new THREE.InstancedMesh(squareGeo, new THREE.MeshStandardMaterial({ map: stone(7, 9), roughness: 0.42, metalness: 0.08 }), 64);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < 64; i++) {
      q.setFromAxisAngle(up, ((i * 7) % 4) * (Math.PI / 2));
      m.compose(new THREE.Vector3((i % 8) - 3.5, -0.06, 3.5 - Math.floor(i / 8)), q, one);
      this.squares.setMatrixAt(i, m);
    }
    this.squares.receiveShadow = true;
    this.group.add(this.squares, this.frame(), this.scenery);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(26, 64), new THREE.MeshStandardMaterial({ map: this.floorTexture(), roughness: 0.92 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.95; floor.receiveShadow = true;
    this.scenery.add(floor);

    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x2c2b34, roughness: 0.9, map: stone(3, 14) });
    const pillars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.72, 1, 10), pillarMat, 16);
    const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.4, 1.8), pillarMat, 32);
    const r = seeded(11);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
      const broken = i % 5 === 2, h = broken ? 2.2 + r() * 1.6 : 7.5;
      const x = Math.sin(a) * 12.5, z = Math.cos(a) * 12.5;
      q.setFromAxisAngle(up, a);
      pillars.setMatrixAt(i, m.compose(new THREE.Vector3(x, h / 2 - 0.95, z), q, new THREE.Vector3(1, h, 1)));
      caps.setMatrixAt(i * 2, m.compose(new THREE.Vector3(x, -0.8, z), q, one));
      caps.setMatrixAt(i * 2 + 1, m.compose(new THREE.Vector3(x, broken ? -0.8 : h - 0.9, z), q, one));
    }
    const lintel = new THREE.Mesh(new THREE.TorusGeometry(12.5, 0.5, 6, 32, Math.PI * 0.62), pillarMat);
    lintel.rotation.set(Math.PI / 2, 0, 1.2); lintel.position.y = 7;
    this.scenery.add(pillars, caps, lintel);

    const flameTex = flameTexture();
    const bowl = new THREE.LatheGeometry([[0, 0], [0.16, 0], [0.1, 0.1], [0.08, 1.5], [0.18, 1.62], [0.46, 1.92], [0.42, 1.92], [0, 1.75]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
    const iron = new THREE.MeshStandardMaterial({ color: 0x25232a, metalness: 0.7, roughness: 0.5 });
    [[-7.4, -5.2], [7.4, -5.2], [-7.4, 5.2], [7.4, 5.2]].forEach(([x, z], i) => {
      const b = new THREE.Mesh(bowl, iron);
      b.position.set(x, -0.95, z); this.scenery.add(b);
      for (let k = 0; k < 3; k++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        s.position.set(x, 1.05 + k * 0.32, z);
        s.userData = { x, z, k, i };
        this.flames.push(s); this.scenery.add(s);
      }
      if (i < 2) { const l = new THREE.PointLight(0xff8a3c, 26, 13, 1.8); l.position.set(x, 1.9, z); this.lights.push(l); this.scenery.add(l); }
    });

    for (const side of [1, -1]) for (const x of [-4.6, 4.6]) {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
      this.banners.push(mat);
      const g = new THREE.PlaneGeometry(1.5, 4.4, 1, 8);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getY(i) * 1.7) * 0.09);
      g.computeVertexNormals();
      const banner = new THREE.Mesh(g, mat);
      banner.position.set(x, 3.2, side * 11.4); banner.rotation.y = side > 0 ? Math.PI : 0;
      this.scenery.add(banner);
    }

    const n = 160, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([(r() - 0.5) * 22, r() * 8 - 0.5, (r() - 0.5) * 22], i * 3);
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.embers = new THREE.Points(eg, new THREE.PointsMaterial({ map: flameTex, color: 0xffa060, size: 0.075, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scenery.add(this.embers);
    this.setPalette(palette);
  }

  setPalette(p: Palette): void {
    const light = new THREE.Color(p.light), dark = new THREE.Color(p.dark), c = new THREE.Color(), r = seeded(5);
    for (let i = 0; i < 64; i++) {
      c.copy((i + Math.floor(i / 8)) % 2 ? light : dark).multiplyScalar(0.94 + r() * 0.12);
      this.squares.setColorAt(i, c);
    }
    this.squares.instanceColor!.needsUpdate = true;
    this.banners.forEach((b, i) => b.color.set(p.army[i < 2 ? 'w' : 'b'].cloth[0]));
  }

  /** Low quality keeps the board and drops moving scenery lights. */
  setDetail(rich: boolean): void {
    this.embers.visible = rich;
    for (const l of this.lights) l.visible = rich;
  }
  setScenery(on: boolean): void { this.scenery.visible = on; }

  update(t: number, dt: number): void {
    if (!this.scenery.visible) return;
    for (const s of this.flames) {
      const { x, z, k, i } = s.userData as { x: number; z: number; k: number; i: number };
      const w = Math.sin(t * (7 + k * 2.3) + i * 2 + k) * 0.5 + Math.sin(t * 13.7 + i + k * 4) * 0.3;
      s.scale.setScalar((1.25 - k * 0.3) * (1 + w * 0.12));
      s.position.set(x + w * 0.05 * k, 1.05 + k * 0.32, z);
    }
    this.lights.forEach((l, i) => { l.intensity = 24 + Math.sin(t * 9 + i * 3) * 3 + Math.sin(t * 23 + i) * 2; });
    if (!this.embers.visible) return;
    const p = this.embers.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dt * (0.18 + (i % 7) * 0.04);
      if (y > 8) y = -0.5;
      p.setXYZ(i, p.getX(i) + Math.sin(t * 0.6 + i) * dt * 0.12, y, p.getZ(i));
    }
    p.needsUpdate = true;
  }

  private frame(): THREE.Group {
    const g = new THREE.Group();
    const s = new THREE.Shape([[-4.75, -4.75], [4.75, -4.75], [4.75, 4.75], [-4.75, 4.75]].map(([x, y]) => new THREE.Vector2(x, y)));
    s.holes.push(new THREE.Path([[-4.0, -4.0], [-4.0, 4.0], [4.0, 4.0], [4.0, -4.0]].map(([x, y]) => new THREE.Vector2(x, y))));
    const wood = new THREE.MeshStandardMaterial({ color: 0x1c1820, roughness: 0.55, metalness: 0.2 });
    const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.04, bevelSegments: 2 }), wood);
    rim.rotation.x = -Math.PI / 2; rim.position.y = -0.27; rim.receiveShadow = true;
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(6.95, 7.5, 0.6, 4, 1), new THREE.MeshStandardMaterial({ color: 0x2c2932, roughness: 0.85, map: stone(21, 12) }));
    plinth.rotation.y = Math.PI / 4; plinth.position.y = -0.62; plinth.receiveShadow = true;
    const gold = new THREE.MeshStandardMaterial({ color: 0xb98a35, metalness: 0.9, roughness: 0.35 });
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(8.1, 0.03, 0.045), gold);
      const a = (i * Math.PI) / 2;
      bar.position.set(Math.sin(a) * 4.03, 0.025, Math.cos(a) * 4.03); bar.rotation.y = a;
      g.add(bar);
    }
    const labels = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 9.5), new THREE.MeshBasicMaterial({ map: this.labels(), transparent: true, depthWrite: false }));
    labels.rotation.x = -Math.PI / 2; labels.position.y = 0.035;
    g.add(plinth, rim, labels);
    return g;
  }

  private labels(): THREE.CanvasTexture {
    return canvas(1520, 1520, (c) => {
      const u = 1520 / 9.5, mid = 760;
      c.font = `700 ${u * 0.34}px "Archivo Variable", sans-serif`; c.fillStyle = '#c9ab72'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const put = (s: string, x: number, y: number, flip: boolean) => { c.save(); c.translate(mid + x * u, mid + y * u); if (flip) c.rotate(Math.PI); c.fillText(s, 0, 0); c.restore(); };
      for (let i = 0; i < 8; i++) {
        put('abcdefgh'[i], i - 3.5, 4.4, false); put('abcdefgh'[i], i - 3.5, -4.4, true);
        put(String(i + 1), -4.4, 3.5 - i, false); put(String(i + 1), 4.4, 3.5 - i, true);
      }
    });
  }

  private floorTexture(): THREE.CanvasTexture {
    return canvas(1024, 1024, (c) => {
      const r = seeded(2);
      c.fillStyle = '#121017'; c.fillRect(0, 0, 1024, 1024);
      for (let ring = 1; ring < 16; ring++) {
        const n = 8 + ring * 5, r0 = ring * 34;
        for (let i = 0; i < n; i++) {
          const a = ((i + (ring % 2) / 2) / n) * Math.PI * 2, b = a + (Math.PI * 2) / n, v = 26 + r() * 18;
          c.fillStyle = `rgb(${v},${v * 0.95},${v * 1.1})`;
          c.beginPath(); c.arc(512, 512, r0 + 32, a + 0.012, b - 0.012); c.arc(512, 512, r0, b - 0.012, a + 0.012, true); c.fill();
        }
      }
      const g = c.createRadialGradient(512, 512, 120, 512, 512, 512);
      g.addColorStop(0, 'rgba(10,8,14,0)'); g.addColorStop(1, 'rgba(10,8,14,.95)');
      c.fillStyle = g; c.fillRect(0, 0, 1024, 1024);
    });
  }
}
