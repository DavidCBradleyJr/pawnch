import * as THREE from 'three';
import type { PieceSymbol } from '../../core/game';
import type { ShapeBuilder } from './shape';

/**
 * Procedural warriors. Every piece faces +z, stands on y = 0 and fits one square.
 * Joints are listed parent first; `rot` is the resting pose.
 */
export interface JointDef {
  name: string;
  parent?: string;
  pos: [number, number, number];
  rot?: [number, number, number];
  build?: (b: ShapeBuilder) => void;
}

const HALF = Math.PI / 2;

const pedestal = (b: ShapeBuilder, r = 0.35) => b
  .lathe([[0, 0], [r, 0], [r * 1.03, 0.025], [r * 1.0, 0.065], [r * 0.86, 0.085], [r * 0.83, 0.12], [r * 0.7, 0.145], [0, 0.15]], 'body', 36)
  .ring(r * 0.9, 0.016, 'trim', { p: [0, 0.085, 0] }, 36);

/** Upper arm hanging from the shoulder, with a round pauldron. */
const upperArm = (len: number, r: number, pad: number) => (b: ShapeBuilder) => b
  .ball(pad, 'trim', { s: [1, 0.8, 1] }, 14, 9)
  .capsule(r, len * 0.7, 'body', { p: [0, -len / 2, 0] });
const foreArm = (len: number, r: number) => (b: ShapeBuilder) => b
  .capsule(r, len * 0.6, 'steel', { p: [0, -len / 2, 0] })
  .ball(r * 1.35, 'dark', { p: [0, -len, 0] }, 10, 8);

const pawn: JointDef[] = [
  { name: 'base', pos: [0, 0, 0], build: (b) => pedestal(b, 0.29) },
  {
    name: 'body', parent: 'base', pos: [0, 0.14, 0], build: (b) => b
      .lathe([[0.21, 0], [0.17, 0.06], [0.135, 0.15], [0.13, 0.2], [0, 0.2]], 'body')
      .lathe([[0.2, 0.0], [0.185, 0.05], [0.15, 0.13]], 'cloth', 8, { s: [1.06, 1, 1.06] })
      .ring(0.14, 0.018, 'trim', { p: [0, 0.17, 0] }),
  },
  {
    name: 'torso', parent: 'body', pos: [0, 0.18, 0], build: (b) => b
      .lathe([[0, 0], [0.125, 0], [0.15, 0.07], [0.15, 0.13], [0.1, 0.18], [0, 0.19]], 'body')
      .lathe([[0.19, 0.175], [0.17, 0.2], [0.09, 0.215], [0, 0.215]], 'trim'),
  },
  {
    name: 'head', parent: 'torso', pos: [0, 0.3, 0], build: (b) => b
      .ball(0.145, 'body', {}, 24, 18)
      .ring(0.147, 0.014, 'trim', { p: [0, 0.01, 0] })
      .box(0.17, 0.03, 0.05, 'dark', { p: [0, -0.015, 0.122] })
      .box(0.035, 0.018, 0.02, 'glow', { p: [-0.045, -0.015, 0.143] })
      .box(0.035, 0.018, 0.02, 'glow', { p: [0.045, -0.015, 0.143] })
      .ball(0.03, 'trim', { p: [0, 0.155, 0] }, 10, 8),
  },
  { name: 'armR', parent: 'torso', pos: [-0.17, 0.14, 0], rot: [-0.35, 0, -0.12], build: upperArm(0.13, 0.038, 0.062) },
  { name: 'foreR', parent: 'armR', pos: [0, -0.13, 0], rot: [-1.05, 0, 0], build: foreArm(0.12, 0.034) },
  {
    name: 'weapon', parent: 'foreR', pos: [0, -0.12, 0], rot: [1.4, 0, 0.12], build: (b) => b
      .cyl(0.014, 0.014, 0.86, 'dark', { p: [0, 0.12, 0] }, 8)
      .add(new THREE.ConeGeometry(0.042, 0.15, 4), 'steel', { p: [0, 0.62, 0], s: [1, 1, 0.45] })
      .cyl(0.024, 0.024, 0.03, 'trim', { p: [0, 0.535, 0] }, 8),
  },
  { name: 'armL', parent: 'torso', pos: [0.17, 0.14, 0], rot: [-0.45, 0, 0.12], build: upperArm(0.13, 0.038, 0.062) },
  { name: 'foreL', parent: 'armL', pos: [0, -0.13, 0], rot: [-1.0, 0, -0.3], build: foreArm(0.12, 0.034) },
  {
    name: 'offhand', parent: 'foreL', pos: [0, -0.1, 0.03], rot: [1.45, 0, 0], build: (b) => b
      .lathe([[0, 0.035], [0.05, 0.03], [0.12, 0.008], [0.125, -0.008], [0, -0.008]], 'cloth', 24, { r: [HALF, 0, 0] })
      .ring(0.122, 0.012, 'trim', { r: [0, 0, 0] }, 24)
      .ball(0.03, 'steel', { p: [0, 0, 0.035] }, 10, 8),
  },
];

