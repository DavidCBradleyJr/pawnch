import type { Color } from '../core/game';

export type Role = 'body' | 'trim' | 'dark' | 'cloth' | 'steel' | 'glow';
/** colour, metalness, roughness, emissive strength */
export type Finish = [number, number, number, number];
export type ArmyPalette = Record<Role, Finish> & { rim: number; spark: number };

export interface Palette {
  army: Record<Color, ArmyPalette>;
  light: string; dark: string;
  quiet: string; capture: string; castle: string; enpassant: string; promotion: string;
  last: string; target: string; illegal: string; check: string; responder: string; cursor: string;
}

const bone: ArmyPalette = {
  body: [0xc4b391, 0.02, 0.58, 0], trim: [0xdba43c, 0.95, 0.28, 0], dark: [0x4c4236, 0.1, 0.8, 0],
  cloth: [0x2c5aa6, 0, 0.75, 0], steel: [0xb4bdc8, 0.95, 0.24, 0], glow: [0x8fd2ff, 0, 0.4, 1.8],
  rim: 0x7f9cc4, spark: 0x9ad8ff,
};
const ash: ArmyPalette = {
  body: [0x34343f, 0.45, 0.42, 0], trim: [0xc65a2c, 0.95, 0.3, 0], dark: [0x121218, 0.2, 0.7, 0],
  cloth: [0x9a1c26, 0, 0.72, 0], steel: [0x8d95a3, 0.95, 0.28, 0], glow: [0xff6a2e, 0, 0.4, 2.6],
  rim: 0xff7a48, spark: 0xff7a35,
};

export const STANDARD: Palette = {
  army: { w: bone, b: ash }, light: '#a89878', dark: '#4a3a31',
  quiet: '#7ff0c0', capture: '#ff4b36', castle: '#5cc8ff', enpassant: '#d08bff', promotion: '#ffd24a',
  last: '#e0a53a', target: '#ffffff', illegal: '#ff3b30', check: '#ff2a1f', responder: '#7ff0c0', cursor: '#7db8ff',
};

/** Blue against orange, the pair that stays apart under every common colour-vision type. */
export const COLORBLIND: Palette = {
  army: {
    w: { ...bone, cloth: [0x1f6fd0, 0, 0.75, 0], trim: [0xf0e4a0, 0.6, 0.35, 0] },
    b: { ...ash, body: [0x26262c, 0.4, 0.45, 0], cloth: [0xe07b00, 0, 0.72, 0], trim: [0xf09a1a, 0.7, 0.35, 0], glow: [0xffa928, 0, 0.4, 2.6], rim: 0xffa030, spark: 0xffb040 },
  },
  light: '#b1aea6', dark: '#434e5b',
  quiet: '#ffffff', capture: '#ff9a1f', castle: '#56b4e9', enpassant: '#f0e442', promotion: '#cfe8ff',
  last: '#f0e442', target: '#ffffff', illegal: '#d55e00', check: '#d55e00', responder: '#56b4e9', cursor: '#56b4e9',
};
