import * as THREE from 'three';
import type { Color, PieceSymbol } from '../../core/game';
import type { ArmyPalette, Palette } from '../palette';
import { ShapeBuilder } from './shape';
import { WARRIORS } from './warriors';

/** A posable figure. Fights drive `joints`; `rest` is what they return to. */
export interface Rig {
  root: THREE.Group;
  joints: Record<string, THREE.Object3D>;
  rest: Record<string, { pos: THREE.Vector3; rot: THREE.Euler }>;
  material: PieceMaterial;
}

export type PieceMaterial = THREE.MeshStandardMaterial & { userData: { uniforms: PieceUniforms } };
interface PieceUniforms {
  uRim: { value: THREE.Color };
  uGlow: { value: THREE.Color };
  uFlash: { value: number };
}

/**
 * To replace a procedural piece with a rigged model, map it here:
 *   n: 'models/knight.glb'
 * The GLB faces +z, stands on y = 0, fits one square, and names its nodes like
 * the joints in warriors.ts. Missing joints are fine: fights skip them.
 */
export const GLB_OVERRIDES: Partial<Record<PieceSymbol, string>> = {};

/** The only place piece models come from. */
export class PieceFactory {
  private geo = new Map<string, THREE.BufferGeometry>();
  private glb = new Map<PieceSymbol, THREE.Object3D>();

  constructor(private palette: Palette) {}

  /** Loads any GLB replacements. Pieces without one stay procedural. */
  async load(): Promise<void> {
    const entries = Object.entries(GLB_OVERRIDES) as [PieceSymbol, string][];
    if (!entries.length) return;
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    await Promise.all(entries.map(async ([type, url]) => { this.glb.set(type, (await loader.loadAsync(url)).scene); }));
  }

  setPalette(p: Palette): void {
    this.palette = p;
    for (const g of this.geo.values()) g.dispose();
    this.geo.clear();
  }

  army(color: Color): ArmyPalette { return this.palette.army[color]; }

  material(color: Color): PieceMaterial {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true }) as PieceMaterial;
    const uniforms: PieceUniforms = {
      uRim: { value: new THREE.Color(this.palette.army[color].rim) },
      uGlow: { value: new THREE.Color(0, 0, 0) },
      uFlash: { value: 0 },
    };
    m.userData.uniforms = uniforms;
    m.customProgramCacheKey = () => 'warrior';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 finish; varying vec3 vFinish;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFinish; uniform vec3 uRim; uniform vec3 uGlow; uniform float uFlash;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.y;')
        .replace('#include <emissivemap_fragment>', `
          float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * vFinish.z + uRim * fres * 0.22 + uGlow * (0.12 + fres * 1.4) + vec3(uFlash);`);
    };
    return m;
  }

  /** One merged mesh: what a standing piece uses. */
  idle(type: PieceSymbol, color: Color, material: THREE.Material): THREE.Object3D {
    const custom = this.glb.get(type);
    if (custom) return this.tint(custom.clone(true), color);
    const key = `idle:${type}${color}`;
    let g = this.geo.get(key);
    if (!g) {
      const { root } = this.rig(type, color, material as PieceMaterial);
      root.updateMatrixWorld(true);
      const parts: THREE.BufferGeometry[] = [];
      root.traverse((o) => { if (o instanceof THREE.Mesh) parts.push((o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld)); });
      g = mergeAll(parts);
      this.geo.set(key, g);
    }
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  rig(type: PieceSymbol, color: Color, material: PieceMaterial = this.material(color)): Rig {
    const root = new THREE.Group();
    const rig: Rig = { root, joints: {}, rest: {}, material };
    const custom = this.glb.get(type);
    if (custom) {
      root.add(this.tint(custom.clone(true), color));
      root.traverse((o) => { if (o.name) rig.joints[o.name] = o; });
    } else {
      for (const def of WARRIORS[type]) {
        const joint = new THREE.Group();
        joint.name = def.name;
        joint.position.set(...def.pos);
        joint.rotation.set(...(def.rot ?? [0, 0, 0]));
        (def.parent ? rig.joints[def.parent] : root).add(joint);
        rig.joints[def.name] = joint;
        if (!def.build) continue;
        const key = `${type}${color}:${def.name}`;
        let g = this.geo.get(key);
        if (!g) {
          const b = new ShapeBuilder(this.palette.army[color]);
          def.build(b);
          this.geo.set(key, (g = b.build()));
        }
        const mesh = new THREE.Mesh(g, material);
        mesh.castShadow = mesh.receiveShadow = true;
        joint.add(mesh);
      }
    }
    for (const [name, j] of Object.entries(rig.joints)) rig.rest[name] = { pos: j.position.clone(), rot: j.rotation.clone() };
    return rig;
  }

  private tint(o: THREE.Object3D, color: Color): THREE.Object3D {
    const c = new THREE.Color(this.palette.army[color].body[0]);
    o.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      m.material = (m.material as THREE.MeshStandardMaterial).clone();
      (m.material as THREE.MeshStandardMaterial).color.multiply(c);
      m.castShadow = m.receiveShadow = true;
    });
    return o;
  }
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const total = parts.reduce((n, p) => n + p.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color', 'finish']) {
    const arr = new Float32Array(total * 3);
    let at = 0;
    for (const p of parts) { arr.set(p.attributes[name].array as Float32Array, at); at += p.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}