const horseHead = () => {
  // Side view of the neck and head: x is forward, y is up, origin at the root of the neck.
  const s = new THREE.Shape();
  s.moveTo(-0.17, -0.02);
  s.bezierCurveTo(-0.21, 0.16, -0.17, 0.33, -0.05, 0.43);
  s.lineTo(-0.015, 0.505);
  s.lineTo(0.03, 0.435);
  s.bezierCurveTo(0.1, 0.42, 0.15, 0.36, 0.2, 0.29);
  s.bezierCurveTo(0.255, 0.23, 0.275, 0.19, 0.255, 0.155);
  s.bezierCurveTo(0.235, 0.12, 0.19, 0.12, 0.165, 0.155);
  s.bezierCurveTo(0.12, 0.2, 0.08, 0.205, 0.045, 0.19);
  s.bezierCurveTo(0.07, 0.12, 0.12, 0.05, 0.15, -0.02);
  s.closePath();
  return s;
};

const foreleg = (b: ShapeBuilder) => b
  .capsule(0.048, 0.1, 'body', { p: [0, -0.07, 0.02], r: [-0.3, 0, 0] })
  .capsule(0.034, 0.1, 'body', { p: [0, -0.17, 0.0], r: [0.7, 0, 0] })
  .cyl(0.034, 0.045, 0.05, 'dark', { p: [0, -0.225, -0.05], r: [0.7, 0, 0] }, 10);

