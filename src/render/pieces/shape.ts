import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ArmyPalette, Role } from '../palette';

type V3 = [number, number, number];
interface Place { p?: V3; r?: V3; s?: V3 | number }

/** Collects primitives into one vertex-coloured geometry, so a whole joint is one draw call. */
export class ShapeBuilder {
  private parts: THREE.BufferGeometry[] = [];

  constructor(private army: ArmyPalette) {}

  add(geo: THREE.BufferGeometry, role: Role, { p = [0, 0, 0], r = [0, 0, 0], s = 1 }: Place = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    const scale = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), scale));
    const [hex, metal, rough, glow] = this.army[role];
    const c = new THREE.Color(hex), n = g.attributes.position.count;
    const color = new Float32Array(n * 3), finish = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { color.set([c.r, c.g, c.b], i * 3); finish.set([metal, rough, glow], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('finish', new THREE.BufferAttribute(finish, 3));
    this.parts.push(g);
    return this;
  }

  lathe(points: [number, number][], role: Role, seg = 28, place?: Place): this {
    return this.add(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg), role, place);
  }
  ball(radius: number, role: Role, place?: Place, w = 18, h = 12): this { return this.add(new THREE.SphereGeometry(radius, w, h), role, place); }
  box(x: number, y: number, z: number, role: Role, place?: Place): this { return this.add(new THREE.BoxGeometry(x, y, z), role, place); }
  cyl(top: number, bottom: number, h: number, role: Role, place?: Place, seg = 16): this { return this.add(new THREE.CylinderGeometry(top, bottom, h, seg), role, place); }
  ring(radius: number, tube: number, role: Role, place?: Place, seg = 28): this {
    return this.add(new THREE.TorusGeometry(radius, tube, 8, seg), role, { r: [Math.PI / 2, 0, 0], ...place });
  }
  capsule(radius: number, len: number, role: Role, place?: Place): this { return this.add(new THREE.CapsuleGeometry(radius, len, 4, 10), role, place); }
  /** A flat outline in the piece's side view (z forward, y up), thickened and bevelled. */
  profile(shape: THREE.Shape, depth: number, bevel: number, role: Role, place?: Place): this {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 10 });
    g.translate(0, 0, -depth / 2);
    g.rotateY(-Math.PI / 2);
    return this.add(g, role, place);
  }

  get empty(): boolean { return !this.parts.length; }
  build(): THREE.BufferGeometry { return mergeGeometries(this.parts); }
}