const knight: JointDef[] = [
  { name: 'base', pos: [0, 0, 0], build: (b) => pedestal(b, 0.35) },
  {
    name: 'body', parent: 'base', pos: [0, 0.14, 0], build: (b) => b
      .lathe([[0.24, 0], [0.2, 0.06], [0.17, 0.1], [0, 0.11]], 'body')
      .ball(0.21, 'body', { p: [0, 0.26, -0.03], s: [0.78, 0.92, 1.12], r: [-0.35, 0, 0] }, 20, 14)
      .ball(0.215, 'cloth', { p: [0, 0.245, -0.075], s: [0.8, 0.9, 0.9] }, 18, 12)
      .add(new THREE.TorusGeometry(0.165, 0.016, 8, 24), 'trim', { p: [0, 0.27, 0.075], r: [0.15, 0, 0], s: [1, 1.12, 1] })
      .capsule(0.03, 0.16, 'dark', { p: [0, 0.2, -0.27], r: [0.35, 0, 0] }),
  },
  {
    name: 'neck', parent: 'body', pos: [0, 0.36, 0.05], build: (b) => {
      b.profile(horseHead(), 0.1, 0.05, 'body');
      for (let i = 0; i < 6; i++) b.box(0.035, 0.085, 0.05, 'cloth', { p: [0, 0.07 + i * 0.066, -0.215 + i * i * 0.0052], r: [0.12 + i * 0.1, 0, 0] });
      b.ball(0.022, 'glow', { p: [-0.098, 0.325, 0.085] }, 8, 6).ball(0.022, 'glow', { p: [0.098, 0.325, 0.085] }, 8, 6)
        .add(new THREE.ConeGeometry(0.032, 0.09, 6), 'body', { p: [-0.045, 0.5, -0.02], r: [-0.2, 0, 0.12] })
        .add(new THREE.ConeGeometry(0.032, 0.09, 6), 'body', { p: [0.045, 0.5, -0.02], r: [-0.2, 0, -0.12] })
        .box(0.212, 0.026, 0.026, 'trim', { p: [0, 0.235, 0.185], r: [0.7, 0, 0] })
        .box(0.216, 0.022, 0.2, 'trim', { p: [0, 0.33, 0.045], r: [0.62, 0, 0] })
        .box(0.1, 0.02, 0.17, 'steel', { p: [0, 0.425, 0.13], r: [0.72, 0, 0] });
    },
  },
  { name: 'legL', parent: 'body', pos: [0.09, 0.26, 0.17], rot: [-0.95, 0, 0], build: foreleg },
  { name: 'legR', parent: 'body', pos: [-0.09, 0.26, 0.17], rot: [-0.55, 0, 0], build: foreleg },
  {
    name: 'torso', parent: 'body', pos: [0, 0.42, -0.13], build: (b) => b
      .lathe([[0, 0], [0.09, 0], [0.105, 0.09], [0.1, 0.15], [0.05, 0.19], [0, 0.19]], 'steel', 18)
      .capsule(0.035, 0.12, 'steel', { p: [-0.13, -0.06, 0.05], r: [-0.5, 0, -0.35] })
      .capsule(0.035, 0.12, 'steel', { p: [0.13, -0.06, 0.05], r: [-0.5, 0, 0.35] }),
  },
  {
    name: 'head', parent: 'torso', pos: [0, 0.25, 0], build: (b) => b
      .ball(0.078, 'steel', {}, 16, 12)
      .box(0.1, 0.018, 0.03, 'dark', { p: [0, 0, 0.066] })
      .capsule(0.024, 0.09, 'cloth', { p: [0, 0.085, -0.045], r: [0.9, 0, 0] }),
  },
  { name: 'armR', parent: 'torso', pos: [-0.12, 0.14, 0], rot: [-0.2, 0, -0.3], build: upperArm(0.11, 0.03, 0.048) },
  { name: 'foreR', parent: 'armR', pos: [0, -0.11, 0], rot: [-1.1, 0, 0], build: foreArm(0.09, 0.028) },
  {
    name: 'weapon', parent: 'foreR', pos: [0, -0.09, 0], rot: [1.75, 0, -0.1], build: (b) => b
      .cyl(0.008, 0.022, 0.72, 'trim', { p: [0, 0.24, 0] }, 8)
      .add(new THREE.ConeGeometry(0.02, 0.09, 8), 'steel', { p: [0, 0.64, 0] })
      .add(new THREE.ConeGeometry(0.055, 0.08, 12, 1, true), 'steel', { p: [0, 0.02, 0], r: [Math.PI, 0, 0] })
      .box(0.004, 0.09, 0.13, 'cloth', { p: [0, 0.5, -0.075] }),
  },
  { name: 'armL', parent: 'torso', pos: [0.12, 0.14, 0], rot: [-0.7, 0, 0.2], build: upperArm(0.11, 0.03, 0.048) },
  { name: 'foreL', parent: 'armL', pos: [0, -0.11, 0], rot: [-0.7, 0, -0.3], build: foreArm(0.09, 0.028) },
];

const mitre = (): [number, number][] => [[0, -0.02], [0.1, -0.02], [0.135, 0.04], [0.14, 0.1], [0.118, 0.18], [0.075, 0.26], [0.03, 0.315], [0, 0.33]];

const bishop: JointDef[] = [
  { name: 'base', pos: [0, 0, 0], build: (b) => pedestal(b, 0.33) },
  {
    name: 'body', parent: 'base', pos: [0, 0.14, 0], build: (b) => b
      .lathe([[0.235, 0], [0.19, 0.08], [0.15, 0.2], [0.125, 0.36], [0.13, 0.4], [0, 0.4]], 'body')
      .box(0.1, 0.34, 0.02, 'cloth', { p: [0, 0.2, 0.158], r: [-0.21, 0, 0] })
      .box(0.045, 0.045, 0.015, 'trim', { p: [0, 0.13, 0.19], r: [-0.21, 0, HALF / 2] })
      .ring(0.137, 0.018, 'trim', { p: [0, 0.38, 0] }),
  },
  {
    name: 'torso', parent: 'body', pos: [0, 0.38, 0], build: (b) => b
      .lathe([[0, 0], [0.12, 0], [0.155, 0.1], [0.15, 0.16], [0.08, 0.21], [0, 0.21]], 'body')
      .lathe([[0.21, 0.15], [0.19, 0.185], [0.1, 0.225], [0.085, 0.25], [0, 0.25]], 'cloth')
      .ring(0.205, 0.012, 'trim', { p: [0, 0.152, 0] }),
  },
  {
    name: 'head', parent: 'torso', pos: [0, 0.27, 0], build: (b) => b
      .lathe(mitre(), 'body', 26)
      .ring(0.137, 0.016, 'trim', { p: [0, 0.035, 0] })
      .box(0.02, 0.2, 0.32, 'dark', { p: [0.065, 0.225, 0], r: [0, 0, -0.62] })
      .ball(0.034, 'trim', { p: [0, 0.345, 0] }, 12, 8)
      .ball(0.018, 'glow', { p: [-0.045, 0.085, 0.128] }, 8, 6)
      .ball(0.018, 'glow', { p: [0.045, 0.085, 0.128] }, 8, 6),
  },
  {
    name: 'armR', parent: 'torso', pos: [-0.16, 0.14, 0], rot: [-0.5, 0, -0.22], build: (b) => b
      .ball(0.06, 'cloth', {}, 12, 8).cyl(0.045, 0.07, 0.17, 'body', { p: [0, -0.085, 0] }, 12),
  },
  { name: 'foreR', parent: 'armR', pos: [0, -0.16, 0], rot: [-0.95, 0, 0], build: foreArm(0.13, 0.032) },
  {
    name: 'weapon', parent: 'foreR', pos: [0, -0.13, 0], rot: [1.45, 0, 0.22], build: (b) => b
      .cyl(0.015, 0.015, 1.0, 'dark', { p: [0, 0.0, 0] }, 8)
      .add(new THREE.TorusGeometry(0.075, 0.014, 8, 20, Math.PI * 1.5), 'trim', { p: [0, 0.575, 0], r: [0, 0, -HALF / 2] })
      .add(new THREE.OctahedronGeometry(0.048), 'glow', { p: [0, 0.575, 0], s: [1, 1.35, 1] }),
  },
  {
    name: 'armL', parent: 'torso', pos: [0.16, 0.14, 0], rot: [-0.6, 0, 0.2], build: (b) => b
      .ball(0.06, 'cloth', {}, 12, 8).cyl(0.045, 0.07, 0.17, 'body', { p: [0, -0.085, 0] }, 12),
  },
  { name: 'foreL', parent: 'armL', pos: [0, -0.16, 0], rot: [-1.2, 0, -0.35], build: foreArm(0.13, 0.032) },
];

const fist = (b: ShapeBuilder) => {
  b.cyl(0.075, 0.095, 0.16, 'body', { p: [0, -0.08, 0] }, 8).ring(0.092, 0.014, 'trim', { p: [0, -0.12, 0] }, 16)
    .box(0.17, 0.15, 0.17, 'body', { p: [0, -0.225, 0] });
  for (let i = 0; i < 3; i++) b.box(0.045, 0.06, 0.03, 'dark', { p: [-0.054 + i * 0.054, -0.225, 0.093] });
};

const rook: JointDef[] = [
  { name: 'base', pos: [0, 0, 0], build: (b) => pedestal(b, 0.37) },
  {
    name: 'body', parent: 'base', pos: [0, 0.14, 0], build: (b) => b
      .lathe([[0.29, 0], [0.25, 0.06], [0.235, 0.12], [0, 0.12]], 'body', 12),
  },
  {
    name: 'torso', parent: 'body', pos: [0, 0.11, 0], build: (b) => {
      b.lathe([[0, 0], [0.225, 0], [0.205, 0.2], [0.215, 0.42], [0, 0.42]], 'body', 12);
      for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
        const a = (i + (row % 2) / 2) * (Math.PI / 3);
        b.box(0.1, 0.05, 0.02, 'dark', { p: [Math.sin(a) * 0.206, 0.07 + row * 0.115, Math.cos(a) * 0.206], r: [0, a, 0] });
      }
      b.box(0.12, 0.17, 0.03, 'cloth', { p: [0, 0.12, 0.215] }).add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16, 1, false, 0, Math.PI), 'cloth', { p: [0, 0.205, 0.215], r: [-HALF, HALF, 0] });
    },
  },
  {
    name: 'head', parent: 'torso', pos: [0, 0.42, 0], build: (b) => {
      b.lathe([[0.2, 0], [0.275, 0.05], [0.28, 0.16], [0.215, 0.16], [0.21, 0.1], [0, 0.1]], 'body', 24).ring(0.277, 0.017, 'trim', { p: [0, 0.055, 0] }, 24);
      for (let i = 0; i < 6; i++) {
        const a = (i + 0.5) * (Math.PI / 3);
        b.box(0.15, 0.11, 0.075, 'body', { p: [Math.sin(a) * 0.245, 0.205, Math.cos(a) * 0.245], r: [0, a, 0] });
      }
      b.box(0.07, 0.032, 0.03, 'glow', { p: [-0.075, 0.108, 0.262], r: [0, -0.27, 0.2] }).box(0.07, 0.032, 0.03, 'glow', { p: [0.075, 0.108, 0.262], r: [0, 0.27, -0.2] });
    },
  },
  {
    name: 'armR', parent: 'torso', pos: [-0.265, 0.33, 0], rot: [-0.12, 0, -0.16], build: (b) => b
      .add(new THREE.DodecahedronGeometry(0.1), 'body').cyl(0.06, 0.07, 0.16, 'dark', { p: [0, -0.12, 0] }, 8),
  },
  { name: 'foreR', parent: 'armR', pos: [0, -0.17, 0], rot: [-0.45, 0, 0.12], build: fist },
  {
    name: 'armL', parent: 'torso', pos: [0.265, 0.33, 0], rot: [-0.12, 0, 0.16], build: (b) => b
      .add(new THREE.DodecahedronGeometry(0.1), 'body').cyl(0.06, 0.07, 0.16, 'dark', { p: [0, -0.12, 0] }, 8),
  },
  { name: 'foreL', parent: 'armL', pos: [0, -0.17, 0], rot: [-0.45, 0, -0.12], build: fist },
];

const sabre = (b: ShapeBuilder) => {
  const s = new THREE.Shape();
  s.moveTo(-0.018, 0); s.quadraticCurveTo(-0.03, 0.28, 0.06, 0.5); s.quadraticCurveTo(0.045, 0.24, 0.022, 0); s.closePath();
  b.profile(s, 0.006, 0.004, 'steel', { p: [0, 0.05, 0] })
    .cyl(0.013, 0.013, 0.1, 'dark', {}, 8).box(0.025, 0.02, 0.1, 'trim', { p: [0, 0.05, 0] });
};

const queen: JointDef[] = [
  { name: 'base', pos: [0, 0, 0], build: (b) => pedestal(b, 0.36) },
  {
    name: 'body', parent: 'base', pos: [0, 0.14, 0], build: (b) => {
      b.lathe([[0.265, 0], [0.225, 0.07], [0.165, 0.22], [0.105, 0.42], [0.09, 0.47], [0, 0.47]], 'body');
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.62 + Math.PI;
        b.box(0.1, 0.4, 0.014, 'cloth', { p: [Math.sin(a) * 0.185, 0.21, Math.cos(a) * 0.185], r: [0, a, 0], s: [1, 1, 1] });
      }
      b.ring(0.103, 0.017, 'trim', { p: [0, 0.445, 0] }).box(0.055, 0.3, 0.012, 'trim', { p: [0, 0.2, 0.185], r: [-0.33, 0, 0] });
    },
  },
  {
    name: 'torso', parent: 'body', pos: [0, 0.46, 0], build: (b) => b
      .lathe([[0, 0], [0.085, 0], [0.12, 0.09], [0.125, 0.14], [0.06, 0.2], [0.045, 0.25], [0, 0.25]], 'body', 22)
      .lathe([[0.155, 0.145], [0.13, 0.175], [0.055, 0.205]], 'trim', 22)
      .ball(0.024, 'glow', { p: [0, 0.13, 0.12] }, 8, 6),
  },
  {
    name: 'head', parent: 'torso', pos: [0, 0.31, 0], build: (b) => {
      b.ball(0.095, 'body', { s: [0.92, 1.05, 0.95] }, 20, 14)
        .ball(0.1, 'cloth', { p: [0, 0.0, -0.025], s: [1, 1.05, 0.92] }, 16, 12)
        .ball(0.014, 'glow', { p: [-0.034, 0.005, 0.088] }, 8, 6).ball(0.014, 'glow', { p: [0.034, 0.005, 0.088] }, 8, 6)
        .lathe([[0.09, 0.04], [0.1, 0.06], [0.165, 0.15], [0.15, 0.155], [0.085, 0.09]], 'trim', 24)
        .ball(0.06, 'body', { p: [0, 0.12, 0] }, 14, 10);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        b.add(new THREE.ConeGeometry(0.028, 0.095, 6), 'trim', { p: [Math.sin(a) * 0.155, 0.19, Math.cos(a) * 0.155], r: [Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3] })
          .ball(0.02, 'glow', { p: [Math.sin(a) * 0.17, 0.243, Math.cos(a) * 0.17] }, 8, 6);
      }
      b.ball(0.034, 'trim', { p: [0, 0.195, 0] }, 12, 8);
    },
  },
  { name: 'armR', parent: 'torso', pos: [-0.14, 0.13, 0], rot: [0.1, 0, -0.38], build: upperArm(0.15, 0.028, 0.05) },
  { name: 'foreR', parent: 'armR', pos: [0, -0.15, 0], rot: [-0.75, 0, 0.2], build: foreArm(0.14, 0.025) },
  { name: 'weapon', parent: 'foreR', pos: [0, -0.14, 0], rot: [2.2, 0, -0.35], build: sabre },
  { name: 'armL', parent: 'torso', pos: [0.14, 0.13, 0], rot: [0.1, 0, 0.38], build: upperArm(0.15, 0.028, 0.05) },
  { name: 'foreL', parent: 'armL', pos: [0, -0.15, 0], rot: [-0.75, 0, -0.2], build: foreArm(0.14, 0.025) },
  { name: 'offhand', parent: 'foreL', pos: [0, -0.14, 0], rot: [2.2, 0, 0.35], build: sabre },
];

const king: JointDef[] = [
  { name: 'base', pos: [0, 0, 0], build: (b) => pedestal(b, 0.38) },
  {
    name: 'body', parent: 'base', pos: [0, 0.14, 0], build: (b) => b
      .lathe([[0.28, 0], [0.24, 0.08], [0.2, 0.24], [0.165, 0.42], [0.17, 0.47], [0, 0.47]], 'body')
      .box(0.14, 0.4, 0.02, 'cloth', { p: [0, 0.22, 0.207], r: [-0.23, 0, 0] })
      .ring(0.18, 0.022, 'trim', { p: [0, 0.44, 0] }).ball(0.035, 'trim', { p: [0, 0.44, 0.18] }, 10, 8),
  },
  {
    name: 'torso', parent: 'body', pos: [0, 0.46, 0], build: (b) => b
      .lathe([[0, 0], [0.16, 0], [0.205, 0.11], [0.2, 0.19], [0.1, 0.25], [0, 0.26]], 'body', 26)
      .lathe([[0.24, 0.16], [0.225, 0.2], [0.12, 0.25], [0.1, 0.28], [0, 0.28]], 'trim', 26)
      .box(0.09, 0.09, 0.02, 'trim', { p: [0, 0.09, 0.195], r: [0, 0, HALF / 2] }),
  },
  {
    // The cape hangs from the shoulders so it can lag behind during fights.
    name: 'cape', parent: 'torso', pos: [0, 0.2, -0.1], rot: [0.12, 0, 0], build: (b) => b
      .add(new THREE.CylinderGeometry(0.2, 0.33, 0.68, 20, 1, true, Math.PI * 0.56, Math.PI * 0.88), 'cloth', { p: [0, -0.33, 0.1] })
      .add(new THREE.CylinderGeometry(0.193, 0.323, 0.68, 20, 1, true, Math.PI * 0.56, Math.PI * 0.88), 'dark', { p: [0, -0.33, 0.1], s: [-1, 1, 1], r: [0, 0, 0] }),
  },
  {
    name: 'head', parent: 'torso', pos: [0, 0.36, 0], build: (b) => {
      b.ball(0.115, 'body', { s: [1, 1.05, 1] }, 20, 14)
        .add(new THREE.ConeGeometry(0.09, 0.17, 10), 'steel', { p: [0, -0.095, 0.06], r: [Math.PI - 0.25, 0, 0], s: [1, 1, 0.6] })
        .ball(0.017, 'glow', { p: [-0.042, 0.012, 0.106] }, 8, 6).ball(0.017, 'glow', { p: [0.042, 0.012, 0.106] }, 8, 6)
        .lathe([[0.112, 0.045], [0.125, 0.05], [0.155, 0.17], [0.143, 0.17], [0.11, 0.07]], 'trim', 24)
        .lathe([[0.14, 0.15], [0.12, 0.2], [0.05, 0.235], [0, 0.24]], 'cloth', 20);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.ball(0.022, 'glow', { p: [Math.sin(a) * 0.148, 0.115, Math.cos(a) * 0.148] }, 8, 6); }
      b.box(0.042, 0.19, 0.042, 'trim', { p: [0, 0.32, 0] }).box(0.13, 0.042, 0.042, 'trim', { p: [0, 0.335, 0] });
    },
  },
  { name: 'armR', parent: 'torso', pos: [-0.24, 0.15, 0], rot: [-0.55, 0, -0.1], build: upperArm(0.17, 0.05, 0.085) },
  { name: 'foreR', parent: 'armR', pos: [0, -0.17, 0], rot: [-0.8, 0, 0.62], build: foreArm(0.15, 0.045) },
  {
    // Point down, both hands on the hilt: the resting pose.
    name: 'weapon', parent: 'foreR', pos: [0, -0.15, 0], rot: [1.35, 0, -0.52], build: (b) => b
      .cyl(0.018, 0.018, 0.2, 'dark', { p: [0, 0.03, 0] }, 8).ball(0.032, 'trim', { p: [0, 0.145, 0] }, 10, 8)
      .box(0.24, 0.035, 0.045, 'trim', { p: [0, -0.08, 0] })
      .box(0.075, 0.56, 0.018, 'steel', { p: [0, -0.375, 0] })
      .add(new THREE.ConeGeometry(0.053, 0.1, 4), 'steel', { p: [0, -0.705, 0], r: [Math.PI, HALF / 2, 0], s: [1, 1, 0.24] })
      .box(0.016, 0.42, 0.024, 'glow', { p: [0, -0.33, 0] }),
  },
  { name: 'armL', parent: 'torso', pos: [0.24, 0.15, 0], rot: [-0.55, 0, 0.1], build: upperArm(0.17, 0.05, 0.085) },
  { name: 'foreL', parent: 'armL', pos: [0, -0.17, 0], rot: [-0.8, 0, -0.62], build: foreArm(0.15, 0.045) },
];

export const WARRIORS: Record<PieceSymbol, JointDef[]> = { p: pawn, n: knight, b: bishop, r: rook, q: queen, k: king };
/** Top of each piece, for grabbing and camera framing. */
export const HEIGHT: Record<PieceSymbol, number> = { p: 0.8, n: 1.05, b: 1.18, r: 0.95, q: 1.24, k: 1.4 };
